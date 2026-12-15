import { Injectable } from '@nestjs/common';
import type { User, UserCreate, UserUpdate, UserWithPassword } from '@tailor/contract';
import { combinePermissions, isPermissionKey } from '@tailor/rules';
import type { Prisma } from '@tailor/database';
import { AuditService } from '../audit/audit.service.js';
import { hashPassword, temporaryPassword } from '../auth/passwords.js';
import { AppError, type FieldError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { AccessPolicyService } from './access-policy.service.js';

const USER_INCLUDE = {
  roles: {
    select: {
      roleId: true,
      role: { select: { permissions: { select: { permissionKey: true } } } },
    },
  },
  permissions: { select: { permissionKey: true } },
  branches: { select: { branchId: true } },
} satisfies Prisma.UserInclude;

type UserRow = Prisma.UserGetPayload<{ include: typeof USER_INCLUDE }>;

/** Who is acting, for audit entries. */
interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

/**
 * Shop users (ACC-3, ACC-5 to ACC-7, ACC-10, ACC-11). Every query runs in the
 * request's shop transaction, so row security limits it to the caller's shop.
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly policy: AccessPolicyService,
  ) {}

  async list(query: PageQuery): Promise<Page<User>> {
    const page = pageArgs(query);
    const rows = await this.db.tx.user.findMany({ ...page, include: USER_INCLUDE });
    return toPage(rows, query, toUser);
  }

  async get(id: string): Promise<User> {
    return toUser(await this.find(id));
  }

  async create(input: UserCreate, actor: Actor): Promise<UserWithPassword> {
    const roleIds = input.roleIds ?? [];
    const branchIds = input.branchIds ?? [];
    const permissions = input.permissions ?? [];
    await this.checkReferences({ roleIds, branchIds, permissions });

    const username = input.username.toLowerCase();
    if (
      await this.db.tx.user.findUnique({
        where: { shopId_username: { shopId: this.db.shopId, username } },
      })
    ) {
      throw new AppError('ALREADY_EXISTS', undefined, [{ field: 'username', message: 'TAKEN' }]);
    }

    const password = temporaryPassword();
    const user = await this.db.tx.user.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        shopId: this.db.shopId,
        username,
        displayName: input.displayName,
        language: input.language ?? null,
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
        allBranches: input.allBranches ?? false,
        roles: { create: roleIds.map((roleId) => ({ roleId })) },
        permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) },
        branches: { create: branchIds.map((branchId) => ({ branchId })) },
      },
      include: USER_INCLUDE,
    });

    const created = toUser(user);
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'user.created',
      record: 'user',
      recordId: user.id,
      newValue: auditView(created),
      requestId: actor.requestId,
    });
    await this.policy.reportOperationalGains(
      new Map(),
      await this.policy.permissionsOf([user.id]),
      {
        userId: actor.principal.userId,
        requestId: actor.requestId,
      },
    );

    return { user: created, temporaryPassword: password };
  }

  async update(id: string, input: UserUpdate, actor: Actor): Promise<User> {
    const existing = await this.find(id);
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');
    await this.checkReferences({
      roleIds: input.roleIds ?? [],
      branchIds: input.branchIds ?? [],
      permissions: input.permissions ?? [],
    });

    const before = await this.policy.permissionsOf([id]);
    const tx = this.db.tx;

    // Replace lists only when they were sent.
    if (input.roleIds) {
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.createMany({
        data: input.roleIds.map((roleId) => ({ shopId: this.db.shopId, userId: id, roleId })),
      });
    }
    if (input.permissions) {
      await tx.userPermission.deleteMany({ where: { userId: id } });
      await tx.userPermission.createMany({
        data: input.permissions.map((permissionKey) => ({
          shopId: this.db.shopId,
          userId: id,
          permissionKey,
        })),
      });
    }
    if (input.branchIds) {
      await tx.userBranch.deleteMany({ where: { userId: id } });
      await tx.userBranch.createMany({
        data: input.branchIds.map((branchId) => ({ shopId: this.db.shopId, userId: id, branchId })),
      });
    }

    const blocking = input.status === 'blocked' && existing.status !== 'blocked';
    const updated = await tx.user.update({
      where: { id },
      data: {
        displayName: input.displayName,
        status: input.status,
        language: input.language,
        allBranches: input.allBranches,
        // A blocked user is signed out everywhere at once.
        ...(blocking ? { sessionsValidAfter: new Date() } : {}),
        version: { increment: 1 },
      },
      include: USER_INCLUDE,
    });

    await this.policy.assertSuperAdminRemains();
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'user.updated',
      record: 'user',
      recordId: id,
      oldValue: auditView(toUser(existing)),
      newValue: auditView(toUser(updated)),
      requestId: actor.requestId,
    });
    await this.policy.reportOperationalGains(before, await this.policy.permissionsOf([id]), {
      userId: actor.principal.userId,
      requestId: actor.requestId,
    });

    return toUser(updated);
  }

  /** ACC-3: a one-time temporary password. Ends the user's current sessions. */
  async resetPassword(id: string, actor: Actor): Promise<{ temporaryPassword: string }> {
    await this.find(id);
    const password = temporaryPassword();
    await this.db.tx.user.update({
      where: { id },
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
      userId: actor.principal.userId,
      action: 'user.password_reset',
      record: 'user',
      recordId: id,
      requestId: actor.requestId,
    });
    return { temporaryPassword: password };
  }

  /** Lifts a sign-in lock early (agreed addition to ACC-2). */
  async unlock(id: string, actor: Actor): Promise<User> {
    await this.find(id);
    const user = await this.db.tx.user.update({
      where: { id },
      data: { failedAttempts: 0, lockedUntil: null, version: { increment: 1 } },
      include: USER_INCLUDE,
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'user.unlocked',
      record: 'user',
      recordId: id,
      requestId: actor.requestId,
    });
    return toUser(user);
  }

  /** Removes the user's authenticator. They set up a new one at the next sign-in. */
  async resetTwoStep(id: string, actor: Actor): Promise<User> {
    await this.find(id);
    const user = await this.db.tx.user.update({
      where: { id },
      data: { twoStepSecret: null, twoStepEnabled: false, version: { increment: 1 } },
      include: USER_INCLUDE,
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'user.two_step_reset',
      record: 'user',
      recordId: id,
      requestId: actor.requestId,
    });
    return toUser(user);
  }

  private async find(id: string): Promise<UserRow> {
    const user = await this.db.tx.user.findUnique({ where: { id }, include: USER_INCLUDE });
    if (!user) throw new AppError('NOT_FOUND');
    return user;
  }

  /**
   * Every role and branch must exist in this shop, and every permission must
   * be in the catalogue. Row security already hides other shops' records, so
   * an ID from another shop is reported as unknown.
   */
  private async checkReferences(refs: {
    roleIds: string[];
    branchIds: string[];
    permissions: string[];
  }): Promise<void> {
    const errors: FieldError[] = [];
    const roleCount = await this.db.tx.role.count({ where: { id: { in: refs.roleIds } } });
    if (roleCount !== new Set(refs.roleIds).size)
      errors.push({ field: 'roleIds', message: 'UNKNOWN_ROLE' });

    const branchCount = await this.db.tx.branch.count({ where: { id: { in: refs.branchIds } } });
    if (branchCount !== new Set(refs.branchIds).size)
      errors.push({ field: 'branchIds', message: 'UNKNOWN_BRANCH' });

    const unknown = refs.permissions.filter((key) => !isPermissionKey(key));
    if (unknown.length > 0)
      errors.push({ field: 'permissions', message: `UNKNOWN_PERMISSION: ${unknown.join(', ')}` });

    if (errors.length > 0) throw AppError.validation(errors);
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    status: row.status,
    language: row.language,
    mustChangePassword: row.mustChangePassword,
    lockedUntil:
      row.lockedUntil && row.lockedUntil > new Date() ? row.lockedUntil.toISOString() : null,
    twoStepEnabled: row.twoStepEnabled,
    allBranches: row.allBranches,
    branchIds: row.branches.map((b) => b.branchId),
    roleIds: row.roles.map((r) => r.roleId),
    permissions: row.permissions.map((p) => p.permissionKey),
    effectivePermissions: combinePermissions(
      row.roles.map((r) => r.role.permissions.map((p) => p.permissionKey)),
      row.permissions.map((p) => p.permissionKey),
    ),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}

/** The parts of a user worth keeping in the audit log. */
function auditView(user: User) {
  const {
    createdAt: _c,
    updatedAt: _u,
    version: _v,
    effectivePermissions: _e,
    lockedUntil: _l,
    ...rest
  } = user;
  return rest;
}
