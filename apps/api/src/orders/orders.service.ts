import { Injectable } from '@nestjs/common';
import type {
  OrderDraft,
  OrderLineInput,
  OrderSummary,
  OrderUpdate,
  OrderView,
  OrderWorkView,
  PaymentMethod,
} from '@tailor/contract';
import { Prisma } from '@tailor/database';
import {
  checkFormValues,
  checkPayment,
  formatMoney,
  parseMoney,
  phoneSearchPrefix,
  type FieldValue,
  type FormVersionDefinition,
} from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError, type FieldError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { NumberingService } from './numbering.service.js';
import {
  ORDER_INCLUDE,
  SUMMARY_INCLUDE,
  dateValue,
  ledger,
  orderTotals,
  paisa,
  toFullView,
  toSummary,
  toWorkView,
  type OrderRow,
} from './order-view.js';
import { OutboxService } from './outbox.service.js';

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

/** A line checked and ready to save. */
interface PreparedLine {
  position: number;
  formVersionId: string;
  quantity: number;
  chargePerPiece: bigint;
  measurements: Record<string, FieldValue>;
  choices: Record<string, FieldValue>;
  instructions: string | null;
  trialDate: Date | null;
  deliveryDate: Date | null;
}

export type OrderQuery = PageQuery & {
  q?: string;
  status?: 'draft' | 'submitted';
  customerId?: string;
  branchId?: string;
};

