import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { combinePermissions, permissionsForScopes, type PermissionKey } from '@tailor/rules';
import {
  ANY_ACCOUNT_KEY,
  PERMISSIONS_KEY,
  PLATFORM_KEY,
  PUBLIC_KEY,
  STAFF_ONLY_KEY,
} from '../common/decorators.js';
import { CryptoService } from '../common/crypto.service.js';
import { AppError } from '../common/errors.js';
import { parseAccountId, type Principal, type ShopPrincipal } from '../common/principal.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { OidcService } from './oidc.service.js';

/** "key_" followed by the key ID, a dot, and the secret part. */
const API_KEY = /^(key_[0-9a-f]{16})\.([A-Za-z0-9_-]{32,})$/;

/**
 * Checks on every request (TSD "Checks on every request"):
 * 1. Is the caller signed in, and is the shop active?
 * 2. Does the caller hold a permission the route allows?
 * Branch and field checks happen in the services, which know the records.
 *
 * Permissions are read from the database each time, so a removed permission,
 * a blocked user or a blocked shop takes effect at once.
 *
 * Outside systems (step 6) send a client credentials token or an X-Api-Key
 * header. Their permissions come from the scopes ticked on the API client,
 * and they always act inside that client's shop.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly oidc: OidcService,
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const principal = await this.authenticate(req);
    req.principal = principal;
    if (principal.kind === 'shop' && !principal.client) {
      const user = principal.userId;
      await this.checkWindow('staff:' + user, 600);
      if (req.query.q !== undefined) await this.checkWindow('search:' + user, 120);
    }

    const staffOnly =
      this.reflector.getAllAndOverride<boolean>(STAFF_ONLY_KEY, targets) ||
      this.reflector.getAllAndOverride<boolean>(ANY_ACCOUNT_KEY, targets);
    if (principal.kind === 'shop' && principal.client && staffOnly) {
      throw new AppError('PERMISSION_DENIED');
    }
    if (this.reflector.getAllAndOverride<boolean>(ANY_ACCOUNT_KEY, targets)) return true;

    const platformOnly = this.reflector.getAllAndOverride<boolean>(PLATFORM_KEY, targets) ?? false;
    if (platformOnly !== (principal.kind === 'platform')) throw new AppError('PERMISSION_DENIED');

    if (principal.kind === 'shop') {
      const allowed =
        this.reflector.getAllAndOverride<PermissionKey[]>(PERMISSIONS_KEY, targets) ?? [];
      if (allowed.length > 0 && !allowed.some((key) => principal.permissions.has(key))) {
        throw new AppError('PERMISSION_DENIED');
      }
    }
    return true;
  }

  private async authenticate(req: Request): Promise<Principal> {
    const apiKey = req.header('x-api-key');
    if (apiKey) return this.authenticateApiKey(apiKey, req);

    const header = req.header('authorization') ?? '';
    const [scheme, value] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !value) throw new AppError('SIGN_IN_REQUIRED');

    const token = await this.oidc.findAccessToken(value);
    if (token?.kind === 'client') return this.clientPrincipal(token.clientId, token.scopes, req);
    const account = token ? parseAccountId(token.accountId) : null;
    if (!token || !account) throw new AppError('SIGN_IN_REQUIRED');
    const signedInAt = new Date(token.signedInAt * 1000);

    if (account.kind === 'platform') {
      const admin = await this.db.platform.platformAdmin.findUnique({
        where: { id: account.adminId },
      });
      if (
        !admin ||
        admin.status !== 'active' ||
        isEndedSession(admin.sessionsValidAfter, signedInAt)
      ) {
        throw new AppError('SIGN_IN_REQUIRED');
      }
      return { kind: 'platform', adminId: admin.id, username: admin.username };
    }

    const loaded = await this.db.inShop(account.shopId, async (tx) => {
      const shop = await tx.shop.findUnique({
        where: { id: account.shopId },
        select: { status: true },
      });
      const user = await tx.user.findUnique({
        where: { id: account.userId },
        include: {
          permissions: { select: { permissionKey: true } },
          branches: { select: { branchId: true } },
          roles: {
            select: {
              roleId: true,
              role: {
                select: { starterKey: true, permissions: { select: { permissionKey: true } } },
              },
            },
          },
        },
      });
      return { shop, user };
    });

    const { shop, user } = loaded;
    if (
      !shop ||
      !user ||
      user.status !== 'active' ||
      isEndedSession(user.sessionsValidAfter, signedInAt)
    ) {
      throw new AppError('SIGN_IN_REQUIRED');
    }
    if (shop.status !== 'active') throw new AppError('SHOP_BLOCKED');

    return {
      kind: 'shop',
      shopId: account.shopId,
      userId: user.id,
      username: user.username,
      permissions: new Set(
        combinePermissions(
          user.roles.map((r) => r.role.permissions.map((p) => p.permissionKey)),
          user.permissions.map((p) => p.permissionKey),
        ),
      ),
      allBranches: user.allBranches,
      branchIds: user.branches.map((b) => b.branchId),
      starterKeys: user.roles.flatMap((r) => (r.role.starterKey ? [r.role.starterKey] : [])),
      roleIds: user.roles.map((r) => r.roleId),
    };
  }

  /** X-Api-Key: "key_<id>.<secret>". Only a keyed hash of the secret is stored. */
  private async authenticateApiKey(value: string, req: Request): Promise<ShopPrincipal> {
    const match = API_KEY.exec(value.trim());
    if (!match) throw new AppError('SIGN_IN_REQUIRED');
    const [, publicId, secret] = match;
    return this.clientPrincipal(publicId!, null, req, secret!);
  }

  /**
   * The principal of an outside system. Refused if the client is revoked or
   * expired, the address is not on its list, the shop is blocked, or it sends
   * more requests a minute than allowed.
   */
  private async clientPrincipal(
    publicId: string,
    tokenScopes: string[] | null,
    req: Request,
    apiKeySecret?: string,
  ): Promise<ShopPrincipal> {
    const [found] = await this.db.lookupApiClient(publicId);
    if (!found) throw new AppError('SIGN_IN_REQUIRED');
    const { client, shop } = await this.db.inShop(found.shopId, async (tx) => ({
      client: await tx.apiClient.findUnique({ where: { id: found.id } }),
      shop: await tx.shop.findUnique({ where: { id: found.shopId }, select: { status: true } }),
    }));
    if (!client || !shop) throw new AppError('SIGN_IN_REQUIRED');
    if (apiKeySecret !== undefined) {
      const ok =
        client.kind === 'api_key' &&
        client.secretHash !== null &&
        this.crypto.sameHash(client.secretHash, this.crypto.hash('api-key', apiKeySecret));
      if (!ok) throw new AppError('SIGN_IN_REQUIRED');
    }
    if (client.revokedAt || (client.expiresAt && client.expiresAt <= new Date())) {
      throw new AppError('SIGN_IN_REQUIRED');
    }
    if (client.allowedIps.length > 0 && !client.allowedIps.includes(req.ip ?? '')) {
      throw new AppError('SIGN_IN_REQUIRED');
    }
    if (shop.status !== 'active') throw new AppError('SHOP_BLOCKED');
    await this.checkWindow('client:' + client.id, this.config.apiClientRateLimit);

    // A token may carry fewer scopes than the client holds; never more.
    const scopes = tokenScopes?.length
      ? client.scopes.filter((s) => tokenScopes.includes(s))
      : client.scopes;
    if (!client.lastUsedAt || Date.now() - client.lastUsedAt.getTime() > 5 * 60_000) {
      await this.db.inShop(found.shopId, (tx) =>
        tx.apiClient.update({ where: { id: client.id }, data: { lastUsedAt: new Date() } }),
      );
    }
    return {
      kind: 'shop',
      shopId: found.shopId,
      userId: client.id,
      username: `api:${client.name}`,
      permissions: permissionsForScopes(scopes),
      // An integration works for the whole shop (Proposal: "always to one shop").
      allBranches: true,
      branchIds: [],
      roleIds: [],
      client: { id: client.id, name: client.name, scopes },
    };
  }

  /** A simple fixed window per client and minute, shared by all API copies through Redis. */
  private async checkWindow(subject: string, limit: number): Promise<void> {
    const key = `rate:${subject}:${Math.floor(Date.now() / 60_000)}`;
    const count = await this.oidc.store.incr(key);
    if (count === 1) await this.oidc.store.expire(key, 120);
    if (count > limit) throw new AppError('RATE_LIMITED');
  }
}

/** True when the session started before a password reset or block. */
function isEndedSession(validAfter: Date | null, signedInAt: Date): boolean {
  return validAfter !== null && signedInAt.getTime() < validAfter.getTime();
}
