import { Injectable } from '@nestjs/common';
import type { Language, Me } from '@tailor/contract';
import { checkNewPassword, resolveLanguage } from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import { pageArgs, toPage, type PageQuery } from '../common/pagination.js';
import type { Principal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { hashPassword, verifyPassword } from './passwords.js';

@Injectable()
export class MeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** What the screens need to build the menu: user, shop, permissions, branches. */
  async get(principal: Principal): Promise<Me> {
    if (principal.kind === 'platform') {
      const admin = await this.db.platform.platformAdmin.findUniqueOrThrow({
        where: { id: principal.adminId },
      });
      return {
        kind: 'platform',
        user: {
          id: admin.id,
          username: admin.username,
          displayName: admin.displayName,
          language: null,
          twoStepEnabled: false,
        },
        shop: null,
        permissions: [],
        branches: [],
        allBranches: false,
        language: 'en',
      };
    }

    const tx = this.db.tx;
    const user = await tx.user.findUniqueOrThrow({ where: { id: principal.userId } });
    const shop = await tx.shop.findUniqueOrThrow({ where: { id: principal.shopId } });
    const branches = await tx.branch.findMany({
      where: principal.allBranches ? {} : { id: { in: [...principal.branchIds] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    return {
      kind: 'shop',
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        language: user.language,
        twoStepEnabled: user.twoStepEnabled,
      },
      shop: {
        id: shop.id,
        code: shop.code,
        name: shop.name,
        defaultLanguage: shop.defaultLanguage,
        logoFileId: shop.logoFileId,
      },
      tailorDashboard:
        !!principal.starterKeys?.includes('tailor') &&
        principal.permissions.has('work.view_assigned'),
      permissions: [...principal.permissions],
      branches,
      allBranches: user.allBranches,
      language: resolveLanguage(user.language, shop.defaultLanguage),
    };
  }

  /** SHP-5: each user picks their own language without affecting anyone else. */
  async setLanguage(principal: Principal, language: Language | null): Promise<Me> {
    if (principal.kind === 'platform') return this.get(principal);
    await this.db.tx.user.update({
      where: { id: principal.userId },
      data: { language, version: { increment: 1 } },
    });
    return this.get(principal);
  }

  async changePassword(
    principal: Principal,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const account =
      principal.kind === 'platform'
        ? await this.db.platform.platformAdmin.findUniqueOrThrow({
            where: { id: principal.adminId },
          })
        : await this.db.tx.user.findUniqueOrThrow({ where: { id: principal.userId } });

    if (!(await verifyPassword(account.passwordHash, currentPassword))) {
      throw AppError.validation([{ field: 'currentPassword', message: 'WRONG_PASSWORD' }]);
    }
    const problems = checkNewPassword(newPassword, { username: account.username, currentPassword });
    if (problems.length > 0) {
      throw AppError.validation(problems.map((p) => ({ field: 'newPassword', message: p })));
    }

    const data = {
      passwordHash: await hashPassword(newPassword),
      mustChangePassword: false,
      version: { increment: 1 },
    };
    if (principal.kind === 'platform') {
      await this.db.platform.platformAdmin.update({ where: { id: principal.adminId }, data });
      return;
    }
    await this.db.tx.user.update({ where: { id: principal.userId }, data });
    await this.audit.record({
      userId: principal.userId,
      action: 'user.password_changed',
      record: 'user',
      recordId: principal.userId,
    });
  }

  async notifications(principal: Principal, query: PageQuery) {
    if (principal.kind === 'platform') return { items: [], nextCursor: null, unread: 0 };

    const page = pageArgs(query, 'desc');
    const rows = await this.db.tx.notification.findMany({
      ...page,
      where: { AND: [page.where, { userId: principal.userId }] },
    });
    const unread = await this.db.tx.notification.count({
      where: { userId: principal.userId, readAt: null },
    });
    return {
      ...toPage(rows, query, (n) => ({
        id: n.id,
        kind: n.kind as 'super_admin_operational_access' | 'super_admin_password_reset',
        data: n.data as Record<string, unknown>,
        createdAt: n.createdAt.toISOString(),
        readAt: n.readAt?.toISOString() ?? null,
      })),
      unread,
    };
  }

  async markRead(principal: Principal, id: string): Promise<void> {
    if (principal.kind === 'platform') throw new AppError('NOT_FOUND');
    const result = await this.db.tx.notification.updateMany({
      where: { id, userId: principal.userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      const exists = await this.db.tx.notification.count({
        where: { id, userId: principal.userId },
      });
      if (!exists) throw new AppError('NOT_FOUND');
    }
  }
}
