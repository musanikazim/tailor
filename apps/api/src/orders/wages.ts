import { Body, Controller, Get, Injectable, Post, Query } from '@nestjs/common';
import type { components } from '@tailor/contract';
import { parseMoney, formatMoney } from '@tailor/rules';
import {
  CurrentUser,
  Idempotent,
  RequirePermissions,
  StaffOnly,
  RequestId,
} from '../common/decorators.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import { shopToday } from './work-view.js';

type Change = components['schemas']['WageChange'];
type Report = components['schemas']['WageReport'];
type Rates = components['schemas']['WageRate'][];
function positive(input?: string) {
  const amount = parseMoney(input ?? '');
  if (!amount || amount < 0n) throw AppError.validation([{ field: 'amount', message: 'INVALID' }]);
  return amount;
}
const day = (date: Date) => date.toISOString().slice(0, 10);

@Injectable()
export class WagesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}
  private shop() {
    return this.db.tx.shop.findUniqueOrThrow({
      where: { id: this.db.shopId },
      select: { timezone: true, currency: true },
    });
  }
  private plan(employeeId: string, date: Date) {
    return this.db.tx.wagePlan.findFirst({
      where: { employeeId, effective: { lte: date } },
      orderBy: [{ effective: 'desc' }, { id: 'desc' }],
    });
  }
  // Pay once, in the same transaction as the first ready event. Never match workers by name.
  async ready(
    pieceId: string,
    employeeId: string,
    actorId: string,
    formId: string,
    note: string,
    today: string,
  ) {
    const date = new Date(today);
    const plan = await this.plan(employeeId, date);
    if (!plan || plan.daily !== null) return;
    const rate = (plan.rates as Rates).find((r) => r.formId === formId);
    if (!rate) return;
    await this.db.tx.wageEntry.createMany({
      data: [
        {
          shopId: this.db.shopId,
          pieceId,
          employeeId,
          actorId,
          date,
          kind: 'piece',
          amount: positive(rate.amount),
          note,
        },
      ],
      skipDuplicates: true,
    });
  }
  async read(
    principal: ShopPrincipal,
    query: { employeeId?: string; month?: string },
  ): Promise<Report> {
    const manage = principal.permissions.has('wages.manage');
    const employeeId = manage ? query.employeeId : principal.userId;
    if (!manage && query.employeeId && query.employeeId !== employeeId)
      throw new AppError('PERMISSION_DENIED');
    const shop = await this.shop();
    const today = shopToday(shop.timezone);
    const month = query.month ?? today.slice(0, 7);
    const from = new Date(month + '-01');
    const end = new Date(from);
    end.setUTCMonth(end.getUTCMonth() + 1);
    const users = await this.db.tx.user.findMany({
      where: manage ? {} : { id: principal.userId },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      select: { id: true, displayName: true, username: true },
    });
    if (employeeId && !users.some((u) => u.id === employeeId)) throw new AppError('NOT_FOUND');
    const scope = manage ? {} : { employeeId: principal.userId };
    const earlier = await this.db.tx.wageEntry.groupBy({
      by: ['employeeId'],
      where: { ...scope, date: { lt: from } },
      _sum: { amount: true },
    });
    const during = await this.db.tx.wageEntry.groupBy({
      by: ['employeeId', 'kind'],
      where: { ...scope, date: { gte: from, lt: end } },
      _sum: { amount: true },
    });
    const employees = users.map((u) => {
      const opening = earlier.find((r) => r.employeeId === u.id)?._sum.amount ?? 0n;
      let paid = 0n,
        earned = 0n;
      for (const r of during.filter((r) => r.employeeId === u.id)) {
        if (r.kind === 'payment') paid -= r._sum.amount ?? 0n;
        else earned += r._sum.amount ?? 0n;
      }
      return {
        id: u.id,
        name: u.displayName + ' · ' + u.username,
        opening: formatMoney(opening),
        paid: formatMoney(paid),
        earned: formatMoney(earned),
        closing: formatMoney(opening + earned - paid),
      };
    });
    const forms = manage
      ? await this.db.tx.form.findMany({
          orderBy: { nameEn: 'asc' },
          select: { id: true, nameEn: true, nameUr: true },
        })
      : [];
    const report: Report = { month, today, currency: shop.currency, employees, forms, entries: [] };
    if (!employeeId) return report;
    report.employeeId = employeeId;
    const plan = await this.plan(employeeId, new Date(today));
    if (plan) {
      const rates = plan.rates as Rates;
      report.plan = {
        date: day(plan.effective),
        rates,
        kind: plan.daily === null ? 'piece' : 'daily',
        ...(plan.daily === null ? {} : { amount: formatMoney(plan.daily) }),
      };
      if (!manage && rates.length)
        report.forms = await this.db.tx.form.findMany({
          where: { id: { in: rates.map((r) => r.formId) } },
          select: { id: true, nameEn: true, nameUr: true },
        });
    }
    let balance = earlier.find((r) => r.employeeId === employeeId)?._sum.amount ?? 0n;
    const entries = await this.db.tx.wageEntry.findMany({
      where: { employeeId, date: { gte: from, lt: end } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    report.entries = entries.map((r) => {
      balance += r.amount;
      return {
        id: r.id,
        date: day(r.date),
        kind: r.kind as Report['entries'][number]['kind'],
        note: r.note,
        amount: formatMoney(r.amount),
        balance: formatMoney(balance),
      };
    });
    return report;
  }

  async record(principal: ShopPrincipal, input: Change, requestId: string) {
    const { employeeId, kind } = input;
    const shopId = this.db.shopId;
    const actorId = principal.userId;
    const today = shopToday((await this.shop()).timezone);
    if (input.date > today) throw AppError.validation([{ field: 'date', message: 'INVALID' }]);
    const date = new Date(input.date);
    const users = await this.db.tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM users WHERE shop_id=${shopId}::uuid AND id=${employeeId}::uuid FOR UPDATE`;
    if (!users.length) throw new AppError('NOT_FOUND');
    let id: string;
    if (kind === 'daily' || kind === 'piece') {
      const rates = kind === 'piece' ? (input.rates ?? []) : [];
      if (kind === 'piece') {
        const count = await this.db.tx.form.count({
          where: { id: { in: rates.map((r) => r.formId) } },
        });
        if (!count || count !== rates.length)
          throw AppError.validation([{ field: 'rates', message: 'INVALID' }]);
      }
      const plan = await this.db.tx.wagePlan.create({
        data: {
          shopId,
          employeeId,
          actorId,
          effective: date,
          daily: kind === 'daily' ? positive(input.amount) : null,
          rates: rates.map((r) => ({ formId: r.formId, amount: formatMoney(positive(r.amount)) })),
        },
      });
      id = plan.id;
    } else {
      const note = input.note?.trim() ?? '';
      if ((kind === 'credit' || kind === 'deduction') && !note)
        throw AppError.validation([{ field: 'note', message: 'REQUIRED' }]);
      let amount: bigint;
      if (kind === 'day') {
        const plan = await this.plan(employeeId, date);
        if (!plan?.daily) throw new AppError('STATUS_NOT_ALLOWED');
        if (await this.db.tx.wageEntry.findFirst({ where: { employeeId, kind, date } }))
          throw new AppError('ALREADY_EXISTS');
        amount = plan.daily;
      } else {
        amount = positive(input.amount);
        if (kind === 'payment' || kind === 'deduction') {
          const balance = await this.db.tx.wageEntry.aggregate({
            where: { employeeId },
            _sum: { amount: true },
          });
          if (amount > (balance._sum.amount ?? 0n)) throw new AppError('AMOUNT_TOO_HIGH');
          amount = -amount;
        }
      }
      const entry = await this.db.tx.wageEntry.create({
        data: { shopId, employeeId, actorId, date, amount, kind, note },
      });
      id = entry.id;
    }
    await this.audit.record({
      action: 'wage.' + kind,
      userId: actorId,
      record: 'wage',
      recordId: id,
      requestId,
    });
    return { id };
  }
}

@Controller('wages')
@StaffOnly()
export class WagesController {
  constructor(private readonly wages: WagesService) {}
  @Get()
  @RequirePermissions('wages.manage', 'wages.view_own')
  read(
    @CurrentUser() principal: ShopPrincipal,
    @Query() query: { employeeId?: string; month?: string },
  ) {
    return this.wages.read(principal, query);
  }
  @Post()
  @Idempotent()
  @RequirePermissions('wages.manage')
  save(
    @CurrentUser() principal: ShopPrincipal,
    @Body() body: Change,
    @RequestId() requestId: string,
  ) {
    return this.wages.record(principal, body, requestId);
  }
}
