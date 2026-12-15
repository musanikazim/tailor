import { Injectable } from '@nestjs/common';
import type { Payment, PaymentCreate, RefundCreate } from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import { checkPayment, checkRefund, checkReversal, formatMoney, parseMoney } from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { ledger, orderTotals, paisa, totalsView } from './order-view.js';
import { OrdersService, money } from './orders.service.js';
import { OutboxService } from './outbox.service.js';

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

type PaymentRow = Prisma.PaymentGetPayload<object>;

/**
 * Payments, refunds and reversals (PAY-3 to PAY-7). The table is add only:
 * nothing is ever changed or erased, and a mistake is undone by a reversal.
 *
 * Each change locks the order row first, so two payments taken at the same
 * moment cannot both pass the "not more than the balance" check.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async list(principal: ShopPrincipal, orderId: string): Promise<{ items: Payment[] }> {
    const order = await this.orders.find(principal, orderId);
    return { items: await this.toPayments(order.payments) };
  }

  async record(orderId: string, input: PaymentCreate, actor: Actor): Promise<Payment> {
    const order = await this.lockSubmitted(actor.principal, orderId);
    const amount = readAmount(input.amount);
    const reference = checkReference(input.method, input.reference);

    // PAY-5: a payment cannot exceed the outstanding amount.
    const totals = orderTotals(order);
    const problem = checkPayment(totals, amount);
    if (problem) throw amountError(problem, formatMoney(totals.balance));

    return this.add(order.id, order.branchId, actor, {
      type: 'payment',
      amount,
      method: input.method,
      reference,
      reason: null,
      reversesId: null,
      event: 'payment.received',
    });
  }

  async refund(orderId: string, input: RefundCreate, actor: Actor): Promise<Payment> {
    const order = await this.lockSubmitted(actor.principal, orderId);
    const amount = readAmount(input.amount);
    const reference = checkReference(input.method, input.reference);

    // PAY-6: a refund cannot exceed the amount received.
    const totals = orderTotals(order);
    const problem = checkRefund(totals, amount);
    if (problem) throw amountError(problem, formatMoney(totals.paid));

    return this.add(order.id, order.branchId, actor, {
      type: 'refund',
      amount,
      method: input.method,
      reference,
      reason: input.reason.trim(),
      reversesId: null,
      event: 'payment.refunded',
    });
  }

  /** PAY-7: undoes a payment or refund once, with a reason. */
  async reverse(paymentId: string, reason: string, actor: Actor): Promise<Payment> {
    const target = await this.db.tx.payment.findUnique({ where: { id: paymentId } });
    if (!target) throw new AppError('NOT_FOUND');
    const order = await this.lockSubmitted(actor.principal, target.orderId);

    const problem = checkReversal(paymentId, ledger(order.payments));
    if (problem === 'NOT_FOUND') throw new AppError('NOT_FOUND');
    if (problem)
      throw new AppError('VALIDATION_FAILED', undefined, [{ field: 'id', message: problem }]);

    return this.add(order.id, order.branchId, actor, {
      type: 'reversal',
      amount: paisa(target.amount),
      method: null,
      reference: null,
      reason: reason.trim(),
      reversesId: paymentId,
      event: 'payment.reversed',
    });
  }

  /** Locks the order and checks that money can be taken on it. */
  private async lockSubmitted(principal: ShopPrincipal, orderId: string) {
    await this.db.tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await this.orders.find(principal, orderId);
    // Money is taken once the order is submitted. A draft's advance is saved on submit.
    if (order.status === 'draft')
      throw new AppError('ORDER_LOCKED', 'Submit the order before taking payments');
    return order;
  }

  private async add(
    orderId: string,
    branchId: string,
    actor: Actor,
    entry: {
      type: 'payment' | 'refund' | 'reversal';
      amount: bigint;
      method: PaymentCreate['method'] | null;
      reference: string | null;
      reason: string | null;
      reversesId: string | null;
      event: string;
    },
  ): Promise<Payment> {
    const row = await this.db.tx.payment.create({
      data: {
        shopId: this.db.shopId,
        orderId,
        type: entry.type,
        amount: money(entry.amount),
        method: entry.method,
        reference: entry.reference,
        reason: entry.reason,
        reversesId: entry.reversesId,
        // The money is booked to the order's branch.
        branchId,
        userId: actor.principal.userId,
      },
    });
    const order = await this.orders.reload(orderId);
    await this.orders.saveTotal(order);
    const totals = totalsView(orderTotals(order));

    await this.audit.record({
      userId: actor.principal.userId,
      action: entry.event,
      record: 'order',
      recordId: orderId,
      newValue: {
        paymentId: row.id,
        type: entry.type,
        amount: formatMoney(entry.amount),
        balance: totals.balance,
      },
      reason: entry.reason,
      requestId: actor.requestId,
    });
    await this.outbox.add(entry.event, {
      orderId,
      paymentId: row.id,
      amount: formatMoney(entry.amount),
    });
    const [payment] = await this.toPayments([row]);
    return payment!;
  }

  private async toPayments(rows: PaymentRow[]): Promise<Payment[]> {
    const users = await this.db.tx.user.findMany({
      where: {
        id: { in: [...new Set(rows.map((r) => r.userId).filter((id): id is string => !!id))] },
      },
      select: { id: true, displayName: true },
    });
    const names = new Map(users.map((u) => [u.id, u.displayName]));
    // Reversals of this order, to show which entries were undone.
    const reversals = await this.db.tx.payment.findMany({
      where: { reversesId: { in: rows.map((r) => r.id) } },
      select: { id: true, reversesId: true },
    });
    const reversedBy = new Map(reversals.map((r) => [r.reversesId!, r.id]));
    return rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      type: r.type,
      amount: formatMoney(paisa(r.amount)),
      method: r.method,
      reference: r.reference,
      reason: r.reason,
      reversesId: r.reversesId,
      reversedById: reversedBy.get(r.id) ?? null,
      branchId: r.branchId,
      userName: r.userId ? (names.get(r.userId) ?? null) : null,
      at: r.at.toISOString(),
    }));
  }
}

function readAmount(text: string): bigint {
  const amount = parseMoney(text);
  if (amount === null || amount === 0n)
    throw AppError.validation([{ field: 'amount', message: 'INVALID' }]);
  return amount;
}

/** PAY-4: a bank transfer asks for a reference. */
function checkReference(
  method: PaymentCreate['method'],
  reference: string | null | undefined,
): string | null {
  const text = reference?.trim() || null;
  if (method === 'bank_transfer' && !text) {
    throw AppError.validation([{ field: 'reference', message: 'REQUIRED' }]);
  }
  return text;
}

/** AMOUNT_TOO_HIGH carries the most that may be taken, so the screen can show it. */
function amountError(problem: 'AMOUNT_NOT_POSITIVE' | 'AMOUNT_TOO_HIGH', limit: string): AppError {
  if (problem === 'AMOUNT_NOT_POSITIVE')
    return AppError.validation([{ field: 'amount', message: 'INVALID' }]);
  return new AppError(
    'AMOUNT_TOO_HIGH',
    undefined,
    [{ field: 'amount', message: 'AMOUNT_TOO_HIGH' }],
    {
      limit,
    },
  );
}
