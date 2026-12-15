import type {
  FormValues,
  OrderLine,
  OrderSummary,
  OrderTotals,
  OrderView,
  OrderWorkLine,
  OrderWorkView,
} from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import {
  computeTotals,
  formatMoney,
  type FormVersionDefinition,
  type LedgerEntry,
  type Totals,
} from '@tailor/rules';

/** Everything needed to show an order. Load with ORDER_INCLUDE. */
export const ORDER_INCLUDE = {
  branch: { select: { id: true, name: true } },
  customer: { select: { id: true, name: true, phone: true } },
  lines: {
    orderBy: { position: 'asc' },
    include: {
      formVersion: {
        select: {
          id: true,
          formId: true,
          versionNo: true,
          nameEn: true,
          nameUr: true,
          definition: true,
        },
      },
      pieces: { orderBy: { pieceNo: 'asc' } },
    },
  },
  payments: { orderBy: { at: 'asc' } },
} satisfies Prisma.OrderInclude;

export type OrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
type LineRow = OrderRow['lines'][number];

/** Amounts in the database are numeric(12,2). Prisma gives Decimal; read it as text. */
export function paisa(amount: Prisma.Decimal | { toFixed(digits: number): string }): bigint {
  const [whole, fraction] = amount.toFixed(2).split('.');
  const sign = whole!.startsWith('-') ? -1n : 1n;
  return sign * (BigInt(whole!.replace('-', '')) * 100n + BigInt(fraction!));
}

/** A date column as YYYY-MM-DD. */
export function dateText(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** "2027-01-15" as a date column value. */
export function dateValue(text: string | null | undefined): Date | null | undefined {
  if (text === undefined) return undefined;
  return text === null ? null : new Date(`${text}T00:00:00.000Z`);
}

/**
 * Totals of an order (PAY-1, PAY-2). A draft has no pieces yet, so its
 * charges come from the lines.
 */
export function orderTotals(order: OrderRow): Totals {
  const pieces =
    order.status === 'draft'
      ? order.lines.flatMap((line) =>
          Array.from({ length: line.quantity }, () => ({
            charge: paisa(line.chargePerPiece),
            cancelled: false,
            keptCancelCharge: 0n,
          })),
        )
      : order.lines.flatMap((line) =>
          line.pieces.map((piece) => ({
            charge: paisa(line.chargePerPiece),
            cancelled: piece.status === 'cancelled',
            keptCancelCharge: piece.cancelCharge ? paisa(piece.cancelCharge) : 0n,
          })),
        );
  return computeTotals({
    pieces,
    alterationCharges: [],
    discount: paisa(order.discount),
    entries: ledger(order.payments),
  });
}

export function ledger(rows: OrderRow['payments']): LedgerEntry[] {
  return rows.map((p) => ({
    id: p.id,
    type: p.type,
    amount: paisa(p.amount),
    reversesId: p.reversesId,
  }));
}

export function totalsView(totals: Totals): OrderTotals {
  return {
    activeCharges: formatMoney(totals.activeCharges),
    discountUsed: formatMoney(totals.discountUsed),
    total: formatMoney(totals.total),
    paid: formatMoney(totals.paid),
    balance: formatMoney(totals.balance),
  };
}

/** The values of a line, as sent and received by the API. */
export function lineValues(line: { measurements: unknown; choices: unknown }): FormValues {
  return {
    ...(line.measurements as FormValues),
    ...(line.choices as FormValues),
  };
}

export function versionDefinition(line: LineRow): FormVersionDefinition {
  return line.formVersion.definition as unknown as FormVersionDefinition;
}

function workLine(line: LineRow): OrderWorkLine {
  return {
    id: line.id,
    position: line.position,
    form: {
      formId: line.formVersion.formId,
      versionId: line.formVersion.id,
      versionNo: line.formVersion.versionNo,
      nameEn: line.formVersion.nameEn,
      nameUr: line.formVersion.nameUr,
    },
    quantity: line.quantity,
    values: lineValues(line),
    instructions: line.instructions,
    trialDate: dateText(line.trialDate),
    deliveryDate: dateText(line.deliveryDate),
    pieces: line.pieces.map((piece) => ({
      id: piece.id,
      pieceNo: piece.pieceNo,
      quantity: line.quantity,
      status: piece.status,
      assigneeId: piece.assigneeId,
      stitchedBy: piece.stitchedBy,
    })),
  };
}

/**
 * The order without any amount field (TSD "Hiding amounts"). Built field by
 * field, never by removing amounts from the full view, so a new amount field
 * can never leak into it.
 */
export function toWorkView(order: OrderRow): OrderWorkView {
  return {
    view: 'work',
    id: order.id,
    branch: order.branch,
    customer: order.customer,
    status: order.status,
    receiptNo: order.receiptNo,
    revision: order.revision,
    bookedAt: order.bookedAt?.toISOString() ?? null,
    trialDate: dateText(order.trialDate),
    deliveryDate: dateText(order.deliveryDate),
    notes: order.notes,
    lines: order.lines.map(workLine),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    version: order.version,
  };
}

/** The order with amounts. Only for users with payments.view. */
export function toFullView(order: OrderRow, currency: string): OrderView {
  const work = toWorkView(order);
  const lines: OrderLine[] = order.lines.map((line, i) => ({
    ...work.lines[i]!,
    chargePerPiece: formatMoney(paisa(line.chargePerPiece)),
  }));
  return {
    ...work,
    view: 'full',
    lines,
    currency,
    discount: formatMoney(paisa(order.discount)),
    advance:
      order.advanceAmount && order.advanceMethod
        ? {
            amount: formatMoney(paisa(order.advanceAmount)),
            method: order.advanceMethod,
            reference: order.advanceReference,
          }
        : null,
    totals: totalsView(orderTotals(order)),
  };
}

export const SUMMARY_INCLUDE = {
  branch: { select: { id: true, name: true } },
  customer: { select: { id: true, name: true, phone: true } },
  lines: {
    orderBy: { position: 'asc' },
    select: { quantity: true, formVersion: { select: { nameEn: true, nameUr: true } } },
  },
} satisfies Prisma.OrderInclude;

export function toSummary(
  row: Prisma.OrderGetPayload<{ include: typeof SUMMARY_INCLUDE }>,
): OrderSummary {
  return {
    id: row.id,
    status: row.status,
    receiptNo: row.receiptNo,
    customer: row.customer,
    branch: row.branch,
    garments: row.lines.map((l) => ({
      nameEn: l.formVersion.nameEn,
      nameUr: l.formVersion.nameUr,
      quantity: l.quantity,
    })),
    bookedAt: row.bookedAt?.toISOString() ?? null,
    deliveryDate: dateText(row.deliveryDate),
    createdAt: row.createdAt.toISOString(),
  };
}
