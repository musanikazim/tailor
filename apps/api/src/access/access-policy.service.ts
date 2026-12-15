import { Injectable } from '@nestjs/common';
import {
  combinePermissions,
  isOperationalPermission,
  OWNER_NOTICE_PERMISSION,
  SUPER_ADMIN_PERMISSION,
  type PermissionKey,
} from '@tailor/rules';
import type { Prisma } from '@tailor/database';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import { DatabaseService } from '../database/database.service.js';

export type PermissionSnapshot = Map<string, PermissionKey[]>;

/** Prisma filter: users who hold a permission through a role or directly. */
function holdsPermission(key: PermissionKey): Prisma.UserWhereInput {
  return {
    OR: [
      { roles: { some: { role: { permissions: { some: { permissionKey: key } } } } } },
      { permissions: { some: { permissionKey: key } } },
    ],
  };
}

/**
 * Rules that apply whenever users or roles change:
 * - ACC-11: the shop always keeps at least one active Super Admin.
 * - ACC-10: when a Super Admin gains operational access, the Owner is told.
 *
 * "Super Admin" means a user holding users.manage, and "Owner" means a user
 * holding audit.view, because the system checks permissions, not role names.
 */
@Injectable()
export class AccessPolicyService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Effective permissions of the given users, from roles and direct grants (ACC-6). */
  async permissionsOf(userIds: string[]): Promise<PermissionSnapshot> {
    const users = await this.db.tx.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        permissions: { select: { permissionKey: true } },
        roles: {
          select: { role: { select: { permissions: { select: { permissionKey: true } } } } },
        },
      },
    });
    return new Map(
      users.map((u) => [
        u.id,
        combinePermissions(
          u.roles.map((r) => r.role.permissions.map((p) => p.permissionKey)),
          u.permissions.map((p) => p.permissionKey),
        ),
      ]),
    );
  }

  /** Refuses the change if it leaves the shop without an active Super Admin (ACC-11). */
  async assertSuperAdminRemains(): Promise<void> {
    const count = await this.db.tx.user.count({
      where: { status: 'active', ...holdsPermission(SUPER_ADMIN_PERMISSION) },
    });
    if (count === 0) throw new AppError('LAST_SUPER_ADMIN');
  }

  /**
   * Compares permissions before and after a change. Every Super Admin who
   * gained an operational permission is written to the audit log, and each
   * Owner gets an in-app notice (ACC-10).
   */
  async reportOperationalGains(
    before: PermissionSnapshot,
    after: PermissionSnapshot,
    actor: { userId: string | null; requestId?: string },
  ): Promise<void> {
    for (const [userId, afterKeys] of after) {
      if (!afterKeys.includes(SUPER_ADMIN_PERMISSION)) continue;

      const beforeKeys = before.get(userId) ?? [];
      // A user who just became a Super Admin "gains" all operational access they hold.
      const alreadyCounted = beforeKeys.includes(SUPER_ADMIN_PERMISSION) ? beforeKeys : [];
      const gained = afterKeys.filter(
        (k) => isOperationalPermission(k) && !alreadyCounted.includes(k),
      );
      if (gained.length === 0) continue;

      const user = await this.db.tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { username: true, displayName: true },
      });

      await this.audit.record({
        userId: actor.userId,
        action: 'access.super_admin_operational_access',
        record: 'user',
        recordId: userId,
        newValue: { username: user.username, gained },
        requestId: actor.requestId,
      });

      await this.notifyOwners('super_admin_operational_access', {
        userId,
        username: user.username,
        displayName: user.displayName,
        gained,
        changedBy: actor.userId,
      });
    }
  }

  /** Sends an in-app notice to every active user who holds audit.view. */
  async notifyOwners(kind: string, data: Prisma.InputJsonObject): Promise<void> {
    const owners = await this.db.tx.user.findMany({
      where: { status: 'active', ...holdsPermission(OWNER_NOTICE_PERMISSION) },
      select: { id: true },
    });
    if (owners.length === 0) return;
    await this.db.tx.notification.createMany({
      data: owners.map((o) => ({ shopId: this.db.shopId, userId: o.id, kind, data })),
    });
  }
}
