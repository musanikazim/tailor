import { Injectable } from '@nestjs/common';
import { Prisma } from '@tailor/database';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';

/** Report names (BRD REP-1 to REP-7). */
export const REPORT_NAMES = [
  'activity',
  'order-status',
  'payments',
  'outstanding',
  'delivery',
  'cancelled',
  'stitching',
] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

export type CellType = 'text' | 'number' | 'money' | 'date' | 'yesno';
export interface ReportColumn {
  key: string;
  type: CellType;
}
export type Cell = string | number | boolean | null;
export interface Report {
  name: ReportName;
  from: string;
  to: string;
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  /** Sums of the number and money columns. */
  totals: Record<string, Cell>;
}

export interface ReportFilters {
  from?: string;
  to?: string;
  branchId?: string;
  formId?: string;
}

/** Reports that are about money only; they need payments.view. */
const MONEY_REPORTS: ReportName[] = ['payments', 'outstanding'];
const MAX_DAYS = 366;

/**
 * Dashboard and reports (BRD "Dashboard" and "Reports").
 *
 * Read only, straight from the tables: the one module allowed to do so (TSD
 * "Modules"). Row security still limits every query to the caller's shop.
 * Each dashboard figure is worked out from the same rows as the report it
 * opens, so the two always match.
 *
 * Amount columns are only built for users holding payments.view. Users
 * without it get the same report with those columns left out, never filled
 * and then hidden.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  async report(principal: ShopPrincipal, name: ReportName, input: ReportFilters): Promise<Report> {
    const money = principal.permissions.has('payments.view');
    if (MONEY_REPORTS.includes(name) && !money) throw new AppError('PERMISSION_DENIED');
    const f = await this.filters(principal, input);
    const built = await this.build(name, f);
    const columns = money ? built.columns : built.columns.filter((c) => c.type !== 'money');
    const keys = new Set(columns.map((c) => c.key));
    const rows = built.rows.map((row) =>
      Object.fromEntries(Object.entries(row).filter(([k]) => keys.has(k))),
    );
    return { name, from: f.from, to: f.to, columns, rows, totals: totalsOf(columns, rows) };
  }

  /** Dashboard figures for a period. Amounts only with payments.view. */
  async dashboard(principal: ShopPrincipal, input: ReportFilters) {
    const f = await this.filters(principal, input);
    const statusReport = await this.build('order-status', f);
    const delivery = await this.build('delivery', f);
    const [pieces] = await this.db.tx.$queryRaw<Record<string, number>[]>`
      SELECT
        count(*) FILTER (WHERE p.status IN ('assigned', 'in_stitching', 'in_stage', 'alteration_required'))::int AS "underStitching",
        count(*) FILTER (WHERE p.status = 'awaiting_trial')::int AS "awaitingTrial",
        count(*) FILTER (WHERE p.status = 'ready_for_delivery')::int AS "readyForDelivery",
        count(*) FILTER (WHERE ${localDate(Prisma.sql`p.finalized_at`, f.tz)} BETWEEN ${f.fromDate} AND ${f.toDate})::int AS "completed",
        count(*) FILTER (WHERE p.status NOT IN ('delivered', 'cancelled', 'ready_for_delivery')
          AND coalesce(a.due_date, l.delivery_date, o.delivery_date) < ${f.today})::int AS "latePieces",
        count(*) FILTER (WHERE p.status NOT IN ('delivered', 'cancelled')
          AND (a.trial_date = ${f.today}
            OR (p.finalized_at IS NULL AND coalesce(l.trial_date, o.trial_date) = ${f.today})))::int AS "trialsToday"
      FROM pieces p
      JOIN orders o ON o.id = p.order_id
      JOIN order_lines l ON l.id = p.line_id
      LEFT JOIN alterations a ON a.piece_id = p.id AND a.completed_at IS NULL
      WHERE ${orderScope(f)}`;
    const [pending] = await this.db.tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM orders o
      WHERE ${orderScope(f)} AND o.status IN ('in_progress', 'ready', 'partly_delivered')`;

    const counts = {
      totalOrders: sum(statusReport.rows, 'orders'),
      pendingOrders: pending!.n,
      underStitching: pieces!.underStitching!,
      awaitingTrial: pieces!.awaitingTrial!,
      completed: pieces!.completed!,
      readyForDelivery: pieces!.readyForDelivery!,
      delivered: delivery.rows.filter(
        (r) =>
          typeof r.deliveredOn === 'string' && r.deliveredOn >= f.from && r.deliveredOn <= f.to,
      ).length,
      latePieces: pieces!.latePieces!,
      trialsToday: pieces!.trialsToday!,
    };
    if (!principal.permissions.has('payments.view')) {
      return { from: f.from, to: f.to, counts, amounts: null, collections: null };
    }
    const today = f.today.toISOString().slice(0, 10);
    const monthStart = today.slice(0, 8) + '01';
    const [net] = await this.db.tx.$queryRaw<{ day: string; month: string }[]>`
      SELECT coalesce(sum(${netAmount}) FILTER (WHERE ${localDate(Prisma.sql`p.at`, f.tz)} = ${f.today}),0)::text AS "day",
             coalesce(sum(${netAmount}),0)::text AS "month"
      FROM payments p
      LEFT JOIN payments r ON r.id = p.reverses_id
      JOIN orders o ON o.id = p.order_id
      WHERE ${paymentScope(f)}
        AND ${localDate(Prisma.sql`p.at`, f.tz)} BETWEEN ${monthStart}::date AND ${f.today}`;
    const payments = await this.build('payments', f);
    const outstanding = await this.build('outstanding', f);
    return {
      from: f.from,
      to: f.to,
      counts,
      collections: { today, dayNet: toMoneyText(net!.day), monthNet: toMoneyText(net!.month) },
      amounts: {
        totalOrderValue: moneySum(statusReport.rows, 'value'),
        advancePayments: moneySum(
          payments.rows.filter((r) => r.advance === true),
          'amount',
        ),
        totalPaymentsReceived: moneySum(payments.rows, 'amount'),
        outstanding: moneySum(outstanding.rows, 'balance'),
      },
    };
  }

  // ---------------------------------------------------------------- reports

  private async build(
    name: ReportName,
    f: Filters,
  ): Promise<{ columns: ReportColumn[]; rows: Record<string, Cell>[] }> {
    const tx = this.db.tx;
    switch (name) {
      case 'activity': {
        // REP-1: orders, deliveries and payments by day.
        const rows = await tx.$queryRaw<Record<string, Cell>[]>`
          WITH days AS (
            SELECT d::date AS day FROM generate_series(${f.fromDate}::date, ${f.toDate}::date, '1 day') d
          ),
          booked AS (
            SELECT ${localDate(Prisma.sql`o.booked_at`, f.tz)} AS day, count(*)::int AS n
            FROM orders o WHERE ${orderScope(f)} GROUP BY 1
          ),
          handed AS (
            SELECT ${localDate(Prisma.sql`p.delivered_at`, f.tz)} AS day, count(*)::int AS n
            FROM pieces p JOIN orders o ON o.id = p.order_id
            WHERE ${orderScope(f)} AND p.delivered_at IS NOT NULL GROUP BY 1
          ),
          paid AS (
            SELECT ${localDate(Prisma.sql`p.at`, f.tz)} AS day, sum(${netAmount}) AS amount
            FROM payments p
            LEFT JOIN payments r ON r.id = p.reverses_id
            JOIN orders o ON o.id = p.order_id
            WHERE ${paymentScope(f)} GROUP BY 1
          )
          SELECT to_char(days.day, 'YYYY-MM-DD') AS "date",
                 coalesce(booked.n, 0) AS "orders",
                 coalesce(handed.n, 0) AS "piecesDelivered",
                 coalesce(paid.amount, 0)::text AS "payments"
          FROM days
          LEFT JOIN booked ON booked.day = days.day
          LEFT JOIN handed ON handed.day = days.day
          LEFT JOIN paid ON paid.day = days.day
          ORDER BY days.day`;
        return {
          columns: cols(
            ['date', 'date'],
            ['orders', 'number'],
            ['piecesDelivered', 'number'],
            ['payments', 'money'],
          ),
          rows: rows.map(fixMoney(['payments'])),
        };
      }
      case 'order-status': {
        // REP-2: count and value at each order status, for orders booked in the period.
        const rows = await tx.$queryRaw<Record<string, Cell>[]>`
          SELECT o.status::text AS "status", count(*)::int AS "orders", sum(o.total)::text AS "value"
          FROM orders o
          WHERE ${orderScope(f)} AND ${localDate(Prisma.sql`o.booked_at`, f.tz)} BETWEEN ${f.fromDate} AND ${f.toDate}
          GROUP BY o.status
          ORDER BY array_position(ARRAY['in_progress','ready','partly_delivered','delivered_part_paid','delivered_unpaid','delivered_refund_due','closed','cancelled']::text[], o.status::text)`;
        return {
          columns: cols(['status', 'text'], ['orders', 'number'], ['value', 'money']),
          rows: rows.map(fixMoney(['value'])),
        };
      }
      case 'payments': {
        // REP-3: every payment, refund and reversal in the period. A payment
        // taken before the order's first hand-over counts as an advance.
        const rows = await tx.$queryRaw<Record<string, Cell>[]>`
          SELECT to_char(${localDate(Prisma.sql`p.at`, f.tz)}, 'YYYY-MM-DD') AS "date",
                 o.receipt_no AS "receiptNo",
                 c.name AS "customer",
                 p.type::text AS "type",
                 coalesce(p.method, r.method)::text AS "method",
                 u.display_name AS "user",
                 CASE
                   WHEN p.type = 'payment' THEN fd.first IS NULL OR p.at < fd.first
                   WHEN p.type = 'reversal' AND r.type = 'payment' THEN fd.first IS NULL OR r.at < fd.first
                   ELSE false
                 END AS "advance",
                 (${netAmount})::text AS "amount"
          FROM payments p
          LEFT JOIN payments r ON r.id = p.reverses_id
          JOIN orders o ON o.id = p.order_id
          JOIN customers c ON c.id = o.customer_id
          LEFT JOIN users u ON u.id = p.user_id
          LEFT JOIN LATERAL (
            SELECT min(x.delivered_at) AS first FROM pieces x WHERE x.order_id = o.id
          ) fd ON true
          WHERE ${paymentScope(f)}
            AND ${localDate(Prisma.sql`p.at`, f.tz)} BETWEEN ${f.fromDate} AND ${f.toDate}
          ORDER BY p.at`;
        return {
          columns: cols(
            ['date', 'date'],
            ['receiptNo', 'text'],
            ['customer', 'text'],
            ['type', 'text'],
            ['method', 'text'],
            ['user', 'text'],
            ['advance', 'yesno'],
            ['amount', 'money'],
          ),
          rows: rows.map(fixMoney(['amount'])),
        };
      }
      case 'outstanding': {
        // REP-4: balance owed now, by order, with its age. Dates do not apply.
        const rows = await tx.$queryRaw<Record<string, Cell>[]>`
          SELECT o.receipt_no AS "receiptNo", c.name AS "customer", c.phone AS "phone",
                 to_char(${localDate(Prisma.sql`o.booked_at`, f.tz)}, 'YYYY-MM-DD') AS "bookedOn",
                 o.total::text AS "total", o.paid::text AS "paid", (o.total - o.paid)::text AS "balance",
                 (${f.today}::date - ${localDate(Prisma.sql`o.booked_at`, f.tz)})::int AS "ageDays"
          FROM orders o JOIN customers c ON c.id = o.customer_id
          WHERE ${orderScope(f)} AND o.total > o.paid
          ORDER BY o.booked_at`;
        return {
          columns: cols(
            ['receiptNo', 'text'],
            ['customer', 'text'],
            ['phone', 'text'],
            ['bookedOn', 'date'],
            ['total', 'money'],
            ['paid', 'money'],
            ['balance', 'money'],
            ['ageDays', 'number'],
          ),
          rows: rows.map(fixMoney(['total', 'paid', 'balance'])),
        };
      }
      case 'delivery': {
        // REP-5: orders due in the period, or fully handed over in it.
        const rows = await tx.$queryRaw<Record<string, Cell>[]>`
          WITH x AS (
            SELECT o.*, c.name AS customer_name,
              CASE WHEN EXISTS (SELECT 1 FROM pieces p WHERE p.order_id = o.id AND p.status = 'delivered')
                    AND NOT EXISTS (SELECT 1 FROM pieces p WHERE p.order_id = o.id AND p.status NOT IN ('delivered', 'cancelled'))
                   THEN (SELECT ${localDate(Prisma.sql`max(p.delivered_at)`, f.tz)} FROM pieces p WHERE p.order_id = o.id)
              END AS delivered_on
            FROM orders o JOIN customers c ON c.id = o.customer_id
            WHERE ${orderScope(f)}
          )
          SELECT receipt_no AS "receiptNo", customer_name AS "customer",
                 to_char(delivery_date, 'YYYY-MM-DD') AS "deliveryDate",
                 to_char(delivered_on, 'YYYY-MM-DD') AS "deliveredOn",
                 status::text AS "status", total::text AS "total", (total - paid)::text AS "balance",
                 greatest(0, coalesce(delivered_on, ${f.today}::date) - delivery_date)::int AS "daysLate"
          FROM x
          WHERE status <> 'cancelled'
            AND (delivery_date BETWEEN ${f.fromDate} AND ${f.toDate}
              OR delivered_on BETWEEN ${f.fromDate} AND ${f.toDate})
          ORDER BY delivery_date, receipt_no`;
        return {
          columns: cols(
            ['receiptNo', 'text'],
            ['customer', 'text'],
            ['deliveryDate', 'date'],
            ['deliveredOn', 'date'],
            ['status', 'text'],
            ['total', 'money'],
            ['balance', 'money'],
            ['daysLate', 'number'],
          ),
          rows: rows.map(fixMoney(['total', 'balance'])),
        };
      }
      case 'cancelled': {
        // REP-6: cancelled pieces and deleted orders in the period.
        const rows = await tx.$queryRaw<Record<string, Cell>[]>`
          SELECT * FROM (
            SELECT to_char(${localDate(Prisma.sql`p.cancelled_at`, f.tz)}, 'YYYY-MM-DD') AS "date",
                   'cancelled' AS "kind", o.receipt_no AS "receiptNo",
                   v.name_en || ' ' || p.piece_no AS "garment", p.cancel_reason AS "reason",
                   u.display_name AS "user", p.fabric_returned AS "fabricReturned",
                   coalesce(p.cancel_charge, 0)::text AS "keptCharge",
                   (SELECT coalesce(sum(${netRefund}), 0) FROM payments rp
                      LEFT JOIN payments rr ON rr.id = rp.reverses_id
                     WHERE rp.order_id = o.id)::text AS "orderRefunds",
                   p.cancelled_at AS sort_at
            FROM pieces p
            JOIN orders o ON o.id = p.order_id
            JOIN order_lines l ON l.id = p.line_id
            JOIN form_versions v ON v.id = l.form_version_id
            LEFT JOIN LATERAL (
              SELECT a.user_id FROM audit_log a
              WHERE a.action = 'piece.cancelled' AND a.record_id = p.id::text ORDER BY a.at DESC LIMIT 1
            ) who ON true
            LEFT JOIN users u ON u.id = who.user_id
            WHERE ${orderScope(f)} AND p.status = 'cancelled'
              AND ${localDate(Prisma.sql`p.cancelled_at`, f.tz)} BETWEEN ${f.fromDate} AND ${f.toDate}
            UNION ALL
            SELECT to_char(${localDate(Prisma.sql`o.deleted_at`, f.tz)}, 'YYYY-MM-DD'), 'deleted',
                   o.receipt_no, NULL, o.deleted_reason, u.display_name, NULL, '0', '0', o.deleted_at
            FROM orders o
            LEFT JOIN LATERAL (
              SELECT a.user_id FROM audit_log a
              WHERE a.action = 'order.deleted' AND a.record_id = o.id::text ORDER BY a.at DESC LIMIT 1
            ) who ON true
            LEFT JOIN users u ON u.id = who.user_id
            WHERE ${orderScope(f, true)} AND o.deleted_at IS NOT NULL
              AND ${localDate(Prisma.sql`o.deleted_at`, f.tz)} BETWEEN ${f.fromDate} AND ${f.toDate}
          ) t ORDER BY sort_at`;
        return {
          columns: cols(
            ['date', 'date'],
            ['kind', 'text'],
            ['receiptNo', 'text'],
            ['garment', 'text'],
            ['reason', 'text'],
            ['user', 'text'],
            ['fabricReturned', 'yesno'],
            ['keptCharge', 'money'],
            ['orderRefunds', 'money'],
          ),
          rows: rows.map((r) => {
            delete r.sort_at;
            return fixMoney(['keptCharge', 'orderRefunds'])(r);
          }),
        };
      }
      case 'stitching': {
        // REP-7: pieces put into stitching and alterations, by stitcher and garment.
        const rows = await tx.$queryRaw<Record<string, Cell>[]>`
          WITH stitched AS (
            SELECT e.stitched_by AS stitcher, v.name_en AS garment, count(DISTINCT e.piece_id)::int AS n
            FROM piece_events e
            JOIN pieces p ON p.id = e.piece_id
            JOIN orders o ON o.id = p.order_id
            JOIN order_lines l ON l.id = p.line_id
            JOIN form_versions v ON v.id = l.form_version_id
            WHERE ${orderScope(f)} AND e.stitched_by IS NOT NULL
              AND ${localDate(Prisma.sql`e.at`, f.tz)} BETWEEN ${f.fromDate} AND ${f.toDate}
            GROUP BY 1, 2
          ),
          altered AS (
            SELECT coalesce(p.stitched_by, '') AS stitcher, v.name_en AS garment, count(*)::int AS n
            FROM alterations a
            JOIN pieces p ON p.id = a.piece_id
            JOIN orders o ON o.id = p.order_id
            JOIN order_lines l ON l.id = p.line_id
            JOIN form_versions v ON v.id = l.form_version_id
            WHERE ${orderScope(f)}
              AND ${localDate(Prisma.sql`a.created_at`, f.tz)} BETWEEN ${f.fromDate} AND ${f.toDate}
            GROUP BY 1, 2
          )
          SELECT coalesce(s.stitcher, a.stitcher) AS "stitcher", coalesce(s.garment, a.garment) AS "garment",
                 coalesce(s.n, 0) AS "pieces", coalesce(a.n, 0) AS "alterations"
          FROM stitched s FULL JOIN altered a ON a.stitcher = s.stitcher AND a.garment = s.garment
          ORDER BY 1, 2`;
        return {
          columns: cols(
            ['stitcher', 'text'],
            ['garment', 'text'],
            ['pieces', 'number'],
            ['alterations', 'number'],
          ),
          rows,
        };
      }
    }
  }

  // ---------------------------------------------------------------- filters

  private async filters(principal: ShopPrincipal, input: ReportFilters): Promise<Filters> {
    const shop = await this.db.tx.shop.findUniqueOrThrow({ where: { id: this.db.shopId } });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: shop.timezone }).format(new Date());
    const from = input.from ?? `${today.slice(0, 8)}01`;
    const to = input.to ?? today;
    if (to < from) throw AppError.validation([{ field: 'to', message: 'BEFORE_FROM' }]);
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (days > MAX_DAYS) throw AppError.validation([{ field: 'to', message: 'RANGE_TOO_LONG' }]);
    if (input.branchId && !principal.allBranches && !principal.branchIds.includes(input.branchId)) {
      // Same answer as a branch that does not exist (TSD "Separation between shops").
      throw new AppError('NOT_FOUND');
    }
    const branchIds = input.branchId
      ? [input.branchId]
      : principal.allBranches
        ? null
        : [...principal.branchIds];
    return {
      tz: shop.timezone,
      from,
      to,
      fromDate: new Date(`${from}T00:00:00.000Z`),
      toDate: new Date(`${to}T00:00:00.000Z`),
      today: new Date(`${today}T00:00:00.000Z`),
      branchIds,
      formId: input.formId ?? null,
    };
  }
}

interface Filters {
  tz: string;
  from: string;
  to: string;
  fromDate: Date;
  toDate: Date;
  today: Date;
  /** Null means every branch. */
  branchIds: string[] | null;
  formId: string | null;
}

/** A timestamp as a date in the shop's time zone. */
function localDate(column: Prisma.Sql, tz: string): Prisma.Sql {
  return Prisma.sql`(${column} AT TIME ZONE ${tz})::date`;
}

/** Submitted orders in the chosen branches, with a line of the chosen garment. */
function orderScope(f: Filters, includeDeleted = false): Prisma.Sql {
  const parts = [Prisma.sql`o.status <> 'draft'`];
  if (!includeDeleted) parts.push(Prisma.sql`o.deleted_at IS NULL`);
  if (f.branchIds) parts.push(Prisma.sql`o.branch_id = ANY(${f.branchIds}::uuid[])`);
  if (f.formId) {
    parts.push(Prisma.sql`EXISTS (
      SELECT 1 FROM order_lines fl JOIN form_versions fv ON fv.id = fl.form_version_id
      WHERE fl.order_id = o.id AND fv.form_id = ${f.formId}::uuid)`);
  }
  return Prisma.join(parts, ' AND ');
}

/** Payments are counted in the branch that took them (step 3). */
function paymentScope(f: Filters): Prisma.Sql {
  const parts = [Prisma.sql`o.status <> 'draft'`];
  if (f.branchIds) parts.push(Prisma.sql`p.branch_id = ANY(${f.branchIds}::uuid[])`);
  if (f.formId) {
    parts.push(Prisma.sql`EXISTS (
      SELECT 1 FROM order_lines fl JOIN form_versions fv ON fv.id = fl.form_version_id
      WHERE fl.order_id = o.id AND fv.form_id = ${f.formId}::uuid)`);
  }
  return Prisma.join(parts, ' AND ');
}

/** Money in (+) or out (-) of an entry `p`; `r` is the entry a reversal undoes. */
const netAmount = Prisma.sql`CASE p.type
  WHEN 'payment' THEN p.amount
  WHEN 'refund' THEN -p.amount
  ELSE CASE r.type WHEN 'refund' THEN p.amount ELSE -p.amount END END`;

/** Money refunded by entry `rp`; `rr` is the entry a reversal undoes. */
const netRefund = Prisma.sql`CASE
  WHEN rp.type = 'refund' THEN rp.amount
  WHEN rp.type = 'reversal' AND rr.type = 'refund' THEN -rp.amount
  ELSE 0 END`;

function cols(...list: [string, CellType][]): ReportColumn[] {
  return list.map(([key, type]) => ({ key, type }));
}

/** Postgres gives numeric sums as text with any number of decimals; keep two. */
function fixMoney(keys: string[]) {
  return (row: Record<string, Cell>): Record<string, Cell> => {
    for (const key of keys) {
      const value = row[key];
      if (typeof value === 'string') row[key] = toMoneyText(value);
    }
    return row;
  };
}

function toMoneyText(value: string): string {
  return formatPaisa(toPaisa(value));
}

function toPaisa(value: string): bigint {
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = value.replace('-', '').split('.');
  const paisa = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  return negative ? -paisa : paisa;
}

function formatPaisa(paisa: bigint): string {
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;
  return `${negative ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function sum(rows: Record<string, Cell>[], key: string): number {
  return rows.reduce((n, r) => n + (typeof r[key] === 'number' ? (r[key] as number) : 0), 0);
}

function moneySum(rows: Record<string, Cell>[], key: string): string {
  return formatPaisa(
    rows.reduce((n, r) => n + (typeof r[key] === 'string' ? toPaisa(r[key] as string) : 0n), 0n),
  );
}

function totalsOf(columns: ReportColumn[], rows: Record<string, Cell>[]): Record<string, Cell> {
  const totals: Record<string, Cell> = {};
  for (const c of columns) {
    // Ages and days late are not added up.
    if (c.type === 'number' && !['ageDays', 'daysLate'].includes(c.key))
      totals[c.key] = sum(rows, c.key);
    if (c.type === 'money' && c.key !== 'orderRefunds') totals[c.key] = moneySum(rows, c.key);
  }
  return totals;
}
