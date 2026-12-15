import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { combinePermissions, type PermissionKey } from '@tailor/rules';
import {
  ANY_ACCOUNT_KEY,
  PERMISSIONS_KEY,
  PLATFORM_KEY,
  PUBLIC_KEY,
} from '../common/decorators.js';
import { AppError } from '../common/errors.js';
import { parseAccountId, type Principal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { OidcService } from './oidc.service.js';

/**
 * Checks on every request (TSD "Checks on every request"):
 * 1. Is the caller signed in, and is the shop active?
 * 2. Does the caller hold a permission the route allows?
 * Branch and field checks happen in the services, which know the records.
 *
 * Permissions are read from the database each time, so a removed permission,
 * a blocked user or a blocked shop takes effect at once.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly oidc: OidcService,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const principal = await this.authenticate(req);
    req.principal = principal;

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
    const header = req.header('authorization') ?? '';
    const [scheme, value] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !value) throw new AppError('SIGN_IN_REQUIRED');

    const token = await this.oidc.findAccessToken(value);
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
              role: { select: { permissions: { select: { permissionKey: true } } } },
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
      roleIds: user.roles.map((r) => r.roleId),
    };
  }
}

/** True when the session started before a password reset or block. */
function isEndedSession(validAfter: Date | null, signedInAt: Date): boolean {
  return validAfter !== null && signedInAt.getTime() < validAfter.getTime();
}
