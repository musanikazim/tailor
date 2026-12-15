import { Injectable } from '@nestjs/common';
import type { Role, RoleCreate, RoleUpdate } from '@tailor/contract';
import { isPermissionKey } from '@tailor/rules';
import type { Prisma } from '@tailor/database';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { AccessPolicyService } from './access-policy.service.js';

const ROLE_INCLUDE = {
  permissions: { select: { permissionKey: true } },
  _count: { select: { users: true } },
} satisfies Prisma.RoleInclude;

type RoleRow = Prisma.RoleGetPayload<{ include: typeof ROLE_INCLUDE }>;

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

/**
 * Roles are named sets of permissions that the Super Admin creates and ticks
 * (ACC-5). A new role works at once with no code change, because the system
 * only ever checks permissions.
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly policy: AccessPolicyService,
  ) {}

  async list(query: PageQuery): Promise<Page<Role>> {
    const page = pageArgs(query);
    const rows = await this.db.tx.role.findMany({ ...page, include: ROLE_INCLUDE });
    return toPage(rows, query, toRole);
  }

  async get(id: string): Promise<Role> {
    return toRole(await this.find(id));
  }

  async create(input: RoleCreate, actor: Actor): Promise<Role> {
    checkPermissionKeys(input.permissions);
    await this.assertNameFree(input.name);

    const role = await this.db.tx.role.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        shopId: this.db.shopId,
        name: input.name.trim(),
        description: input.description ?? null,
        permissions: {
          create: [...new Set(input.permissions)].map((permissionKey) => ({ permissionKey })),
        },
      },
      include: ROLE_INCLUDE,
    });

    const created = toRole(role);
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'role.created',
      record: 'role',
      recordId: role.id,
      newValue: { name: created.name, permissions: created.permissions },
      requestId: actor.requestId,
    });
    return created;
  }

  async update(id: string, input: RoleUpdate, actor: Actor): Promise<Role> {
    const existing = await this.find(id);
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');
    if (input.name !== undefined && input.name.trim() !== existing.name)
      await this.assertNameFree(input.name);

    // Everyone holding the role is affected by a permission change.
    const holders = (
      await this.db.tx.userRole.findMany({ where: { roleId: id }, select: { userId: true } })
    ).map((h) => h.userId);
    const before = await this.policy.permissionsOf(holders);

    if (input.permissions) {
      checkPermissionKeys(input.permissions);
      await this.db.tx.rolePermission.deleteMany({ where: { roleId: id } });
      await this.db.tx.rolePermission.createMany({
        data: [...new Set(input.permissions)].map((permissionKey) => ({
          shopId: this.db.shopId,
          roleId: id,
          permissionKey,
        })),
      });
    }

    const role = await this.db.tx.role.update({
      where: { id },
      data: {
        name: input.name?.trim(),
        description: input.description,
        version: { increment: 1 },
      },
      include: ROLE_INCLUDE,
    });

    await this.policy.assertSuperAdminRemains();
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'role.updated',
      record: 'role',
      recordId: id,
      oldValue: {
        name: existing.name,
        permissions: existing.permissions.map((p) => p.permissionKey),
      },
      newValue: { name: role.name, permissions: role.permissions.map((p) => p.permissionKey) },
      requestId: actor.requestId,
    });
    await this.policy.reportOperationalGains(before, await this.policy.permissionsOf(holders), {
      userId: actor.principal.userId,
      requestId: actor.requestId,
    });
    return toRole(role);
  }

  /** Only a role that no user holds can be deleted, so nobody loses access by surprise. */
  async remove(id: string, actor: Actor): Promise<void> {
    const existing = await this.find(id);
    if (existing._count.users > 0) throw new AppError('ROLE_IN_USE');
    await this.db.tx.role.delete({ where: { id } });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'role.deleted',
      record: 'role',
      recordId: id,
      oldValue: {
        name: existing.name,
        permissions: existing.permissions.map((p) => p.permissionKey),
      },
      requestId: actor.requestId,
    });
  }

  private async find(id: string): Promise<RoleRow> {
    const role = await this.db.tx.role.findUnique({ where: { id }, include: ROLE_INCLUDE });
    if (!role) throw new AppError('NOT_FOUND');
    return role;
  }

  private async assertNameFree(name: string): Promise<void> {
    const taken = await this.db.tx.role.findFirst({
      where: { name: { equals: name.trim(), mode: 'insensitive' } },
      select: { id: true },
    });
    if (taken)
      throw new AppError('ALREADY_EXISTS', undefined, [{ field: 'name', message: 'TAKEN' }]);
  }
}

function checkPermissionKeys(keys: string[]): void {
  const unknown = keys.filter((key) => !isPermissionKey(key));
  if (unknown.length > 0) {
    throw AppError.validation([
      { field: 'permissions', message: `UNKNOWN_PERMISSION: ${unknown.join(', ')}` },
    ]);
  }
}

function toRole(row: RoleRow): Role {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    permissions: row.permissions.map((p) => p.permissionKey).sort(),
    userCount: row._count.users,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}
