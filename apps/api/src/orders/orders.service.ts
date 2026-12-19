import { Injectable } from '@nestjs/common';
import type {
  OrderDraft,
  OrderLineInput,
  OrderSummary,
  OrderRevise,
  OrderRevision as OrderRevisionView,
  OrderStatus,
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
  orderStatus,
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
  versionDefinition,
  type OrderRow,
} from './order-view.js';
import { OutboxService } from './outbox.service.js';
import { WorkContextService } from './work-context.service.js';
import { stageRow } from './work-view.js';

type RevisionPart = 'details' | 'measurements' | 'charges';

export interface Actor {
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
  /** A copied line still waiting to be checked (ORD-8). */
  copySource: Prisma.InputJsonValue | null;
}

export type OrderQuery = PageQuery & {
  q?: string;
  status?: OrderStatus;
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
    private readonly context: WorkContextService,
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
    const ctx = await this.context.forPieces(principal, allPieces(order));
    return principal.permissions.has('payments.view')
      ? toFullView(order, await this.currency(), ctx)
      : toWorkView(order, ctx);
  }

  /** The full view of an order just changed, for responses and revision copies. */
  async fullView(principal: ShopPrincipal, id: string): Promise<OrderView> {
    const order = await this.reload(id);
    const ctx = await this.context.forPieces(principal, allPieces(order));
    return toFullView(order, await this.currency(), ctx);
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

  /**
   * Saves a new draft. `copiedLines` is used only by copying (CopyService):
   * the copy details of each line, by the old line's ID.
   */
  async createDraft(
    input: OrderDraft,
    actor: Actor,
    copiedLines: Map<string, Prisma.InputJsonValue> = new Map(),
    copiedFromId: string | null = null,
  ): Promise<OrderView | OrderWorkView> {
    const errors: FieldError[] = [];
    if (!this.canUseBranch(actor.principal, input.branchId)) {
      errors.push({ field: 'branchId', message: 'NOT_ALLOWED' });
    }
    await this.checkCustomer(input.customerId, errors);
    const lines = await this.prepareLines(input.lines ?? [], errors, false, copiedLines);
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
        copiedFromId,
        createdById: actor.principal.userId,
        lines: { create: lines.map((line) => this.lineData(line)) },
      },
      include: ORDER_INCLUDE,
    });
    await this.saveTotal(order);
    await this.audit.record({
      userId: actor.principal.userId,
      action: copiedFromId ? 'order.copied' : 'order.draft_created',
      record: 'order',
      recordId: order.id,
      newValue: copiedFromId ? { copiedFromId } : undefined,
      requestId: actor.requestId,
    });
    return this.get(actor.principal, order.id);
  }

  /** Changes a draft. Sending `lines` replaces every line. */
  async updateDraft(
    id: string,
    input: OrderUpdate,
    actor: Actor,
  ): Promise<OrderView | OrderWorkView> {
    const existing = await this.find(actor.principal, id);
    if (existing.status !== 'draft') throw new AppError('ORDER_LOCKED');
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');

    const errors: FieldError[] = [];
    if (input.customerId) await this.checkCustomer(input.customerId, errors);
    // Copied lines keep their copy details while the user still sends copiedFromLineId.
    const copied = new Map(
      existing.lines
        .filter((l) => l.copySource !== null)
        .map((l) => [
          (l.copySource as { fromLineId: string }).fromLineId,
          l.copySource as Prisma.InputJsonValue,
        ]),
    );
    const lines = input.lines ? await this.prepareLines(input.lines, errors, false, copied) : null;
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
    return this.get(actor.principal, id);
  }

  // ------------------------------------------------------------- submit

  /**
   * Locks the draft and issues its number (ORD-6, TSD "Submitting an order").
   * Runs in the request's single transaction: if any step fails, nothing is
   * saved and no number is used.
   */
  async submit(id: string, version: number, actor: Actor): Promise<OrderView | OrderWorkView> {
    // Lock the draft first, so two submits of the same order run one after the other.
    await this.db.tx.$queryRaw`SELECT id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    const draft = await this.find(actor.principal, id);
    if (draft.status !== 'draft') throw new AppError('ORDER_LOCKED');
    if (draft.version !== version) throw new AppError('VERSION_CONFLICT');

    // Required fields and dates.
    const errors: FieldError[] = [];
    checkAmounts(
      existingLines(draft),
      paisa(draft.discount),
      draft.advanceAmount ? paisa(draft.advanceAmount) : null,
      errors,
    );
    if (draft.lines.length === 0) errors.push({ field: 'lines', message: 'REQUIRED' });
    if (!draft.deliveryDate) errors.push({ field: 'deliveryDate', message: 'REQUIRED' });
    for (const [i, line] of draft.lines.entries()) {
      // Copied values must be checked by a person first (ORD-8).
      if (line.copySource !== null)
        errors.push({ field: `lines/${i}/copiedFromLineId`, message: 'NOT_CONFIRMED' });
      const definition = line.formVersion.definition as unknown as FormVersionDefinition;
      const check = checkFormValues(definition, {
        ...(line.measurements as object),
        ...(line.choices as object),
      });
      await this.checkImages(definition, check.values);
      for (const e of check.errors)
        errors.push({ field: `lines/${i}/values/${e.key}`, message: e.code });
    }
    if (errors.length) throw AppError.validation(errors);

    // Pieces: quantity 3 gives 1 of 3, 2 of 3 and 3 of 3 (ORD-2), each given
    // to the default person of the first stage (TSD "Submitting an order").
    for (const line of draft.lines) {
      await this.addPieces(id, line.id, 1, line.quantity, actor);
    }

    // The advance becomes the first payment. It cannot be more than the total (PAY-5).
    if (draft.advanceAmount && draft.advanceMethod) {
      const totals = orderTotals(draft);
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

    // The draft lock protects these relations. Read them once, after inserting
    // the pieces and payment, before blocking other orders on the series lock.
    const prepared = await this.reload(id);
    const pieces = allPieces(prepared);
    const ctx = await this.context.forPieces(actor.principal, pieces);
    const currency = await this.currency();
    const totals = orderTotals({ ...prepared, status: 'in_progress' });

    // The number is taken as late as possible (PRF-2): its row lock queues
    // every submit of the branch until this transaction commits.
    const number = await this.numbering.issue(this.db.tx, draft.branchId);

    let saved;
    try {
      saved = await this.db.tx.order.update({
        where: { id },
        data: {
          status: orderStatus(pieces, totals.balance, totals.paid),
          total: money(totals.total),
          paid: money(totals.paid),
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

    // Use the persisted scalar values, including version and booking time.
    const view = toFullView({ ...prepared, ...saved }, currency, ctx);

    // Revision 1 is a full copy of the order as submitted.
    await this.db.tx.orderRevision.create({
      data: {
        shopId: this.db.shopId,
        orderId: id,
        revision: 1,
        snapshot: { parts: [], order: view } as unknown as Prisma.InputJsonValue,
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
    return actor.principal.permissions.has('payments.view')
      ? view
      : toWorkView({ ...prepared, ...saved }, ctx);
  }

  // ------------------------------------------------------------- edit after submit

  /**
   * ORD-7, TSD "Editing a submitted order": a reason, the permission for each
   * part changed, and a new revision saved as a full copy. Pieces already
   * delivered or cancelled are not changed, so values and charges of a line
   * with a piece handed over are refused: that is an alteration. Lowering a
   * quantity means cancelling pieces; raising it adds pieces at the first stage.
   */
  async revise(id: string, input: OrderRevise, actor: Actor): Promise<OrderView | OrderWorkView> {
    await this.find(actor.principal, id);
    await this.db.tx.$queryRaw`SELECT id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    const order = await this.find(actor.principal, id);
    if (order.status === 'draft') throw new AppError('STATUS_NOT_ALLOWED');
    if (order.version !== input.version) throw new AppError('VERSION_CONFLICT');

    const errors: FieldError[] = [];
    const parts = new Set<RevisionPart>();
    const orderData: Prisma.OrderUncheckedUpdateInput = {};
    let datesChanged = false;
    const fields = checkOrderFields(
      { trialDate: input.trialDate, deliveryDate: input.deliveryDate, discount: input.discount },
      errors,
    );

    if (fields.trialDate !== undefined && !sameDate(fields.trialDate, order.trialDate)) {
      orderData.trialDate = fields.trialDate;
      datesChanged = true;
      parts.add('details');
    }
    if (fields.deliveryDate !== undefined && !sameDate(fields.deliveryDate, order.deliveryDate)) {
      if (fields.deliveryDate === null) errors.push({ field: 'deliveryDate', message: 'REQUIRED' });
      orderData.deliveryDate = fields.deliveryDate;
      datesChanged = true;
      parts.add('details');
    }
    const trial =
      orderData.trialDate === undefined ? order.trialDate : (orderData.trialDate as Date | null);
    const delivery =
      orderData.deliveryDate === undefined
        ? order.deliveryDate
        : (orderData.deliveryDate as Date | null);
    if (trial && delivery && delivery < trial)
      errors.push({ field: 'deliveryDate', message: 'BEFORE_TRIAL' });
    if (input.notes !== undefined && (input.notes?.trim() || null) !== order.notes) {
      orderData.notes = input.notes?.trim() || null;
      parts.add('details');
    }
    if (fields.discount !== undefined && fields.discount !== paisa(order.discount)) {
      orderData.discount = money(fields.discount);
      parts.add('charges');
    }

    // Line changes, checked before anything is saved.
    const lineUpdates: {
      id: string;
      data: Prisma.OrderLineUncheckedUpdateInput;
      addFrom: number;
      addTo: number;
    }[] = [];
    for (const [i, change] of (input.lines ?? []).entries()) {
      const at = `lines/${i}`;
      const line = order.lines.find((l) => l.id === change.id);
      if (!line) {
        errors.push({ field: `${at}/id`, message: 'NOT_FOUND' });
        continue;
      }
      const handedOver = line.pieces.some((p) => p.deliveredAt !== null);
      const data: Prisma.OrderLineUncheckedUpdateInput = {};
      let addTo = line.quantity;

      if (
        change.instructions !== undefined &&
        (change.instructions?.trim() || null) !== line.instructions
      ) {
        data.instructions = change.instructions?.trim() || null;
        parts.add('details');
      }
      const lineTrial = dateValue(change.trialDate);
      const lineDelivery = dateValue(change.deliveryDate);
      if (lineTrial !== undefined && !sameDate(lineTrial, line.trialDate)) {
        data.trialDate = lineTrial;
        parts.add('details');
        datesChanged = true;
      }
      if (lineDelivery !== undefined && !sameDate(lineDelivery, line.deliveryDate)) {
        data.deliveryDate = lineDelivery;
        parts.add('details');
        datesChanged = true;
      }
      const t = lineTrial === undefined ? line.trialDate : lineTrial;
      const d = lineDelivery === undefined ? line.deliveryDate : lineDelivery;
      if (t && d && d < t) errors.push({ field: `${at}/deliveryDate`, message: 'BEFORE_TRIAL' });

      if (change.values !== undefined) {
        const definition = versionDefinition(line);
        const check = checkFormValues(definition, change.values);
        await this.checkImages(definition, check.values);
        for (const e of check.errors)
          errors.push({ field: `${at}/values/${e.key}`, message: e.code });
        const split = splitValues(definition, check.values);
        if (
          JSON.stringify(split) !==
          JSON.stringify({ measurements: line.measurements, choices: line.choices })
        ) {
          if (handedOver) throw new AppError('STATUS_NOT_ALLOWED');
          data.measurements = split.measurements as Prisma.InputJsonValue;
          data.choices = split.choices as Prisma.InputJsonValue;
          parts.add('measurements');
        }
      }
      if (change.chargePerPiece !== undefined) {
        const charge = parseMoney(change.chargePerPiece);
        if (charge === null) errors.push({ field: `${at}/chargePerPiece`, message: 'INVALID' });
        else if (charge !== paisa(line.chargePerPiece)) {
          if (handedOver) throw new AppError('STATUS_NOT_ALLOWED');
          data.chargePerPiece = money(charge);
          parts.add('charges');
        }
      }
      if (change.quantity !== undefined && change.quantity !== line.quantity) {
        if (change.quantity < line.quantity) {
          errors.push({ field: `${at}/quantity`, message: 'CANCEL_PIECES_INSTEAD' });
        } else {
          data.quantity = change.quantity;
          addTo = change.quantity;
          parts.add('charges');
        }
      }
      if (Object.keys(data).length) {
        lineUpdates.push({ id: line.id, data, addFrom: line.quantity + 1, addTo });
      }
    }

    if (errors.length) throw AppError.validation(errors);
    if (parts.size === 0) throw AppError.validation([{ field: 'reason', message: 'NO_CHANGES' }]);
    for (const part of parts) {
      if (!actor.principal.permissions.has(`orders.edit.${part}`)) {
        throw new AppError('PERMISSION_DENIED');
      }
    }

    const before = await this.fullView(actor.principal, id);
    for (const update of lineUpdates) {
      await this.db.tx.orderLine.update({
        where: { id: update.id },
        data: { ...update.data, version: { increment: 1 } },
      });
      if (update.addTo >= update.addFrom) {
        await this.addPieces(id, update.id, update.addFrom, update.addTo, actor);
      }
    }
    const revision = order.revision + 1;
    await this.db.tx.order.update({
      where: { id },
      data: { ...orderData, revision, version: { increment: 1 } },
    });

    // PAY-1: the discount never exceeds the charges of active pieces.
    const changed = await this.reload(id);
    const totals = orderTotals(changed);
    if (paisa(changed.discount) > totals.activeCharges) {
      throw AppError.validation([{ field: 'discount', message: 'MORE_THAN_CHARGES' }]);
    }
    await this.saveTotal(changed);
    const after = await this.fullView(actor.principal, id);

    const reason = input.reason.trim();
    await this.db.tx.orderRevision.create({
      data: {
        shopId: this.db.shopId,
        orderId: id,
        revision,
        snapshot: { parts: [...parts], order: after } as unknown as Prisma.InputJsonValue,
        reason,
        userId: actor.principal.userId,
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'order.revised',
      record: 'order',
      recordId: id,
      oldValue: { revision: order.revision, total: before.totals.total },
      newValue: { revision, parts: [...parts], total: after.totals.total },
      reason,
      requestId: actor.requestId,
    });
    // Assigned tailors are alerted, and their slip shows the new revision.
    await this.outbox.add('order.revised', {
      orderId: id,
      revision,
      parts: [...parts],
      // The customer is told when a trial or delivery date moved (MSG-2).
      datesChanged,
      assignees: [
        ...new Set(
          allPieces(changed)
            .map((p) => p.assigneeId)
            .filter((x): x is string => !!x),
        ),
      ],
    });
    return this.get(actor.principal, id);
  }

  /** Revision history, oldest first. No amounts. */
  async revisions(principal: ShopPrincipal, id: string): Promise<{ items: OrderRevisionView[] }> {
    await this.find(principal, id);
    const rows = await this.db.tx.orderRevision.findMany({
      where: { orderId: id },
      orderBy: { revision: 'asc' },
      select: { revision: true, reason: true, userId: true, at: true, snapshot: true },
    });
    const users = await this.db.tx.user.findMany({
      where: { id: { in: rows.map((r) => r.userId).filter((x): x is string => !!x) } },
      select: { id: true, displayName: true },
    });
    const names = new Map(users.map((u) => [u.id, u.displayName]));
    return {
      items: rows.map((r) => ({
        revision: r.revision,
        reason: r.reason,
        parts: (r.snapshot as { parts?: RevisionPart[] }).parts ?? [],
        userName: r.userId ? (names.get(r.userId) ?? null) : null,
        at: r.at.toISOString(),
      })),
    };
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
        payments: open.map((p) => ({
          id: p.id,
          type: p.type,
          ...(may.has('payments.view') ? { amount: p.amount.toFixed(2) } : {}),
        })),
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

  /**
   * Keeps orders.total, orders.paid and the order status in step with the
   * lines, pieces and payments. Called in the same transaction as every change.
   * The status is worked out from the pieces (decision C2).
   */
  async saveTotal(order: OrderRow): Promise<void> {
    const totals = orderTotals(order);
    const status =
      order.status === 'draft'
        ? 'draft'
        : orderStatus(allPieces(order), totals.balance, totals.paid);
    await this.db.tx.order.update({
      where: { id: order.id },
      data: { total: money(totals.total), paid: money(totals.paid), status },
    });
    // Messages and webhooks follow the whole order's status (see messageEventFor).
    if (order.status !== 'draft' && status !== order.status) {
      await this.outbox.add('order.status_changed', {
        orderId: order.id,
        receiptNo: order.receiptNo,
        from: order.status,
        to: status,
      });
    }
  }

  /**
   * New pieces of a line, numbered from `from`, at the first stage and with its
   * default person. Each gets a "submit" event to start its history.
   */
  private async addPieces(
    orderId: string,
    lineId: string,
    from: number,
    to: number,
    actor: Actor,
  ): Promise<void> {
    const ctx = await this.context.build(actor.principal);
    const first = stageRow({ status: 'assigned', stageId: null }, ctx);
    for (let pieceNo = from; pieceNo <= to; pieceNo++) {
      const piece = await this.db.tx.piece.create({
        data: {
          shopId: this.db.shopId,
          orderId,
          lineId,
          pieceNo,
          assigneeId: first?.key === 'stitching' ? null : (first?.defaultUserId ?? null),
        },
      });
      await this.db.tx.pieceEvent.create({
        data: {
          shopId: this.db.shopId,
          orderId,
          pieceId: piece.id,
          action: 'submit',
          toStatus: 'assigned',
          assigneeId: piece.assigneeId,
          userId: actor.principal.userId,
        },
      });
    }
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

  async checkImages(definition: FormVersionDefinition, values: Record<string, FieldValue>) {
    const ids = new Set<string>();
    for (const group of definition.groups) {
      for (const field of group.fields) {
        const value = values[field.key];
        if (field.type === 'image' && typeof value === 'string') ids.add(value);
      }
    }
    if (!ids.size) return;
    const count = await this.db.tx.file.count({
      where: { shopId: this.db.shopId, purpose: 'fabric', id: { in: [...ids] } },
    });
    if (count !== ids.size) throw new AppError('NOT_FOUND');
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
    copied: Map<string, Prisma.InputJsonValue> = new Map(),
  ): Promise<PreparedLine[]> {
    const versions = await this.db.tx.formVersion.findMany({
      where: { id: { in: [...new Set(input.map((l) => l.formVersionId))] } },
      select: { id: true, definition: true, form: { select: { defaultCharge: true } } },
    });
    const byId = new Map(
      versions.map((v) => [v.id, v.definition as unknown as FormVersionDefinition]),
    );

    const prepared: PreparedLine[] = [];
    for (const [i, line] of input.entries()) {
      const at = `lines/${i}`;
      const definition = byId.get(line.formVersionId);
      if (!definition) {
        errors.push({ field: `${at}/formVersionId`, message: 'NOT_FOUND' });
        continue;
      }
      const configured = versions.find((v) => v.id === line.formVersionId)?.form.defaultCharge;
      const charge = configured ?? parseMoney(line.chargePerPiece);
      if (charge === null) errors.push({ field: `${at}/chargePerPiece`, message: 'INVALID' });

      const check = checkFormValues(definition, line.values ?? {});
      await this.checkImages(definition, check.values);
      for (const e of check.errors) {
        if (requireAll || e.code !== 'REQUIRED')
          errors.push({ field: `${at}/values/${e.key}`, message: e.code });
      }
      const trialDate = dateValue(line.trialDate) ?? null;
      const deliveryDate = dateValue(line.deliveryDate) ?? null;
      if (trialDate && deliveryDate && deliveryDate < trialDate) {
        errors.push({ field: `${at}/deliveryDate`, message: 'BEFORE_TRIAL' });
      }

      // A line may only say it is a copy if it was made by copying.
      const copySource = line.copiedFromLineId ? copied.get(line.copiedFromLineId) : undefined;
      if (line.copiedFromLineId && !copySource) {
        errors.push({ field: `${at}/copiedFromLineId`, message: 'NOT_FOUND' });
      }

      const { measurements, choices } = splitValues(definition, check.values);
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
        copySource: copySource ?? null,
      });
    }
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
      copySource: line.copySource ?? Prisma.DbNull,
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
export function searchFilters(q: string): Prisma.OrderWhereInput[] {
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
function checkOrderFields(
  input: Pick<OrderUpdate, 'trialDate' | 'deliveryDate' | 'discount' | 'advance'>,
  errors: FieldError[],
): OrderFields {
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

/** Measurements and other values are kept in separate columns (TSD data model). */
function splitValues(definition: FormVersionDefinition, values: Record<string, FieldValue>) {
  const measurementKeys = new Set(
    definition.groups
      .flatMap((g) => g.fields)
      .filter((f) => f.type === 'measurement')
      .map((f) => f.key),
  );
  const measurements: Record<string, FieldValue> = {};
  const choices: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(values)) {
    (measurementKeys.has(key) ? measurements : choices)[key] = value;
  }
  return { measurements, choices };
}

function sameDate(a: Date | null, b: Date | null): boolean {
  return (a?.getTime() ?? null) === (b?.getTime() ?? null);
}

function allPieces(order: OrderRow) {
  return order.lines.flatMap((line) => line.pieces);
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
