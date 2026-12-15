import { Injectable } from '@nestjs/common';
import type { Customer, CustomerCreate, CustomerUpdate } from '@tailor/contract';
import { Prisma } from '@tailor/database';
import {
  maskCnic,
  normalizeCnic,
  normalizePhone,
  phoneSearchPrefix,
  readShopSettings,
} from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { OutboxService } from '../orders/outbox.service.js';
import { CryptoService } from '../common/crypto.service.js';
import { AppError, type FieldError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';

type CustomerRow = Prisma.CustomerGetPayload<object>;

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

/** Purpose label for the CNIC hash, so it never equals another keyed hash. */
const CNIC_HASH = 'cnic';

/**
 * Customers (CUS-1 to CUS-8). Shared by every branch of the shop. The CNIC is
 * stored encrypted with a keyed hash beside it, and is only shown in full to
 * users with customers.view_cnic. Logs and the audit log never hold it.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /** Search by phone (start of the number), exact CNIC or words of the name (CUS-2, CUS-5). */
  async list(principal: ShopPrincipal, query: PageQuery & { q?: string }): Promise<Page<Customer>> {
    const page = pageArgs(query, 'desc');
    const filters: Prisma.CustomerWhereInput[] = [page.where, { mergedIntoId: null }];
    const q = query.q?.trim();
    if (q) {
      const either: Prisma.CustomerWhereInput[] = [];
      const phone = phoneSearchPrefix(q);
      if (phone) either.push({ phone: { startsWith: phone } });
      const cnic = normalizeCnic(q);
      if (cnic) either.push({ cnicHash: this.crypto.hash(CNIC_HASH, cnic) });
      const words = q.split(/\s+/).filter((w) => /\p{L}/u.test(w));
      if (words.length > 0)
        either.push({
          AND: words.map((w) => ({ name: { contains: w, mode: 'insensitive' as const } })),
        });
      if (either.length === 0) return { items: [], nextCursor: null };
      filters.push({ OR: either });
    }
    const rows = await this.db.tx.customer.findMany({ ...page, where: { AND: filters } });
    const guardians = await this.namesOf(rows.map((r) => r.guardianId));
    return toPage(rows, query, (row) => this.toCustomer(row, principal, guardians));
  }

  async get(principal: ShopPrincipal, id: string): Promise<Customer> {
    const row = await this.find(id);
    return this.toCustomer(row, principal, await this.namesOf([row.guardianId]));
  }

  async create(input: CustomerCreate, actor: Actor): Promise<Customer> {
    const errors: FieldError[] = [];
    const phone = this.checkPhone(input.phone, errors);
    const cnic = this.checkCnic(input.cnic, errors);
    const custom = await this.checkCustom(input.custom, errors);
    if (input.guardianId) await this.checkGuardian(input.guardianId, undefined, errors);
    if (errors.length) throw AppError.validation(errors);
    if (cnic) await this.assertCnicFree(cnic.hash);

    const row = await this.save(() =>
      this.db.tx.customer.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          shopId: this.db.shopId,
          name: input.name!.trim(),
          phone: phone!,
          cnicEncrypted: cnic?.encrypted ?? null,
          cnicHash: cnic?.hash ?? null,
          guardianId: input.guardianId ?? null,
          gender: input.gender ?? null,
          email: blankToNull(input.email),
          address: blankToNull(input.address),
          notes: blankToNull(input.notes),
          messageConsent: input.messageConsent!,
          consentAt: new Date(),
          custom: custom ?? {},
        },
      }),
    );
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'customer.created',
      record: 'customer',
      recordId: row.id,
      newValue: { name: row.name },
      requestId: actor.requestId,
    });
    // For webhooks: the ID only, never the customer's details.
    await this.outbox.add('customer.created', { customerId: row.id });
    return this.get(actor.principal, row.id);
  }

  async update(id: string, input: CustomerUpdate, actor: Actor): Promise<Customer> {
    const existing = await this.find(id);
    if (existing.mergedIntoId) throw AppError.validation([{ field: 'id', message: 'MERGED' }]);
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');

    const errors: FieldError[] = [];
    const phone = input.phone === undefined ? undefined : this.checkPhone(input.phone, errors);
    const cnic = input.cnic === undefined ? undefined : this.checkCnic(input.cnic, errors);
    const custom = await this.checkCustom(input.custom, errors);
    if (input.guardianId) await this.checkGuardian(input.guardianId, id, errors);
    if (errors.length) throw AppError.validation(errors);
    if (cnic && cnic.hash !== existing.cnicHash) await this.assertCnicFree(cnic.hash);

    const consentChanged =
      input.messageConsent !== undefined && input.messageConsent !== existing.messageConsent;
    await this.save(() =>
      this.db.tx.customer.update({
        where: { id },
        data: {
          name: input.name?.trim(),
          phone,
          ...(cnic !== undefined
            ? { cnicEncrypted: cnic?.encrypted ?? null, cnicHash: cnic?.hash ?? null }
            : {}),
          guardianId: input.guardianId,
          gender: input.gender,
          email: input.email === undefined ? undefined : blankToNull(input.email),
          address: input.address === undefined ? undefined : blankToNull(input.address),
          notes: input.notes === undefined ? undefined : blankToNull(input.notes),
          messageConsent: input.messageConsent,
          ...(consentChanged ? { consentAt: new Date() } : {}),
          custom,
          version: { increment: 1 },
        },
      }),
    );
    // Only the names of changed fields: values may be personal data.
    const changed = Object.keys(input).filter((k) => k !== 'version');
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'customer.updated',
      record: 'customer',
      recordId: id,
      newValue: { changed },
      requestId: actor.requestId,
    });
    await this.outbox.add('customer.updated', { customerId: id });
    return this.get(actor.principal, id);
  }

  /**
   * Merges a duplicate into this customer (CUS-8). The duplicate keeps a
   * pointer here and drops out of search. Orders move here once orders exist.
   */
  async merge(targetId: string, sourceId: string, reason: string, actor: Actor): Promise<Customer> {
    if (targetId === sourceId)
      throw AppError.validation([{ field: 'sourceId', message: 'SAME_CUSTOMER' }]);
    const target = await this.find(targetId);
    const source = await this.find(sourceId);
    if (target.mergedIntoId || source.mergedIntoId)
      throw AppError.validation([{ field: 'sourceId', message: 'MERGED' }]);

    // The remaining record takes the CNIC if it has none. Clear it on the
    // duplicate first, because a CNIC is unique in the shop.
    const takeCnic = !target.cnicHash && !!source.cnicHash;
    await this.db.tx.customer.update({
      where: { id: sourceId },
      data: {
        mergedIntoId: targetId,
        ...(takeCnic ? { cnicEncrypted: null, cnicHash: null } : {}),
        version: { increment: 1 },
      },
    });
    await this.db.tx.customer.update({
      where: { id: targetId },
      data: {
        ...(takeCnic ? { cnicEncrypted: source.cnicEncrypted, cnicHash: source.cnicHash } : {}),
        // A record cannot be its own guardian.
        ...(target.guardianId === sourceId ? { guardianId: null } : {}),
        version: { increment: 1 },
      },
    });
    // Anyone who pointed at the duplicate now points at the remaining record.
    await this.db.tx.customer.updateMany({
      where: { guardianId: sourceId, id: { not: targetId } },
      data: { guardianId: targetId },
    });
    await this.db.tx.customer.updateMany({
      where: { mergedIntoId: sourceId },
      data: { mergedIntoId: targetId },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'customer.merged',
      record: 'customer',
      recordId: targetId,
      oldValue: { mergedId: sourceId, mergedName: source.name },
      newValue: { name: target.name },
      reason,
      requestId: actor.requestId,
    });
    return this.get(actor.principal, targetId);
  }

  private async find(id: string): Promise<CustomerRow> {
    const row = await this.db.tx.customer.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  }

  private checkPhone(input: string | undefined, errors: FieldError[]): string | undefined {
    const phone = input === undefined ? undefined : normalizePhone(input);
    if (!phone) errors.push({ field: 'phone', message: 'INVALID_PHONE' });
    return phone ?? undefined;
  }

  /** Null clears the CNIC. Returns the encrypted value and hash to store. */
  private checkCnic(input: string | null | undefined, errors: FieldError[]) {
    if (input === undefined || input === null || input.trim() === '') return null;
    const cnic = normalizeCnic(input);
    if (!cnic) {
      errors.push({ field: 'cnic', message: 'INVALID_CNIC' });
      return null;
    }
    return { hash: this.crypto.hash(CNIC_HASH, cnic), encrypted: this.crypto.encrypt(cnic) };
  }

  /** CUS-4: the answer names the customer who already has the CNIC. */
  private async assertCnicFree(hash: string): Promise<void> {
    const holder = await this.db.tx.customer.findFirst({
      where: { cnicHash: hash },
      select: { id: true, name: true },
    });
    if (holder) throw new AppError('CNIC_EXISTS', undefined, undefined, { existing: holder });
  }

  /** Only the shop's own customer fields are kept; empty values are dropped. */
  private async checkCustom(
    input: Record<string, string> | undefined,
    errors: FieldError[],
  ): Promise<Record<string, string> | undefined> {
    if (input === undefined) return undefined;
    const shop = await this.db.tx.shop.findUniqueOrThrow({ where: { id: this.db.shopId } });
    const known = new Set(readShopSettings(shop.settings).customerFields.map((f) => f.key));
    const custom: Record<string, string> = {};
    for (const [key, value] of Object.entries(input)) {
      if (!known.has(key)) errors.push({ field: `custom.${key}`, message: 'UNKNOWN_FIELD' });
      else if (value.trim()) custom[key] = value.trim();
    }
    return custom;
  }

  private async checkGuardian(
    guardianId: string,
    selfId: string | undefined,
    errors: FieldError[],
  ) {
    const guardian = await this.db.tx.customer.findUnique({ where: { id: guardianId } });
    if (!guardian || guardian.mergedIntoId || guardianId === selfId)
      errors.push({ field: 'guardianId', message: 'UNKNOWN_CUSTOMER' });
  }

  /** Runs a write and turns a CNIC clash from a parallel request into CNIC_EXISTS. */
  private async save(write: () => Promise<CustomerRow>): Promise<CustomerRow> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new AppError('CNIC_EXISTS');
      throw error;
    }
  }

  private async namesOf(ids: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (wanted.length === 0) return new Map();
    const rows = await this.db.tx.customer.findMany({
      where: { id: { in: wanted } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private toCustomer(
    row: CustomerRow,
    principal: ShopPrincipal,
    names: Map<string, string>,
  ): Customer {
    const showCnic = principal.permissions.has('customers.view_cnic');
    const cnic = row.cnicEncrypted ? this.crypto.decrypt(row.cnicEncrypted) : null;
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      cnic: cnic && !showCnic ? maskCnic(cnic) : cnic,
      cnicMasked: !!cnic && !showCnic,
      guardianId: row.guardianId,
      guardianName: row.guardianId ? (names.get(row.guardianId) ?? null) : null,
      gender: row.gender,
      email: row.email,
      address: row.address,
      notes: row.notes,
      messageConsent: row.messageConsent,
      consentAt: row.consentAt?.toISOString() ?? null,
      custom: (row.custom ?? {}) as Record<string, string>,
      mergedIntoId: row.mergedIntoId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      version: row.version,
    };
  }
}

function blankToNull(value: string | null | undefined): string | null {
  return value && value.trim() ? value.trim() : null;
}
