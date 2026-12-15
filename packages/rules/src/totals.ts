/**
 * Order totals and payment checks (BRD PAY-1 to PAY-8, TSD "Totals").
 *
 *   active charges = sum of charge per piece for pieces not cancelled
 *   discount used  = the smaller of discount and active charges
 *   total          = active charges + alteration charges + kept cancellation charges - discount used
 *   paid           = payments - reversed payments - refunds (+ reversed refunds)
 *   balance        = total - paid
 *
 * A negative balance means a refund is due. All amounts are whole paisa.
 */
import { sumMoney } from './money.js';

export interface PieceCharge {
  charge: bigint;
  cancelled: boolean;
  /** Charge kept after a cancellation, when stitching had started (CAN-3). */
  keptCancelCharge: bigint;
}

export type LedgerEntryType = 'payment' | 'refund' | 'reversal';

/** One row of the add-only payments table. */
export interface LedgerEntry {
  id: string;
  type: LedgerEntryType;
  amount: bigint;
  /** Reversals only: the entry this one cancels. */
  reversesId?: string | null;
}

export interface TotalsInput {
  pieces: PieceCharge[];
  alterationCharges: bigint[];
  discount: bigint;
  entries: LedgerEntry[];
}

export interface Totals {
  activeCharges: bigint;
  discountUsed: bigint;
  total: bigint;
  paid: bigint;
  balance: bigint;
}

export function computeTotals(input: TotalsInput): Totals {
  const activeCharges = sumMoney(input.pieces.filter((p) => !p.cancelled).map((p) => p.charge));
  const keptCharges = sumMoney(
    input.pieces.filter((p) => p.cancelled).map((p) => p.keptCancelCharge),
  );
  const discountUsed = input.discount < activeCharges ? input.discount : activeCharges;
  const total = activeCharges + sumMoney(input.alterationCharges) + keptCharges - discountUsed;
  const paid = paidAmount(input.entries);
  return { activeCharges, discountUsed, total, paid, balance: total - paid };
}

/** Money received and kept: what the customer has actually paid so far. */
export function paidAmount(entries: LedgerEntry[]): bigint {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  let paid = 0n;
  for (const entry of entries) {
    if (entry.type === 'payment') paid += entry.amount;
    else if (entry.type === 'refund') paid -= entry.amount;
    else {
      // A reversal undoes the entry it points at, whichever way that went.
      const reversed = entry.reversesId ? byId.get(entry.reversesId) : undefined;
      paid += reversed?.type === 'refund' ? entry.amount : -entry.amount;
    }
  }
  return paid;
}

export type AmountProblem = 'AMOUNT_NOT_POSITIVE' | 'AMOUNT_TOO_HIGH';

/** PAY-5: a payment cannot be more than the outstanding amount. */
export function checkPayment(totals: Totals, amount: bigint): AmountProblem | null {
  if (amount <= 0n) return 'AMOUNT_NOT_POSITIVE';
  if (amount > totals.balance) return 'AMOUNT_TOO_HIGH';
  return null;
}

/** PAY-6: a refund cannot be more than the amount received. */
export function checkRefund(totals: Totals, amount: bigint): AmountProblem | null {
  if (amount <= 0n) return 'AMOUNT_NOT_POSITIVE';
  if (amount > totals.paid) return 'AMOUNT_TOO_HIGH';
  return null;
}

export type ReversalProblem = 'NOT_FOUND' | 'ALREADY_REVERSED' | 'CANNOT_REVERSE_REVERSAL';

/** PAY-7: payments are never edited. A mistake is undone once by a reversing entry. */
export function checkReversal(entryId: string, entries: LedgerEntry[]): ReversalProblem | null {
  const entry = entries.find((e) => e.id === entryId);
  if (!entry) return 'NOT_FOUND';
  if (entry.type === 'reversal') return 'CANNOT_REVERSE_REVERSAL';
  if (entries.some((e) => e.type === 'reversal' && e.reversesId === entryId)) {
    return 'ALREADY_REVERSED';
  }
  return null;
}

export type HandOverProblem = 'BALANCE_DUE' | 'REASON_REQUIRED';

/**
 * Handing over pieces (WRK-8, PAY-8). Decided by the shop owner (C5): the
 * whole order balance is due at the first pickup, even when only one piece is
 * collected. Users with `payments.deliver_with_balance` may hand over with a
 * balance, and must give a reason.
 */
export function checkHandOver(input: {
  balance: bigint;
  mayDeliverWithBalance: boolean;
  reason: string | null;
}): HandOverProblem | null {
  if (input.balance <= 0n) return null;
  if (!input.mayDeliverWithBalance) return 'BALANCE_DUE';
  if (!input.reason?.trim()) return 'REASON_REQUIRED';
  return null;
}
