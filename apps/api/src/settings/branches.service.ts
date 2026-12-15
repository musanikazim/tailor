import { Injectable } from '@nestjs/common';
import type { Branch, BranchCreate, BranchUpdate } from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';

/**
 * Branches of the shop (SHP-2, SHP-3). A user sees only the branches they
 * work in (ACC-7), unless they manage branches or work in all of them.
 */
@Injectable()
export class BranchesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(principal: ShopPrincipal, query: PageQuery): Promise<Page<Branch>> {
    const page = pageArgs(query);
    const rows = await this.db.tx.branch.findMany({
      ...page,
      where: { AND: [page.where, visibleTo(principal)] },
    });
    return toPage(rows, query, toBranch);
  }

  async get(principal: ShopPrincipal, id: string): Promise<Branch> {
    // AND keeps both conditions; spreading would let the branch filter replace `id`.
    const branch = await this.db.tx.branch.findFirst({
      where: { AND: [{ id }, visibleTo(principal)] },
    });
    // Another branch's record is "not found", the same as a missing one.
    if (!branch) throw new AppError('NOT_FOUND');
    return toBranch(branch);
  }

  async create(
    input: BranchCreate,
    actor: { principal: ShopPrincipal; requestId?: string },
  ): Promise<Branch> {
    await this.assertNameFree(input.name);
    const branch = await this.db.tx.branch.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        shopId: this.db.shopId,
        name: input.name.trim(),
        address: input.address,
        phones: input.phones ?? [],
        email: input.email ?? null,
        bankDetails: input.bankDetails ?? null,
        printBankDetails: input.printBankDetails ?? false,
      },
    });
    // A user limited to some branches is given the branch they create, so
    // they can go on managing it.
    if (!actor.principal.allBranches) {
      await this.db.tx.userBranch.create({
        data: { shopId: this.db.shopId, userId: actor.principal.userId, branchId: branch.id },
      });
    }
    const created = toBranch(branch);
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'branch.created',
      record: 'branch',
      recordId: branch.id,
      newValue: auditView(created),
      requestId: actor.requestId,
    });
    return created;
  }

  async update(
    id: string,
    input: BranchUpdate,
    actor: { principal: ShopPrincipal; requestId?: string },
  ): Promise<Branch> {
    const existing = await this.db.tx.branch.findFirst({
      where: { AND: [{ id }, visibleTo(actor.principal)] },
    });
    // A branch outside the user's branches is "not found", as for reading.
    if (!existing) throw new AppError('NOT_FOUND');
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');
    if (input.name !== undefined && input.name.trim() !== existing.name)
      await this.assertNameFree(input.name);

    const branch = await this.db.tx.branch.update({
      where: { id },
      data: {
        name: input.name?.trim(),
        address: input.address,
        phones: input.phones,
        email: input.email,
        bankDetails: input.bankDetails,
        printBankDetails: input.printBankDetails,
        version: { increment: 1 },
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'branch.updated',
      record: 'branch',
      recordId: id,
      oldValue: auditView(toBranch(existing)),
      newValue: auditView(toBranch(branch)),
      requestId: actor.requestId,
    });
    return toBranch(branch);
  }

  private async assertNameFree(name: string): Promise<void> {
    const taken = await this.db.tx.branch.findFirst({
      where: { name: { equals: name.trim(), mode: 'insensitive' } },
      select: { id: true },
    });
    if (taken)
      throw new AppError('ALREADY_EXISTS', undefined, [{ field: 'name', message: 'TAKEN' }]);
  }
}

/**
 * Branch filter for a user (ACC-7). Only "all branches" users see every
 * branch. Holding branches.manage does not widen this: a branch manager
 * manages only the branches they are assigned to.
 */
export function visibleTo(principal: ShopPrincipal): Prisma.BranchWhereInput {
  if (principal.allBranches) return {};
  return { id: { in: [...principal.branchIds] } };
}

type BranchRow = Prisma.BranchGetPayload<object>;

function toBranch(row: BranchRow): Branch {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    phones: row.phones,
    email: row.email,
    bankDetails: row.bankDetails,
    printBankDetails: row.printBankDetails,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}

function auditView(branch: Branch) {
  const { createdAt: _c, updatedAt: _u, version: _v, ...rest } = branch;
  return rest;
}
