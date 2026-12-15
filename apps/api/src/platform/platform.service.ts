import { Injectable, Logger } from '@nestjs/common';
import type { PlatformShop, PlatformShopCreate } from '@tailor/contract';
import {
  insertStarterForms,
  insertStarterRoles,
  insertStarterStages,
  type Prisma,
} from '@tailor/database';
import { SUPER_ADMIN_PERMISSION } from '@tailor/rules';
import { AccessPolicyService } from '../access/access-policy.service.js';
import { AuditService } from '../audit/audit.service.js';
import { hashPassword, temporaryPassword } from '../auth/passwords.js';
import { AppError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { PlatformPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';

type ShopRow = Prisma.ShopGetPayload<object>;

/**
 * The Platform Admin console (ACC-12). It works on the shops table through the
 * platform database role, which cannot read any shop's customers, orders or
 * users. Setting up a new shop's first users goes through the shop's own
 * transaction, the same way as any shop change.
 */
@Injectable()
export class PlatformService {
  private readonly logger = new Logger('Platform');

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly policy: AccessPolicyService,
  ) {}

  async list(query: PageQuery): Promise<Page<PlatformShop>> {
    const page = pageArgs(query);
    const rows = await this.db.platform.shop.findMany(page);
    return toPage(rows, query, toShop);
  }

  async get(id: string): Promise<PlatformShop> {
    return toShop(await this.find(id));
  }

  /**
   * Creates a shop, copies the starter roles into it and creates its first
   * Super Admin with a one-time password. If setting up the shop fails, the
   * empty shop row is removed again.
   */
  async create(input: PlatformShopCreate, admin: PlatformPrincipal) {
    const code = input.code.toUpperCase();
    if (await this.db.platform.shop.findUnique({ where: { code } })) {
      throw new AppError('ALREADY_EXISTS', undefined, [{ field: 'code', message: 'TAKEN' }]);
    }

    const shop = await this.db.platform.shop.create({
      data: {
        code,
        name: input.name,
        currency: input.currency ?? 'PKR',
        timezone: input.timezone ?? 'Asia/Karachi',
        defaultLanguage: input.defaultLanguage ?? 'en',
      },
    });

    const password = temporaryPassword();
    const username = input.superAdmin.username.toLowerCase();
    try {
      await this.db.inShop(shop.id, async (tx) => {
        const roleIds = await insertStarterRoles(tx, shop.id);
        await insertStarterForms(tx, shop.id);
        await insertStarterStages(tx, shop.id, roleIds);
        const user = await tx.user.create({
          data: {
            shopId: shop.id,
            username,
            displayName: input.superAdmin.displayName,
            passwordHash: await hashPassword(password),
            mustChangePassword: true,
            allBranches: true,
            roles: { create: [{ roleId: roleIds.get('super_admin')! }] },
          },
        });
        await this.audit.record({
          userId: null,
          action: 'shop.created',
          record: 'shop',
          recordId: shop.id,
          newValue: { code, name: shop.name, superAdmin: user.username },
        });
      });
    } catch (error) {
      await this.db.platform.shop.delete({ where: { id: shop.id } });
      throw error;
    }

    await this.logPlatform(admin, 'shop.created', shop.id, { code, name: shop.name });
    return { shop: toShop(shop), superAdmin: { username, temporaryPassword: password } };
  }

  /** Blocks or reopens a shop. A blocked shop keeps all its data. */
  async setStatus(
    id: string,
    status: 'active' | 'blocked',
    reason: string,
    admin: PlatformPrincipal,
  ): Promise<PlatformShop> {
    const existing = await this.find(id);
    if (existing.status === status) return toShop(existing);

    const shop = await this.db.platform.shop.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
    const action = status === 'blocked' ? 'shop.blocked' : 'shop.activated';
    await this.logPlatform(admin, action, id, { from: existing.status, to: status }, reason);
    // The shop's own audit log shows it too.
    await this.db.inShop(id, () =>
      this.audit.record({
        userId: null,
        action,
        record: 'shop',
        recordId: id,
        oldValue: { status: existing.status },
        newValue: { status },
        reason,
      }),
    );
    return toShop(shop);
  }

  /**
   * Recovery when a shop's only Super Admin is locked out. The user must hold
   * users.manage. The shop's audit log records it and its Owners are notified.
   */
  async resetSuperAdminPassword(
    id: string,
    username: string,
    reason: string,
    admin: PlatformPrincipal,
  ) {
    await this.find(id);
    const password = temporaryPassword();

    await this.db.inShop(id, async (tx) => {
      const user = await tx.user.findUnique({
        where: { shopId_username: { shopId: id, username: username.toLowerCase() } },
        include: {
          roles: { include: { role: { include: { permissions: true } } } },
          permissions: true,
        },
      });
      const holdsSuperAdmin =
        user?.permissions.some((p) => p.permissionKey === SUPER_ADMIN_PERMISSION) ||
        user?.roles.some((r) =>
          r.role.permissions.some((p) => p.permissionKey === SUPER_ADMIN_PERMISSION),
        );
      if (!user || !holdsSuperAdmin)
        throw new AppError('NOT_FOUND', 'No Super Admin with this username');

      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await hashPassword(password),
          mustChangePassword: true,
          failedAttempts: 0,
          lockedUntil: null,
          sessionsValidAfter: new Date(),
          version: { increment: 1 },
        },
      });
      await this.audit.record({
        userId: null,
        action: 'user.password_reset_by_platform',
        record: 'user',
        recordId: user.id,
        newValue: { username: user.username },
        reason,
      });
      await this.policy.notifyOwners('super_admin_password_reset', {
        userId: user.id,
        username: user.username,
        reason,
      });
    });

    await this.logPlatform(admin, 'shop.super_admin_password_reset', id, { username }, reason);
    return { temporaryPassword: password };
  }

  private async find(id: string): Promise<ShopRow> {
    const shop = await this.db.platform.shop.findUnique({ where: { id } });
    if (!shop) throw new AppError('NOT_FOUND');
    return shop;
  }

  private async logPlatform(
    admin: PlatformPrincipal,
    action: string,
    shopId: string,
    detail: Prisma.InputJsonObject,
    reason?: string,
  ) {
    await this.db.platform.platformAuditLog.create({
      data: { adminId: admin.adminId, action, shopId, detail, reason: reason ?? null },
    });
    this.logger.log(`${admin.username} ${action} ${shopId}`);
  }
}

function toShop(row: ShopRow): PlatformShop {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}