/**
 * Orders: drafts, submit and delete (ORD-1 to ORD-6, DEL-1, DEL-2).
 *
 * A user sees only orders of their own branches (acceptance test 10). An
 * order of another branch is "not found", the same as a missing one.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------- reading

  async list(principal: ShopPrincipal, query: OrderQuery): Promise<Page<OrderSummary>> {
    const page = pageArgs(query, 'desc');
    const filters: Prisma.OrderWhereInput[] = [
      page.where,
      branchFilter(principal),
      { deletedAt: null },
    ];
    if (query.status) filters.push({ status: query.status });
    if (query.customerId) filters.push({ customerId: query.customerId });
    if (query.branchId) filters.push({ branchId: query.branchId });
    const q = query.q?.trim();
    if (q) filters.push({ OR: searchFilters(q) });

    const rows = await this.db.tx.order.findMany({
      ...page,
      where: { AND: filters },
      include: SUMMARY_INCLUDE,
    });
    return toPage(rows, query, toSummary);
  }

  /** The full view with amounts for users with payments.view, the work view for everyone else. */
  async get(principal: ShopPrincipal, id: string): Promise<OrderView | OrderWorkView> {
    const order = await this.find(principal, id);
    return principal.permissions.has('payments.view')
      ? toFullView(order, await this.currency())
      : toWorkView(order);
  }

  /** Loads an order the user may see. Deleted orders are not found. */
  async find(principal: ShopPrincipal, id: string): Promise<OrderRow> {
    const order = await this.db.tx.order.findFirst({
      where: { AND: [{ id, deletedAt: null }, branchFilter(principal)] },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new AppError('NOT_FOUND');
    return order;
  }

  // ------------------------------------------------------------- drafts

  async createDraft(input: OrderDraft, actor: Actor): Promise<OrderView> {
    const errors: FieldError[] = [];
    if (!this.canUseBranch(actor.principal, input.branchId)) {
      errors.push({ field: 'branchId', message: 'NOT_ALLOWED' });
    }
    await this.checkCustomer(input.customerId, errors);
    const lines = await this.prepareLines(input.lines ?? [], errors, false);
    const fields = checkOrderFields(input, errors);
    checkAmounts(lines, fields.discount ?? 0n, fields.advance?.amount ?? null, errors);
    if (errors.length) throw AppError.validation(errors);

    const order = await this.db.tx.order.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        shopId: this.db.shopId,
        branchId: input.branchId,
        customerId: input.customerId,
        trialDate: fields.trialDate ?? null,
        deliveryDate: fields.deliveryDate ?? null,
        discount: money(fields.discount ?? 0n),
        advanceAmount: fields.advance ? money(fields.advance.amount) : null,
        advanceMethod: fields.advance?.method ?? null,
        advanceReference: fields.advance?.reference ?? null,
        notes: input.notes?.trim() || null,
        createdById: actor.principal.userId,
        lines: { create: lines.map((line) => this.lineData(line)) },
      },
      include: ORDER_INCLUDE,
    });
    await this.saveTotal(order);
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'order.draft_created',
      record: 'order',
      recordId: order.id,
      requestId: actor.requestId,
    });
    return toFullView(await this.reload(order.id), await this.currency());
  }

  /** Changes a draft. Sending `lines` replaces every line. */
  async updateDraft(id: string, input: OrderUpdate, actor: Actor): Promise<OrderView> {
    const existing = await this.find(actor.principal, id);
    if (existing.status !== 'draft') throw new AppError('ORDER_LOCKED');
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');

    const errors: FieldError[] = [];
    if (input.customerId) await this.checkCustomer(input.customerId, errors);
    const lines = input.lines ? await this.prepareLines(input.lines, errors, false) : null;
    const fields = checkOrderFields(input, errors);
    // Check the draft as it will be after this change.
    const discount = fields.discount ?? paisa(existing.discount);
    const advance =
      fields.advance === undefined
        ? existing.advanceAmount
          ? paisa(existing.advanceAmount)
          : null
        : (fields.advance?.amount ?? null);
    checkAmounts(lines ?? existingLines(existing), discount, advance, errors);
    if (errors.length) throw AppError.validation(errors);

    if (lines) await this.db.tx.orderLine.deleteMany({ where: { orderId: id } });
    await this.db.tx.order.update({
      where: { id },
      data: {
        customerId: input.customerId,
        trialDate: fields.trialDate,
        deliveryDate: fields.deliveryDate,
        discount: fields.discount === undefined ? undefined : money(fields.discount),
        ...(fields.advance === undefined
          ? {}
          : {
              advanceAmount: fields.advance ? money(fields.advance.amount) : null,
              advanceMethod: fields.advance?.method ?? null,
              advanceReference: fields.advance?.reference ?? null,
            }),
        notes: input.notes === undefined ? undefined : input.notes?.trim() || null,
        version: { increment: 1 },
        ...(lines ? { lines: { create: lines.map((line) => this.lineData(line)) } } : {}),
      },
    });
    const order = await this.reload(id);
    await this.saveTotal(order);
    return toFullView(await this.reload(id), await this.currency());
  }

  // ------------------------------------------------------------- submit

  /**
   * Locks the draft and issues its number (ORD-6, TSD "Submitting an order").
   * Runs in the request's single transaction: if any step fails, nothing is
   * saved and no number is used.
   */
  async submit(id: string, version: number, actor: Actor): Promise<OrderView> {
    // Lock the draft first, so two submits of the same order run one after the other.
    await this.db.tx.$queryRaw`SELECT id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    const draft = await this.find(actor.principal, id);
    if (draft.status !== 'draft') throw new AppError('ORDER_LOCKED');
    if (draft.version !== version) throw new AppError('VERSION_CONFLICT');

    // Required fields and dates.
    const errors: FieldError[] = [];
    if (draft.lines.length === 0) errors.push({ field: 'lines', message: 'REQUIRED' });
    if (!draft.deliveryDate) errors.push({ field: 'deliveryDate', message: 'REQUIRED' });
    draft.lines.forEach((line, i) => {
      const definition = line.formVersion.definition as unknown as FormVersionDefinition;
      const check = checkFormValues(definition, {
        ...(line.measurements as object),
        ...(line.choices as object),
      });
      for (const e of check.errors)
        errors.push({ field: `lines/${i}/values/${e.key}`, message: e.code });
    });
    if (errors.length) throw AppError.validation(errors);

    // Pieces: quantity 3 gives 1 of 3, 2 of 3 and 3 of 3 (ORD-2). Assigning
    // a tailor by default comes with the work list in step 4.
    for (const line of draft.lines) {
      await this.db.tx.piece.createMany({
        data: Array.from({ length: line.quantity }, (_, i) => ({
          shopId: this.db.shopId,
          orderId: id,
          lineId: line.id,
          pieceNo: i + 1,
        })),
      });
    }

    const number = await this.numbering.issue(this.db.tx, draft.branchId);

    // The advance becomes the first payment. It cannot be more than the total (PAY-5).
    const totals = orderTotals(await this.reload(id));
    if (draft.advanceAmount && draft.advanceMethod) {
      const advance = paisa(draft.advanceAmount);
      if (checkPayment(totals, advance)) {
        throw new AppError('AMOUNT_TOO_HIGH', undefined, [
          { field: 'advance', message: 'AMOUNT_TOO_HIGH' },
        ]);
      }
      await this.db.tx.payment.create({
        data: {
          shopId: this.db.shopId,
          orderId: id,
          type: 'payment',
          amount: draft.advanceAmount,
          method: draft.advanceMethod,
          reference: draft.advanceReference,
          branchId: draft.branchId,
          userId: actor.principal.userId,
        },
      });
    }

    try {
      await this.db.tx.order.update({
        where: { id },
        data: {
          status: 'submitted',
          receiptNo: number.receiptNo,
          receiptKey: number.receiptKey,
          seriesId: number.seriesId,
          revision: 1,
          bookedAt: new Date(),
          advanceAmount: null,
          advanceMethod: null,
          advanceReference: null,
          submittedById: actor.principal.userId,
          version: { increment: 1 },
        },
      });
    } catch (error) {
      // The number format screen refuses clashes, so this means data was
      // changed outside the app. Nothing is saved and no number is used.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError('NUMBER_CLASH');
      }
      throw error;
    }

    const submitted = await this.reload(id);
    await this.saveTotal(submitted);
    const view = toFullView(await this.reload(id), await this.currency());

    // Revision 1 is a full copy of the order as submitted.
    await this.db.tx.orderRevision.create({
      data: {
        shopId: this.db.shopId,
        orderId: id,
        revision: 1,
        snapshot: view as unknown as Prisma.InputJsonValue,
        userId: actor.principal.userId,
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'order.submitted',
      record: 'order',
      recordId: id,
      newValue: { receiptNo: view.receiptNo, total: view.totals.total, paid: view.totals.paid },
      requestId: actor.requestId,
    });
    await this.outbox.add('order.submitted', {
      orderId: id,
      receiptNo: view.receiptNo,
      revision: 1,
    });
    return view;
  }

  // ------------------------------------------------------------- delete

  /**
   * A draft is erased (ORD-5). A submitted order is hidden and its number is
   * never reused (DEL-1, NUM-3). Payments must be reversed first (DEL-2).
   */
  async delete(id: string, reason: string, actor: Actor): Promise<void> {
    const order = await this.find(actor.principal, id);
    const may = actor.principal.permissions;
    if (order.status === 'draft') {
      if (!may.has('orders.create') && !may.has('orders.delete'))
        throw new AppError('PERMISSION_DENIED');
      await this.db.tx.order.delete({ where: { id } });
      await this.audit.record({
        userId: actor.principal.userId,
        action: 'order.draft_erased',
        record: 'order',
        recordId: id,
        reason,
        requestId: actor.requestId,
      });
      return;
    }

    if (!may.has('orders.delete')) throw new AppError('PERMISSION_DENIED');
    const entries = ledger(order.payments);
    const reversed = new Set(entries.map((e) => e.reversesId).filter(Boolean));
    const open = order.payments.filter((p) => p.type !== 'reversal' && !reversed.has(p.id));
    if (open.length > 0) {
      throw new AppError('PAYMENTS_EXIST', undefined, undefined, {
        payments: open.map((p) => ({ id: p.id, type: p.type, amount: p.amount.toFixed(2) })),
      });
    }
    await this.db.tx.order.update({
      where: { id },
      data: { deletedAt: new Date(), deletedReason: reason, version: { increment: 1 } },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'order.deleted',
      record: 'order',
      recordId: id,
      oldValue: { receiptNo: order.receiptNo },
      reason,
      requestId: actor.requestId,
    });
    await this.outbox.add('order.deleted', { orderId: id, receiptNo: order.receiptNo });
  }

  // ------------------------------------------------------------- helpers

  /** Keeps orders.total and orders.paid in step with the lines and payments. */
  async saveTotal(order: OrderRow): Promise<void> {
    const totals = orderTotals(order);
    await this.db.tx.order.update({
      where: { id: order.id },
      data: { total: money(totals.total), paid: money(totals.paid) },
    });
  }

  reload(id: string): Promise<OrderRow> {
    return this.db.tx.order.findUniqueOrThrow({ where: { id }, include: ORDER_INCLUDE });
  }

  async currency(): Promise<string> {
    const shop = await this.db.tx.shop.findUniqueOrThrow({
      where: { id: this.db.shopId },
      select: { currency: true },
    });
    return shop.currency;
  }

  private canUseBranch(principal: ShopPrincipal, branchId: string): boolean {
    return principal.allBranches || principal.branchIds.includes(branchId);
  }

  private async checkCustomer(id: string, errors: FieldError[]): Promise<void> {
    const customer = await this.db.tx.customer.findUnique({
      where: { id },
      select: { mergedIntoId: true },
    });
    if (!customer) errors.push({ field: 'customerId', message: 'NOT_FOUND' });
    else if (customer.mergedIntoId) errors.push({ field: 'customerId', message: 'MERGED' });
  }

  /**
   * Checks each line against its published form version. Drafts may leave
   * required fields empty; values in the wrong format are refused at once.
   */
  private async prepareLines(
    input: OrderLineInput[],
    errors: FieldError[],
    requireAll: boolean,
  ): Promise<PreparedLine[]> {
    const versions = await this.db.tx.formVersion.findMany({
      where: { id: { in: [...new Set(input.map((l) => l.formVersionId))] } },
      select: { id: true, definition: true },
    });
    const byId = new Map(
      versions.map((v) => [v.id, v.definition as unknown as FormVersionDefinition]),
    );

    const prepared: PreparedLine[] = [];
    input.forEach((line, i) => {
      const at = `lines/${i}`;
      const definition = byId.get(line.formVersionId);
      if (!definition) {
        errors.push({ field: `${at}/formVersionId`, message: 'NOT_FOUND' });
        return;
      }
      const charge = parseMoney(line.chargePerPiece);
      if (charge === null) errors.push({ field: `${at}/chargePerPiece`, message: 'INVALID' });

      const check = checkFormValues(definition, line.values ?? {});
      for (const e of check.errors) {
        if (requireAll || e.code !== 'REQUIRED')
          errors.push({ field: `${at}/values/${e.key}`, message: e.code });
      }
      const trialDate = dateValue(line.trialDate) ?? null;
      const deliveryDate = dateValue(line.deliveryDate) ?? null;
      if (trialDate && deliveryDate && deliveryDate < trialDate) {
        errors.push({ field: `${at}/deliveryDate`, message: 'BEFORE_TRIAL' });
      }

      // Measurements and other values are kept in separate columns (TSD data model).
      const measurementKeys = new Set(
        definition.groups
          .flatMap((g) => g.fields)
          .filter((f) => f.type === 'measurement')
          .map((f) => f.key),
      );
      const measurements: Record<string, FieldValue> = {};
      const choices: Record<string, FieldValue> = {};
      for (const [key, value] of Object.entries(check.values)) {
        (measurementKeys.has(key) ? measurements : choices)[key] = value;
      }
      prepared.push({
        position: i + 1,
        formVersionId: line.formVersionId,
        quantity: line.quantity,
        chargePerPiece: charge ?? 0n,
        measurements,
        choices,
        instructions: line.instructions?.trim() || null,
        trialDate,
        deliveryDate,
      });
    });
    return prepared;
  }

  /** A line for a nested create under its order; shop_id comes from the order. */
  private lineData(line: PreparedLine) {
    return {
      position: line.position,
      formVersionId: line.formVersionId,
      quantity: line.quantity,
      chargePerPiece: money(line.chargePerPiece),
      measurements: line.measurements as Prisma.InputJsonValue,
      choices: line.choices as Prisma.InputJsonValue,
      instructions: line.instructions,
      trialDate: line.trialDate,
      deliveryDate: line.deliveryDate,
    };
  }
}

// --------------------------------------------------------------- functions

/** Orders of the user's branches only. */
export function branchFilter(principal: ShopPrincipal): Prisma.OrderWhereInput {
  return principal.allBranches ? {} : { branchId: { in: [...principal.branchIds] } };
}

/**
 * Search by receipt number or customer. A receipt number matches whatever
 * separator, leading zeros or letter case is typed: "mb-1" finds MB/001.
 */
function searchFilters(q: string): Prisma.OrderWhereInput[] {
  const filters: Prisma.OrderWhereInput[] = [
    { customer: { name: { contains: q, mode: 'insensitive' } } },
  ];
  const phone = phoneSearchPrefix(q);
  if (phone) filters.push({ customer: { phone: { startsWith: phone } } });

  const receipt = /^([^\d]*?)[\s/\-._]*0*(\d+)[\s/\-._]*([^\d]*)$/.exec(q);
  if (receipt) {
    const [, prefix = '', number, suffix = ''] = receipt;
    filters.push({
      receiptKey: `${prefix.trim().toUpperCase()}|${number}|${suffix.trim().toUpperCase()}`,
    });
    if (!prefix && !suffix) filters.push({ receiptKey: { contains: `|${number}|` } });
  }
  return filters;
}

interface OrderFields {
  trialDate?: Date | null;
  deliveryDate?: Date | null;
  discount?: bigint;
  advance?: { amount: bigint; method: PaymentMethod; reference: string | null } | null;
}

/** Dates, discount and advance. Undefined means "not sent". */
function checkOrderFields(input: OrderUpdate | OrderDraft, errors: FieldError[]): OrderFields {
  const fields: OrderFields = {
    trialDate: dateValue(input.trialDate),
    deliveryDate: dateValue(input.deliveryDate),
  };
  // ORD-4: delivery before trial is refused. Trial is optional.
  if (fields.trialDate && fields.deliveryDate && fields.deliveryDate < fields.trialDate) {
    errors.push({ field: 'deliveryDate', message: 'BEFORE_TRIAL' });
  }
  if (input.discount !== undefined) {
    const discount = parseMoney(input.discount);
    if (discount === null) errors.push({ field: 'discount', message: 'INVALID' });
    else fields.discount = discount;
  }
  if (input.advance === null) fields.advance = null;
  else if (input.advance) {
    const amount = parseMoney(input.advance.amount);
    if (amount === null || amount === 0n)
      errors.push({ field: 'advance/amount', message: 'INVALID' });
    const reference = input.advance.reference?.trim() || null;
    // PAY-4: a bank transfer asks for a reference.
    if (input.advance.method === 'bank_transfer' && !reference) {
      errors.push({ field: 'advance/reference', message: 'REQUIRED' });
    }
    fields.advance = { amount: amount ?? 0n, method: input.advance.method, reference };
  }
  return fields;
}

/**
 * PAY-1: the discount never exceeds the charges. PAY-5: the advance is never
 * more than the total.
 */
function checkAmounts(
  lines: { quantity: number; chargePerPiece: bigint }[],
  discount: bigint,
  advance: bigint | null,
  errors: FieldError[],
): void {
  const charges = lines.reduce((sum, l) => sum + BigInt(l.quantity) * l.chargePerPiece, 0n);
  if (discount > charges) errors.push({ field: 'discount', message: 'MORE_THAN_CHARGES' });
  else if (advance !== null && advance > charges - discount) {
    errors.push({ field: 'advance/amount', message: 'AMOUNT_TOO_HIGH' });
  }
}

function existingLines(order: OrderRow) {
  return order.lines.map((l) => ({
    quantity: l.quantity,
    chargePerPiece: paisa(l.chargePerPiece),
  }));
}

/** Whole paisa as text for a numeric(12,2) column. Prisma takes decimals as text without rounding. */
export function money(amount: bigint): string {
  return formatMoney(amount);
}
