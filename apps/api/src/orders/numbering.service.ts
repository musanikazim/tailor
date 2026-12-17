import { Injectable } from '@nestjs/common';
import type { NumberSeries, NumberSeriesSave } from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import {
  checkNumberFormat,
  formatReceiptNo,
  hasYearToken,
  keyPart,
  receiptKey,
  resolveSuffix,
  restartedSuffix,
  seriesClash,
  yearIn,
  type IssuedRange,
  type NumberFormat,
} from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService, type Tx } from '../database/database.service.js';
import { visibleTo } from '../settings/branches.service.js';

type SeriesRow = Prisma.NumberSeriesGetPayload<object>;

export interface IssuedNumber {
  seriesId: string;
  receiptNo: string;
  receiptKey: string;
}

/**
 * Receipt number series (NUM-1 to NUM-7, TSD "Receipt numbers", decision I3).
 *
 * The format is saved on the branch settings screen. The number itself is
 * issued by `issue`, inside the submit transaction, while the branch's active
 * series row is locked. Simultaneous submits therefore wait their turn, and a
 * failed submit rolls back without using a number.
 */
@Injectable()
export class NumberingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async get(principal: ShopPrincipal, branchId: string): Promise<NumberSeries | null> {
    await this.assertBranchVisible(principal, branchId);
    const row = await this.db.tx.numberSeries.findFirst({ where: { branchId, active: true } });
    return row ? this.preview(row) : null;
  }

  async save(
    branchId: string,
    input: NumberSeriesSave,
    actor: { principal: ShopPrincipal; requestId?: string },
  ): Promise<NumberSeries> {
    await this.assertBranchVisible(actor.principal, branchId);
    const format: NumberFormat = {
      prefix: input.prefix.trim(),
      separator: input.separator,
      length: input.length,
      start: input.start,
      suffix: input.suffix.trim(),
      yearlyRestart: input.yearlyRestart,
    };
    const problems = checkNumberFormat(format);
    if (problems.length > 0) {
      throw AppError.validation(problems.map((p) => ({ field: p.field, message: p.code })));
    }

    const current = await lockActiveSeries(this.db.tx, branchId);
    if ((current?.version ?? null) !== (input.version ?? null)) {
      throw new AppError('VERSION_CONFLICT');
    }
    if (current && sameFormat(current, { ...format, yearlyRestart: current.yearlyRestart })) {
      if (current.yearlyRestart === format.yearlyRestart) return this.preview(current);
      // The restart policy changes future rollovers only, never issued receipts.
      const updated = await this.db.tx.numberSeries.update({
        where: { id: current.id },
        data: { yearlyRestart: format.yearlyRestart, version: { increment: 1 } },
      });
      await this.recordChange(actor, branchId, current, updated);
      return this.preview(updated);
    }

    const year = yearIn(await this.shopTimezone());
    const suffixValue = hasYearToken(format.suffix)
      ? resolveSuffix(format.suffix, year)
      : format.suffix;
    const prefixKey = keyPart(format.prefix);
    const suffixKey = keyPart(suffixValue);

    // NUM-5: branches of one shop must have different prefixes. An empty
    // prefix counts as a value, so two branches cannot both leave it empty.
    const prefixTaken = await this.db.tx.numberSeries.findFirst({
      where: { active: true, prefixKey, branchId: { not: branchId } },
      select: { id: true },
    });
    if (prefixTaken)
      throw new AppError('PREFIX_IN_USE', undefined, [{ field: 'prefix', message: 'TAKEN' }]);

    // Decision I3: refuse a format that could issue a number already used.
    // A series that issued nothing yet is changed in place, so it is left out.
    const issuedNothing = current && current.nextNumber === current.startNumber;
    const used = await this.issuedRanges(prefixKey, suffixKey, issuedNothing ? current.id : null);
    if (seriesClash({ prefixKey, suffixKey, start: format.start }, used)) {
      throw new AppError('NUMBER_CLASH', undefined, [{ field: 'start', message: 'CLASH' }]);
    }

    const data = {
      prefix: format.prefix,
      separator: format.separator,
      length: format.length,
      startNumber: format.start,
      nextNumber: format.start,
      suffix: format.suffix,
      suffixValue,
      yearlyRestart: format.yearlyRestart,
      year,
      prefixKey,
      suffixKey,
    };
    let saved: SeriesRow;
    if (current && issuedNothing) {
      saved = await this.db.tx.numberSeries.update({
        where: { id: current.id },
        data: { ...data, version: { increment: 1 } },
      });
    } else {
      // Once a series has issued a number its format never changes: it is
      // closed and a new series takes over (TSD "Receipt numbers").
      if (current) {
        await this.db.tx.numberSeries.update({
          where: { id: current.id },
          data: { active: false, closedAt: new Date(), version: { increment: 1 } },
        });
      }
      saved = await this.db.tx.numberSeries.create({
        data: { ...data, shopId: this.db.shopId, branchId, version: (current?.version ?? 0) + 1 },
      });
    }

    await this.recordChange(actor, branchId, current, saved);
    return toSeries(saved);
  }

  private async recordChange(
    actor: { principal: ShopPrincipal; requestId?: string },
    branchId: string,
    current: SeriesRow | null,
    saved: SeriesRow,
  ) {
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'numbering.saved',
      record: 'branch',
      recordId: branchId,
      oldValue: current ? formatOf(current) : null,
      newValue: formatOf(saved),
      requestId: actor.requestId,
    });
  }

  /**
   * Issues the next number of the branch's active series. Must run inside the
   * submit transaction: the row lock is held until it commits or rolls back.
   */
  async issue(tx: Tx, branchId: string): Promise<IssuedNumber> {
    let series = await lockActiveSeries(tx, branchId);
    if (!series) throw new AppError('NO_NUMBER_FORMAT');

    // Rotate the suffix and reserve the next number under the same lock.
    const rollover = await this.rollover(series);
    if (rollover) {
      await tx.numberSeries.update({
        where: { id: series.id },
        data: { active: false, closedAt: new Date(), version: { increment: 1 } },
      });
      series = await tx.numberSeries.create({
        data: {
          shopId: series.shopId,
          branchId,
          prefix: series.prefix,
          separator: series.separator,
          length: series.length,
          suffix: series.suffix,
          yearlyRestart: series.yearlyRestart,
          prefixKey: series.prefixKey,
          version: series.version + 1,
          ...rollover,
        },
      });
    }

    const number = series.nextNumber;
    await tx.numberSeries.update({
      where: { id: series.id },
      data: { nextNumber: number + 1 },
    });
    return {
      seriesId: series.id,
      receiptNo: formatReceiptNo(formatOf(series), number, series.suffixValue),
      receiptKey: receiptKey(series.prefix, number, series.suffixValue),
    };
  }

  private async preview(row: SeriesRow): Promise<NumberSeries> {
    const next = await this.rollover(row);
    if (!next) return toSeries(row);
    return {
      ...toSeries(row),
      currentSuffix: next.suffixValue,
      nextNumber: next.nextNumber,
      nextReceiptNo: formatReceiptNo(formatOf(row), next.nextNumber, next.suffixValue),
    };
  }

  private async rollover(old: SeriesRow) {
    if (!old.yearlyRestart && !hasYearToken(old.suffix)) return null;
    const year = yearIn(await this.shopTimezone());
    if (year <= old.year) return null;
    const suffixValue = restartedSuffix(formatOf(old), old.suffixValue, year);
    const suffixKey = keyPart(suffixValue);
    // A manually configured suffix or a repeated two-digit year may have been used.
    const used = await this.issuedRanges(old.prefixKey, suffixKey, null);
    const highest = Math.max(
      0,
      ...used.filter((r) => r.lastIssued >= r.firstIssued).map((r) => r.lastIssued),
    );
    const nextNumber = Math.max(old.yearlyRestart ? old.startNumber : old.nextNumber, highest + 1);
    return { year, suffixValue, suffixKey, startNumber: old.startNumber, nextNumber };
  }

  /** Numbers already issued under this prefix and suffix, by every series of the shop. */
  private async issuedRanges(
    prefixKey: string,
    suffixKey: string,
    leaveOut: string | null,
  ): Promise<IssuedRange[]> {
    const rows = await this.db.tx.numberSeries.findMany({
      where: { prefixKey, suffixKey, ...(leaveOut ? { id: { not: leaveOut } } : {}) },
      select: { prefixKey: true, suffixKey: true, startNumber: true, nextNumber: true },
    });
    return rows.map((r) => ({
      prefixKey: r.prefixKey,
      suffixKey: r.suffixKey,
      firstIssued: r.startNumber,
      lastIssued: r.nextNumber - 1,
    }));
  }

  private async shopTimezone(): Promise<string> {
    const shop = await this.db.tx.shop.findUniqueOrThrow({
      where: { id: this.db.shopId },
      select: { timezone: true },
    });
    return shop.timezone;
  }

  private async assertBranchVisible(principal: ShopPrincipal, branchId: string): Promise<void> {
    const branch = await this.db.tx.branch.findFirst({
      where: { AND: [{ id: branchId }, visibleTo(principal)] },
      select: { id: true },
    });
    if (!branch) throw new AppError('NOT_FOUND');
  }
}

/**
 * Locks the branch's active series. When a yearly restart in another request
 * has just replaced the row, the locked row is no longer active once the wait
 * ends, so the query is run again to find the new one.
 */
async function lockActiveSeries(tx: Tx, branchId: string): Promise<SeriesRow | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM number_series
      WHERE branch_id = ${branchId}::uuid AND active
      FOR UPDATE`;
    if (locked.length > 0) {
      return tx.numberSeries.findUniqueOrThrow({ where: { id: locked[0]!.id } });
    }
    const exists = await tx.numberSeries.count({ where: { branchId } });
    if (exists === 0) return null;
  }
  return null;
}

function formatOf(row: SeriesRow): NumberFormat {
  return {
    prefix: row.prefix,
    separator: row.separator,
    length: row.length,
    start: row.startNumber,
    suffix: row.suffix,
    yearlyRestart: row.yearlyRestart,
  };
}

function sameFormat(row: SeriesRow, format: NumberFormat): boolean {
  const current = formatOf(row);
  return (Object.keys(format) as (keyof NumberFormat)[]).every((k) => current[k] === format[k]);
}

function toSeries(row: SeriesRow): NumberSeries {
  const format = formatOf(row);
  return {
    id: row.id,
    branchId: row.branchId,
    ...format,
    currentSuffix: row.suffixValue,
    nextNumber: row.nextNumber,
    nextReceiptNo: formatReceiptNo(format, row.nextNumber, row.suffixValue),
    issuedAny: row.nextNumber > row.startNumber,
    version: row.version,
  };
}
