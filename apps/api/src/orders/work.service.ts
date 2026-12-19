import { WagesService } from './wages.js';
import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  AlterationCreate,
  DeliveryCreate,
  FormValues,
  Handover,
  NamedRef,
  OrderCancel,
  PieceAssign,
  PieceCancel,
  PieceEvent as PieceEventView,
  PieceMove,
  PieceStatus,
  StageList,
  StageSave,
  WorkItem,
} from '@tailor/contract';
import { Prisma, type WorkflowStage } from '@tailor/database';
import {
  UNDO_PERMISSION,
  checkCancel,
  checkFormValues,
  checkHandOver,
  combinePermissions,
  formatMoney,
  parseMoney,
  planMove,
  planUndo,
  stageOf,
  type FormVersionDefinition,
  type MoveAction,
  type PiecePosition,
} from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError, type FieldError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import {
  dateText,
  dateValue,
  orderTotals,
  paisa,
  totalsView,
  type OrderRow,
} from './order-view.js';
import { OrdersService, branchFilter, money, searchFilters } from './orders.service.js';
import { OutboxService } from './outbox.service.js';
import { WorkContextService } from './work-context.service.js';
import {
  PIECE_INCLUDE,
  currentValues,
  lastMove,
  mayWorkOn,
  openAlteration,
  pieceState,
  pieceView,
  queuePosition,
  belongsToQueue,
  pendingReturn,
  stageRef,
  stageRow,
  type WorkContext,
} from './work-view.js';

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

export interface WorkQuery {
  queue?: 'team' | 'mine' | 'unassigned' | 'all';
  status?: PieceStatus;
  q?: string;
  branchId?: string;
  orderId?: string;
  late?: boolean | string;
  limit?: number | string;
}

/** A piece with what the work list shows about its line and order. */
const WORK_INCLUDE = {
  ...PIECE_INCLUDE,
  line: {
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
    },
  },
  order: {
    select: {
      id: true,
      receiptNo: true,
      revision: true,
      status: true,
      branchId: true,
      trialDate: true,
      deliveryDate: true,
      branch: { select: { id: true, name: true } },
      customer: { select: { name: true } },
    },
  },
} satisfies Prisma.PieceInclude;

type WorkRow = Prisma.PieceGetPayload<{ include: typeof WORK_INCLUDE }>;

/** Statuses that are finished and leave every queue. */
const manualWork: Prisma.PieceWhereInput = {
  stitchedBy: { not: null },
  OR: [{ status: 'in_stitching' }, { status: 'on_hold', heldFromStatus: 'in_stitching' }],
};
const FINISHED: PieceStatus[] = ['delivered', 'cancelled'];

/**
 * The work list and everything that moves a piece: status changes, undo,
 * reassignment, alterations, cancellation and hand-over (BRD "Work,
 * alterations and cancellation", WRK-1 to WRK-8, CAN-1 to CAN-3, PAY-8).
 *
 * Every change locks the piece's order first, so two changes to one order run
 * one after the other, and then saves the order's totals and status in the
 * same transaction.
 */
@Injectable()
export class WorkService {
  constructor(
    private readonly wages: WagesService,
    private readonly db: DatabaseService,
    private readonly orders: OrdersService,
    private readonly context: WorkContextService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------- reading

  async overview(
    principal: ShopPrincipal,
    query: {
      branchId: string;
      queue?: 'mine' | 'unassigned' | 'completed';
      offset?: string;
      period?: 'month' | 'last30' | 'all' | 'custom';
      from?: string;
      to?: string;
    },
  ) {
    const { branchId, queue = 'mine' } = query;
    if (
      principal.client ||
      !principal.starterKeys?.includes('tailor') ||
      (!principal.allBranches && !principal.branchIds.includes(branchId))
    )
      throw new AppError('PERMISSION_DENIED');
    const ctx = await this.context.build(principal);
    const offset = Number(query.offset ?? 0);
    const { period = 'month' } = query;
    if (period === 'custom' && (!query.from || !query.to || query.from > query.to))
      throw AppError.validation([{ field: 'from', message: 'INVALID' }]);
    const start =
      period === 'custom'
        ? query.from!
        : period === 'last30'
          ? new Date(Date.parse(ctx.today) - 29 * 86400000).toISOString().slice(0, 10)
          : ctx.today.slice(0, 8) + '01';
    const end = period === 'custom' ? query.to! : ctx.today;
    const range =
      period === 'all'
        ? Prisma.empty
        : Prisma.sql`AND r.at >= (${start}::date::timestamp AT TIME ZONE ${ctx.timezone}) AND r.at < ((${end}::date+1)::timestamp AT TIME ZONE ${ctx.timezone})`;

    const active: Prisma.PieceWhereInput = {
      order: { branchId, deletedAt: null, status: { not: 'draft' } },
      status: { notIn: [...FINISHED, 'ready_for_delivery'] },
    };
    const mine = { ...active, assigneeId: principal.userId };
    const unassigned = { ...active, assigneeId: null, OR: this.roleQueues(principal, ctx) };
    const count = async (where: Prisma.PieceWhereInput) => {
      const groups = await this.db.tx.piece.groupBy({
        by: ['orderId'],
        where,
        _count: { _all: true },
      });
      return {
        orders: groups.length,
        pieces: groups.reduce((total, row) => total + row._count._all, 0),
      };
    };
    // Count each finished piece once. Delivery releases ownership, so use the
    // latest ready event and the last stitcher if finishing was done separately.
    const [done] = await this.db.tx.$queryRaw<
      { orders: number; pieces: number; page: { id: string; at: string }[] }[]
    >`
      WITH completed AS (
        SELECT p.id,p.order_id,r.at FROM pieces p
        JOIN orders o ON o.shop_id=p.shop_id AND o.id=p.order_id
        JOIN LATERAL (SELECT at,from_assignee_id,user_id FROM piece_events
          WHERE shop_id=p.shop_id AND piece_id=p.id AND action='ready'
          ORDER BY at DESC,id DESC LIMIT 1) r ON true
        WHERE p.shop_id=${principal.shopId}::uuid AND o.branch_id=${branchId}::uuid
          AND o.deleted_at IS NULL AND p.status IN ('ready_for_delivery','delivered')
          ${range} AND COALESCE(r.from_assignee_id,(SELECT from_assignee_id FROM piece_events
            WHERE shop_id=p.shop_id AND piece_id=p.id AND action='advance' AND from_status='in_stitching'
            ORDER BY at DESC,id DESC LIMIT 1),r.user_id)=${principal.userId}::uuid
      )
      SELECT COUNT(DISTINCT order_id)::int AS orders, COUNT(*)::int AS pieces,
        COALESCE((SELECT json_agg(rec) FROM (SELECT id,at FROM completed ORDER BY at DESC,id LIMIT ${queue === 'completed' ? 12 : 0} OFFSET ${offset}) rec),'[]') AS page
      FROM completed`;
    const completed = done!;
    const ids = completed.page.map((x) => x.id);
    const rows = await this.db.tx.piece.findMany({
      where:
        queue === 'completed'
          ? { id: { in: ids }, order: { branchId, deletedAt: null } }
          : queue === 'mine'
            ? mine
            : unassigned,
      orderBy: [{ order: { deliveryDate: 'asc' } }, { id: 'asc' }],
      skip: queue === 'completed' ? 0 : offset,
      take: 12,
      include: WORK_INCLUDE,
    });
    if (queue === 'completed') rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return {
      timezone: ctx.timezone,
      mine: await count(mine),
      unassigned: await count(unassigned),
      completed: { orders: completed.orders, pieces: completed.pieces },
      items: rows.map((row) => ({
        id: row.id,
        receiptNo: row.order.receiptNo!,
        customerName: row.order.customer.name,
        nameEn: row.line.formVersion.nameEn,
        nameUr: row.line.formVersion.nameUr,
        pieceNo: row.pieceNo,
        quantity: row.line.quantity,
        status: row.status,
        dueDate: pieceView(row, row, ctx).dueDate,
        completedAt: completed.page.find((x) => x.id === row.id)?.at ?? null,
      })),
    };
  }

  async list(principal: ShopPrincipal, query: WorkQuery): Promise<{ items: WorkItem[] }> {
    const queue = query.queue ?? 'mine';
    const may = principal.permissions;
    // Users who can open every order of their branches may also list all their pieces.
    if (queue === 'all' && !may.has('work.view_all') && !may.has('orders.view')) {
      throw new AppError('PERMISSION_DENIED');
    }

    const ctx = await this.context.build(principal);
    const filters: Prisma.PieceWhereInput[] = [
      {
        order: {
          AND: [{ deletedAt: null }, { status: { not: 'draft' } }, branchFilter(principal)],
        },
      },
      query.status ? { status: query.status } : { status: { notIn: FINISHED } },
    ];
    if (queue === 'team') {
      filters.push({
        OR: [
          { assigneeId: principal.userId },
          { assigneeId: null, OR: this.roleQueues(principal, ctx) },
        ],
      });
    }
    if (queue === 'mine') filters.push({ assigneeId: principal.userId });
    if (queue === 'unassigned') {
      filters.push({ assigneeId: null, NOT: manualWork });
      if (!may.has('work.view_all')) filters.push({ OR: this.roleQueues(principal, ctx) });
    }
    if (query.branchId) filters.push({ order: { branchId: query.branchId } });
    if (query.orderId) filters.push({ orderId: query.orderId });
    const q = query.q?.trim();
    if (q) filters.push({ order: { OR: searchFilters(q) } });

    const rows = await this.db.tx.piece.findMany({
      where: { AND: filters },
      include: WORK_INCLUDE,
      orderBy: [{ createdAt: 'asc' }, { pieceNo: 'asc' }],
      take: 500,
    });
    const named = await this.context.forPieces(principal, rows);
    let items = rows.map((row) => this.toItem(row, named));
    if (query.late === true || query.late === 'true') items = items.filter((i) => i.late);

    // Late work first, then by due date (WRK-1, TSD "My work").
    items.sort(
      (a, b) =>
        Number(b.late) - Number(a.late) ||
        (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
        a.order.receiptNo.localeCompare(b.order.receiptNo) ||
        a.pieceNo - b.pieceNo,
    );
    const limit = Math.min(Number(query.limit ?? 100) || 100, 200);
    return { items: items.slice(0, limit) };
  }

  async get(principal: ShopPrincipal, id: string): Promise<WorkItem> {
    const row = await this.findPiece(principal, id);
    const ctx = await this.context.forPieces(principal, [row]);
    if (!mayWorkOn(row, ctx)) throw new AppError('NOT_FOUND');
    return this.toItem(row, ctx);
  }

  /**
   * The piece as it is after a change the user just made. No visibility check:
   * a tailor who marks a piece Stitched still gets the answer, although the
   * piece has left their list.
   */
  private async changed(principal: ShopPrincipal, id: string): Promise<WorkItem> {
    const row = await this.findPiece(principal, id);
    return this.toItem(row, await this.context.forPieces(principal, [row]));
  }

  /** Status changes, assignments and undos of an order's pieces, oldest first. */
  async events(principal: ShopPrincipal, orderId: string): Promise<{ items: PieceEventView[] }> {
    await this.orders.find(principal, orderId);
    const rows = await this.db.tx.pieceEvent.findMany({
      where: { orderId },
      orderBy: { at: 'asc' },
    });
    const ctx = await this.context.build(
      principal,
      rows.flatMap((r) => [r.userId, r.assigneeId].filter((x): x is string => !!x)),
    );
    const byId = new Map(ctx.stages.map((s) => [s.id, s]));
    return {
      items: rows.map((r) => {
        const position = { status: r.toStatus, stageId: r.toStageId };
        const stage = r.toStageId ? (byId.get(r.toStageId) ?? null) : stageRow(position, ctx);
        return {
          id: r.id,
          pieceId: r.pieceId,
          action: r.action,
          fromStatus: r.fromStatus,
          toStatus: r.toStatus,
          stage: stageRef(stage),
          stitchedBy: r.stitchedBy,
          assigneeName: r.assigneeId ? (ctx.names.get(r.assigneeId) ?? null) : null,
          reason: r.reason,
          userName: r.userId ? (ctx.names.get(r.userId) ?? null) : null,
          at: r.at.toISOString(),
        };
      }),
    };
  }

  private async branchWorkers(branchId: string, id?: string, trial = false) {
    const users = await this.db.tx.user.findMany({
      where: {
        id,
        status: 'active',
        OR: [{ allBranches: true }, { branches: { some: { branchId } } }],
        ...(trial ? {} : { roles: { some: { role: { starterKey: 'tailor' } } } }),
      },
      select: {
        id: true,
        displayName: true,
        permissions: { select: { permissionKey: true } },
        roles: {
          select: { role: { select: { permissions: { select: { permissionKey: true } } } } },
        },
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
    return users.filter((u) => {
      const keys = combinePermissions(
        u.roles.map((r) => r.role.permissions.map((p) => p.permissionKey)),
        u.permissions.map((p) => p.permissionKey),
      );
      return (
        keys.includes('work.update_status') &&
        (trial
          ? keys.includes('work.alter') &&
            (keys.includes('work.view_assigned') || keys.includes('work.view_all'))
          : keys.includes('work.view_assigned'))
      );
    });
  }

  /** WRK-2: names typed before, most used first, so one tailor keeps one spelling. */
  async stitchers(
    principal: ShopPrincipal,
    q?: string,
    branchId?: string,
  ): Promise<{ items: string[]; tailors: string[]; candidates: NamedRef[]; handlers: NamedRef[] }> {
    if (
      branchId &&
      ((!principal.allBranches && !principal.branchIds.includes(branchId)) ||
        !(await this.db.tx.branch.findFirst({ where: { id: branchId }, select: { id: true } })))
    ) {
      throw new AppError('PERMISSION_DENIED');
    }
    const tailors = branchId && !q ? await this.branchWorkers(branchId) : [];
    const counter =
      principal.permissions.has('orders.submit') && principal.permissions.has('orders.view');
    const handlers =
      branchId && !q && counter ? await this.branchWorkers(branchId, undefined, true) : [];
    const rows = await this.db.tx.pieceEvent.groupBy({
      by: ['stitchedBy'],
      where: {
        piece: { order: { AND: [branchFilter(principal), branchId ? { branchId } : {}] } },
        stitchedBy: q?.trim() ? { startsWith: q.trim(), mode: 'insensitive' } : { not: null },
      },
      _count: { stitchedBy: true },
      orderBy: { _count: { stitchedBy: 'desc' } },
      take: 20,
    });
    return {
      handlers: handlers.map((u) => ({ id: u.id, name: u.displayName })),
      candidates:
        counter || principal.permissions.has('work.view_assigned')
          ? tailors.map((u) => ({ id: u.id, name: u.displayName }))
          : [],
      tailors: [...new Set(tailors.map((u) => u.displayName))],
      items: rows.map((r) => r.stitchedBy).filter((n): n is string => !!n),
    };
  }

  /** Active users with a work permission, and the shop's roles. */
  async assignees(branchId?: string): Promise<{ users: NamedRef[]; roles: NamedRef[] }> {
    const [users, roles] = await Promise.all([
      this.db.tx.user.findMany({
        where: {
          status: 'active',
          ...(branchId
            ? { OR: [{ allBranches: true }, { branches: { some: { branchId } } }] }
            : {}),
        },
        select: {
          id: true,
          displayName: true,
          permissions: { select: { permissionKey: true } },
          roles: {
            select: { role: { select: { permissions: { select: { permissionKey: true } } } } },
          },
        },
        orderBy: { displayName: 'asc' },
      }),
      this.db.tx.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const workers = users.filter((u) => {
      const keys = combinePermissions(
        u.roles.map((r) => r.role.permissions.map((p) => p.permissionKey)),
        u.permissions.map((p) => p.permissionKey),
      );
      return keys.some((k) => k === 'work.view_assigned' || k === 'work.view_all');
    });
    return { users: workers.map((u) => ({ id: u.id, name: u.displayName })), roles };
  }

  // ------------------------------------------------------------- status changes

  /** advance, finalize, ready, hold, resume and undo. */
  async move(id: string, input: PieceMove, actor: Actor): Promise<WorkItem> {
    const { piece, ctx } = await this.lockPiece(actor.principal, id, input.version);
    const may = actor.principal.permissions;
    const state = pieceState(piece, piece, ctx);
    const now = new Date();

    if (input.action === 'finish') {
      if (!may.has('work.update_status') || piece.assigneeId !== actor.principal.userId)
        throw new AppError('PERMISSION_DENIED');
      const next = planMove(state, 'advance', ctx.setup);
      if (piece.status !== 'in_stitching' || !next.ok || next.to.status !== 'stitched')
        throw new AppError('STATUS_NOT_ALLOWED');
      // One locked request preserves every history event and cannot bypass a trial or custom stage.
      let current = piece;
      for (const action of ['advance', 'finalize', 'ready'] as const) {
        const step = planMove(pieceState(current, current, ctx), action, ctx.setup);
        if (!step.ok || !may.has(step.permission)) throw new AppError('STATUS_NOT_ALLOWED');
        const data: Prisma.PieceUncheckedUpdateInput = {
          status: step.to.status,
          stageId: null,
          assigneeId: action === 'ready' ? null : piece.assigneeId,
        };
        const at = new Date(now.getTime() + ['advance', 'finalize', 'ready'].indexOf(action));
        if (action === 'finalize') {
          if (!current.finalizedAt) data.finalizedAt = at;
          await this.db.tx.alteration.updateMany({
            where: { pieceId: id, completedAt: null },
            data: { completedAt: at },
          });
        }
        await this.saveMove(current, action, step.to, data, actor, { at });
        if (action === 'ready')
          return this.finish(actor.principal, piece.orderId, id, step.event, current.status);
        await this.outbox.add(step.event, {
          orderId: piece.orderId,
          pieceId: id,
          from: current.status,
          to: step.to.status,
        });
        current = await this.findPiece(actor.principal, id);
      }
      throw new AppError('STATUS_NOT_ALLOWED');
    }
    if (input.action === 'undo') {
      if (!may.has(UNDO_PERMISSION)) throw new AppError('PERMISSION_DENIED');
      const reason = required(input.reason, 'reason');
      const last = lastMove(piece);
      const plan = planUndo(state, last);
      if (!plan.ok) throw new AppError('STATUS_NOT_ALLOWED');
      const event = piece.events[0]!;
      const data: Prisma.PieceUncheckedUpdateInput = {
        status: plan.to.status,
        stageId: plan.to.stageId,
        assigneeId: event.fromAssigneeId,
      };
      if (last!.action === 'finalize') {
        // Finalizing closed the open alteration and may have used up the trial.
        await this.db.tx.alteration.updateMany({
          where: { pieceId: id, completedAt: event.at },
          data: { completedAt: null },
        });
        const earlier = await this.db.tx.pieceEvent.count({
          where: { pieceId: id, action: 'finalize', id: { not: event.id } },
        });
        if (earlier === 0) data.finalizedAt = null;
      }
      await this.saveMove(piece, 'undo', plan.to, data, actor, { reason });
      await this.audit.record({
        userId: actor.principal.userId,
        action: 'piece.undone',
        record: 'piece',
        recordId: id,
        oldValue: { status: piece.status },
        newValue: { status: plan.to.status },
        reason,
        requestId: actor.requestId,
      });
      return this.finish(actor.principal, piece.orderId, id, 'piece.status_changed', piece.status);
    }

    if (input.action === 'ready' && pendingReturn(piece)) throw new AppError('STATUS_NOT_ALLOWED');
    const plan = planMove(state, input.action, ctx.setup);
    if (!plan.ok) throw new AppError('STATUS_NOT_ALLOWED');
    if (!may.has(plan.permission)) throw new AppError('PERMISSION_DENIED');
    const reason = plan.requires.includes('reason') ? required(input.reason, 'reason') : null;
    let stitchedBy = plan.requires.includes('stitchedBy')
      ? required(input.stitchedBy, 'stitchedBy')
      : null;

    const data: Prisma.PieceUncheckedUpdateInput = {
      status: plan.to.status,
      stageId: plan.to.stageId,
    };
    if (input.stitcherId && (!stitchedBy || !may.has('orders.view')))
      throw new AppError('PERMISSION_DENIED');
    if (stitchedBy && may.has('orders.view')) {
      const workers = await this.branchWorkers(piece.order.branchId, input.stitcherId);
      const matches = workers.filter((w) =>
        input.stitcherId
          ? w.id === input.stitcherId
          : w.displayName.trim().toLowerCase() === stitchedBy!.toLowerCase(),
      );
      if ((input.stitcherId && !matches.length) || matches.length > 1)
        throw AppError.validation([{ field: 'stitcherId', message: 'INVALID' }]);
      const target = matches[0];
      if (target) {
        if (piece.assigneeId && piece.assigneeId !== target.id)
          throw new AppError('PERMISSION_DENIED');
        data.assigneeId = target.id;
        stitchedBy = target.displayName;
      } else if (!piece.assigneeId) data.assigneeId = null;
    }
    if (stitchedBy && !may.has('orders.view') && actor.principal.starterKeys?.includes('tailor'))
      data.assigneeId = actor.principal.userId;
    if (stitchedBy) data.stitchedBy = stitchedBy;
    if (input.action === 'hold') {
      data.heldFromStatus = piece.status;
      data.heldFromStageId = piece.stageId;
    }
    if (input.action === 'resume') {
      data.heldFromStatus = null;
      data.heldFromStageId = null;
    }
    if (input.action === 'finalize') {
      if (piece.status === 'awaiting_trial') data.assigneeId = await this.returnTailor(piece);
      if (!piece.finalizedAt) data.finalizedAt = now;
      // The fit is accepted: the open alteration is done.
      await this.db.tx.alteration.updateMany({
        where: { pieceId: id, completedAt: null },
        data: { completedAt: now },
      });
    }
    await this.saveMove(piece, input.action, plan.to, data, actor, { reason, stitchedBy, at: now });
    return this.finish(actor.principal, piece.orderId, id, plan.event, piece.status);
  }

  /** Use the actual stitching assignment even when a trial handler has taken over. */
  private async returnTailor(piece: WorkRow) {
    const last = await this.db.tx.pieceEvent.findFirst({
      where: { pieceId: piece.id, action: 'advance', fromStatus: 'in_stitching' },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      select: { fromAssigneeId: true },
    });
    const id = last?.fromAssigneeId;
    return id && (await this.branchWorkers(piece.order.branchId, id)).length ? id : null;
  }

  /** WRK-4: give the piece's current stage to someone else, or back to the queue. */
  async assign(id: string, input: PieceAssign, actor: Actor): Promise<WorkItem> {
    const { principal } = actor;
    const full = principal.permissions.has('work.assign');
    const route =
      principal.permissions.has('orders.submit') && principal.permissions.has('orders.view');
    if (!full && (principal.client || !principal.permissions.has('work.update_status')))
      throw new AppError('PERMISSION_DENIED');
    const { piece, ctx } = await this.lockPiece(principal, id, input.version);
    const stage = stageRow(queuePosition(piece), ctx);
    if (!full) {
      const trial = piece.status === 'awaiting_trial';
      const returned = piece.status === 'alteration_required' || pendingReturn(piece);
      const mine = piece.assigneeId === principal.userId;
      const free = !piece.assigneeId;
      const self = input.assigneeId === principal.userId;
      const ownQueue = stage?.key === 'stitching' && belongsToQueue(stage, principal);
      const claim =
        !(piece.status === 'in_stitching' && piece.stitchedBy) &&
        free &&
        self &&
        (ownQueue ||
          (pendingReturn(piece) &&
            ctx.stages.some((s) => s.key === 'stitching' && belongsToQueue(s, principal))));
      const forward = returned && mine;
      const dispatch = route && ((trial && (free || mine)) || (free && stage?.key === 'stitching'));
      if (piece.status === 'on_hold' || (!claim && !forward && !dispatch))
        throw new AppError('PERMISSION_DENIED');
      if (
        !claim &&
        (!input.assigneeId
          ? !forward
          : !(await this.branchWorkers(piece.order.branchId, input.assigneeId, trial)).length)
      )
        throw new AppError('PERMISSION_DENIED');
    }
    if (stageOf(queuePosition(piece), ctx.setup) === null) throw new AppError('STATUS_NOT_ALLOWED');
    if (input.assigneeId)
      await this.checkAssignee(input.assigneeId, piece.order.branchId, 'assigneeId');

    await this.db.tx.piece.update({
      where: { id },
      data: {
        assigneeId: input.assigneeId,
        ...(piece.status === 'in_stitching'
          ? {
              stitchedBy: input.assigneeId
                ? (ctx.names.get(input.assigneeId) ??
                  (
                    await this.db.tx.user.findUnique({
                      where: { id: input.assigneeId },
                      select: { displayName: true },
                    })
                  )?.displayName ??
                  null)
                : null,
            }
          : {}),
        version: { increment: 1 },
      },
    });
    await this.db.tx.pieceEvent.create({
      data: {
        shopId: this.db.shopId,
        orderId: piece.orderId,
        pieceId: id,
        action: 'assign',
        fromStatus: piece.status,
        toStatus: piece.status,
        fromStageId: piece.stageId,
        toStageId: piece.stageId,
        fromAssigneeId: piece.assigneeId,
        assigneeId: input.assigneeId,
        userId: actor.principal.userId,
      },
    });
    await this.outbox.add('piece.assigned', {
      orderId: piece.orderId,
      pieceId: id,
      from: piece.assigneeId,
      to: input.assigneeId,
    });
    return this.changed(actor.principal, id);
  }

  /**
   * ORD-3: the piece's fabric photo and a short note. The photo must be a
   * fabric upload of this shop. Allowed until the piece is handed over.
   */
  async setFabric(
    id: string,
    input: { version: number; fileId: string | null; note: string | null },
    actor: Actor,
  ): Promise<WorkItem> {
    const { piece } = await this.lockPiece(actor.principal, id, input.version);
    if (piece.deliveredAt || piece.cancelledAt) throw new AppError('STATUS_NOT_ALLOWED');
    if (input.fileId) {
      const file = await this.db.tx.file.findFirst({
        where: { id: input.fileId, purpose: 'fabric' },
      });
      if (!file) throw AppError.validation([{ field: 'fileId', message: 'NOT_FOUND' }]);
    }
    const note = input.note?.trim() || null;
    await this.db.tx.piece.update({
      where: { id },
      data: { fabricFileId: input.fileId, fabricNote: note, version: { increment: 1 } },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'piece.fabric_set',
      record: 'piece',
      recordId: id,
      oldValue: { fileId: piece.fabricFileId, note: piece.fabricNote },
      newValue: { fileId: input.fileId, note },
      requestId: actor.requestId,
    });
    return this.changed(actor.principal, id);
  }

  /**
   * WRK-5 to WRK-7: record an alteration and send the piece back to the
   * tailor. Only the changed values are stored; the line keeps the original.
   */
  async alter(id: string, input: AlterationCreate, actor: Actor): Promise<WorkItem> {
    const { piece, ctx } = await this.lockPiece(actor.principal, id, input.version);
    const plan = planMove(pieceState(piece, piece, ctx), 'alter', ctx.setup);
    if (!plan.ok) throw new AppError('STATUS_NOT_ALLOWED');

    const errors: FieldError[] = [];
    const dueDate = dateValue(input.dueDate)!;
    const trialDate = dateValue(input.trialDate) ?? null;
    if (trialDate && trialDate > dueDate)
      errors.push({ field: 'dueDate', message: 'BEFORE_TRIAL' });
    const changes = await this.checkChanges(piece, input.changes ?? {}, errors);
    let charge = 0n;
    if (input.charge !== undefined) {
      charge = parseMoney(input.charge) ?? -1n;
      if (charge < 0n) errors.push({ field: 'charge', message: 'INVALID' });
      // A charge changes the order total, so it needs a user who can see amounts.
      else if (charge > 0n && !actor.principal.permissions.has('payments.view')) {
        throw new AppError('PERMISSION_DENIED');
      }
    }
    if (errors.length) throw AppError.validation(errors);

    const now = new Date();
    // A newer request replaces an open one (WRK-6: each stays listed).
    await this.db.tx.alteration.updateMany({
      where: { pieceId: id, completedAt: null },
      data: { completedAt: now },
    });
    await this.db.tx.alteration.create({
      data: {
        shopId: this.db.shopId,
        orderId: piece.orderId,
        pieceId: id,
        requestText: input.requestText.trim(),
        changes: changes as Prisma.InputJsonValue,
        dueDate,
        trialDate,
        charge: money(charge > 0n ? charge : 0n),
        fromStatus: piece.status,
        createdById: actor.principal.userId,
      },
    });
    await this.saveMove(
      piece,
      'alter',
      plan.to,
      {
        status: plan.to.status,
        stageId: null,
        ...(piece.status === 'awaiting_trial'
          ? { assigneeId: await this.returnTailor(piece) }
          : {}),
      },
      actor,
      {
        reason: input.requestText.trim(),
        at: now,
      },
    );
    return this.finish(actor.principal, piece.orderId, id, plan.event, piece.status);
  }

  // ------------------------------------------------------------- cancellation

  /** CAN-1 to CAN-3: cancel one piece. */
  async cancelPiece(id: string, input: PieceCancel, actor: Actor): Promise<WorkItem> {
    const { piece, ctx } = await this.lockPiece(actor.principal, id, input.version);
    const kept = input.keptCharge === undefined ? null : parseMoney(input.keptCharge);
    await this.cancelOne(piece, ctx, kept, 'keptCharge', input, actor);
    await this.orders.saveTotal(await this.orders.reload(piece.orderId));
    return this.changed(actor.principal, id);
  }

  /** CAN-1: cancel every piece of the order that is still in work. */
  async cancelOrder(orderId: string, input: OrderCancel, actor: Actor) {
    const order = await this.lockOrder(actor.principal, orderId, input.version);
    const pieceIds = order.lines
      .flatMap((l) => l.pieces)
      .filter((p) => !FINISHED.includes(p.status) && !p.deliveredAt)
      .map((p) => p.id);
    if (pieceIds.length === 0) throw new AppError('STATUS_NOT_ALLOWED');

    const kept = new Map((input.keptCharges ?? []).map((k) => [k.pieceId, k.amount]));
    for (const pieceId of kept.keys()) {
      if (!pieceIds.includes(pieceId)) {
        throw AppError.validation([{ field: `keptCharges/${pieceId}`, message: 'NOT_FOUND' }]);
      }
    }
    const pieces = await this.db.tx.piece.findMany({
      where: { id: { in: pieceIds } },
      include: WORK_INCLUDE,
      orderBy: { pieceNo: 'asc' },
    });
    const ctx = await this.context.forPieces(actor.principal, pieces);
    for (const piece of pieces) {
      const amount = kept.get(piece.id);
      await this.cancelOne(
        piece,
        ctx,
        amount === undefined ? null : parseMoney(amount),
        `keptCharges/${piece.id}`,
        input,
        actor,
      );
    }
    await this.db.tx.order.update({ where: { id: orderId }, data: { version: { increment: 1 } } });
    await this.orders.saveTotal(await this.orders.reload(orderId));
    return this.orders.get(actor.principal, orderId);
  }

  // ------------------------------------------------------------- hand-over

  async handover(principal: ShopPrincipal, orderId: string): Promise<Handover> {
    if (!principal.permissions.has('work.update_status')) throw new AppError('PERMISSION_DENIED');
    return this.handoverView(principal, await this.orders.find(principal, orderId));
  }

  /**
   * WRK-8 and PAY-8, with the shop owner's decision C5: the whole balance is
   * due before any piece is handed over, unless the user may deliver with a
   * balance and gives a reason.
   */
  async deliver(orderId: string, input: DeliveryCreate, actor: Actor): Promise<Handover> {
    const may = actor.principal.permissions;
    if (!may.has('payments.view')) throw new AppError('PERMISSION_DENIED');
    const order = await this.lockOrder(actor.principal, orderId, input.version);
    if (order.status === 'draft') throw new AppError('ORDER_LOCKED');

    const pieces = await this.db.tx.piece.findMany({
      where: { id: { in: input.pieceIds }, orderId },
      include: WORK_INCLUDE,
    });
    if (pieces.length !== new Set(input.pieceIds).size) throw new AppError('NOT_FOUND');
    const ctx = await this.context.forPieces(actor.principal, pieces);
    for (const piece of pieces) {
      if (!planMove(pieceState(piece, piece, ctx), 'deliver', ctx.setup).ok) {
        throw new AppError('STATUS_NOT_ALLOWED');
      }
    }

    let totals = orderTotals(order);
    const reason = input.reason?.trim() || null;
    if (input.discount !== undefined) {
      if (!may.has('orders.edit.charges')) throw new AppError('PERMISSION_DENIED');
      const extra = parseMoney(input.discount);
      if (
        extra === null ||
        extra <= 0n ||
        extra > totals.balance ||
        extra + totals.discountUsed > totals.activeCharges
      )
        throw AppError.validation([{ field: 'discount', message: 'INVALID' }]);
      if (!reason || reason.length < 3)
        throw AppError.validation([{ field: 'reason', message: 'REQUIRED' }]);
      // Reuse the locked order revision so the receipt, history and handover agree.
      // A rejected handover rolls the revision back with the rest of the transaction.
      await this.orders.revise(
        orderId,
        { version: input.version, discount: formatMoney(totals.discountUsed + extra), reason },
        actor,
      );
      totals = orderTotals(await this.orders.reload(orderId));
    }
    const problem = checkHandOver({
      balance: totals.balance,
      mayDeliverWithBalance: may.has('payments.deliver_with_balance'),
      reason,
    });
    if (problem === 'BALANCE_DUE') {
      throw new AppError('BALANCE_DUE', undefined, undefined, {
        balance: formatMoney(totals.balance),
      });
    }
    if (problem === 'REASON_REQUIRED' || (totals.balance > 0n && (reason?.length ?? 0) < 3)) {
      throw AppError.validation([{ field: 'reason', message: 'REQUIRED' }]);
    }
    const withBalance = totals.balance > 0n;

    const now = new Date();
    for (const piece of pieces) {
      await this.saveMove(
        piece,
        'deliver',
        { status: 'delivered', stageId: null },
        {
          status: 'delivered',
          stageId: null,
          ...(piece.deliveredAt ? {} : { deliveredAt: now }),
        },
        actor,
        { reason: withBalance ? reason : null, at: now },
      );
      await this.outbox.add('piece.delivered', { orderId, pieceId: piece.id });
    }
    if (withBalance) {
      await this.audit.record({
        userId: actor.principal.userId,
        action: 'order.delivered_with_balance',
        record: 'order',
        recordId: orderId,
        newValue: { balance: formatMoney(totals.balance), pieces: input.pieceIds },
        reason,
        requestId: actor.requestId,
      });
    }
    await this.orders.saveTotal(await this.orders.reload(orderId));
    return this.handoverView(actor.principal, await this.orders.reload(orderId));
  }

  // ------------------------------------------------------------- stages

  async listStages(): Promise<StageList> {
    return { items: stageList(await this.context.stages()) };
  }

  /**
   * Saves the stage settings. Built-in stages keep their place; only the trial
   * can be switched off. Added stages are placed before or after stitching in
   * the order sent. Stages are never deleted.
   */
  async saveStages(input: StageSave, actor: Actor): Promise<StageList> {
    const existing = await this.context.stages();
    const byId = new Map(existing.map((s) => [s.id, s]));
    const errors: FieldError[] = [];
    const sent = new Set(input.stages.map((s) => s.id).filter(Boolean));
    for (const stage of existing) {
      if (!sent.has(stage.id)) errors.push({ field: `stages/${stage.id}`, message: 'REQUIRED' });
    }

    const names = new Set<string>();
    let order = 0;
    for (const [i, item] of input.stages.entries()) {
      const at = `stages/${i}`;
      const current = item.id ? byId.get(item.id) : undefined;
      if (item.id && !current) {
        errors.push({ field: `${at}/id`, message: 'NOT_FOUND' });
        continue;
      }
      if (current && item.version !== current.version) throw new AppError('VERSION_CONFLICT');
      if (item.defaultUserId)
        await this.checkAssignee(item.defaultUserId, null, `${at}/defaultUserId`, errors);
      if (item.defaultRoleId) {
        const role = await this.db.tx.role.findUnique({ where: { id: item.defaultRoleId } });
        if (!role) errors.push({ field: `${at}/defaultRoleId`, message: 'NOT_FOUND' });
      }
      if (current?.builtIn) {
        if (item.nameEn !== undefined || item.position !== undefined) {
          errors.push({ field: at, message: 'BUILT_IN' });
        }
        if (!item.enabled && current.key !== 'trial') {
          errors.push({ field: `${at}/enabled`, message: 'ALWAYS_ON' });
        }
        continue;
      }
      if (!item.nameEn?.trim()) errors.push({ field: `${at}/nameEn`, message: 'REQUIRED' });
      if (!item.position) errors.push({ field: `${at}/position`, message: 'REQUIRED' });
      const name = item.nameEn?.trim().toLowerCase() ?? '';
      if (names.has(name)) errors.push({ field: `${at}/nameEn`, message: 'DUPLICATE' });
      names.add(name);
      order += 1;
    }
    if (errors.length) throw AppError.validation(errors);

    order = 0;
    for (const item of input.stages) {
      const current = item.id ? byId.get(item.id) : undefined;
      const defaults = { defaultUserId: item.defaultUserId, defaultRoleId: item.defaultRoleId };
      if (current?.builtIn) {
        await this.db.tx.workflowStage.update({
          where: { id: current.id },
          data: { enabled: item.enabled, ...defaults, version: { increment: 1 } },
        });
        continue;
      }
      order += 1;
      const data = {
        nameEn: item.nameEn!.trim(),
        nameUr: item.nameUr?.trim() || null,
        position: item.position!,
        sortOrder: order,
        enabled: item.enabled,
        ...defaults,
      };
      if (current) {
        await this.db.tx.workflowStage.update({
          where: { id: current.id },
          data: { ...data, version: { increment: 1 } },
        });
      } else {
        await this.db.tx.workflowStage.create({
          data: {
            ...data,
            shopId: this.db.shopId,
            key: `custom-${randomBytes(4).toString('hex')}`,
            builtIn: false,
          },
        });
      }
    }
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'settings.stages_saved',
      record: 'workflow_stages',
      oldValue: stageList(existing).map(stageSummary),
      newValue: stageList(await this.context.stages()).map(stageSummary),
      requestId: actor.requestId,
    });
    return this.listStages();
  }

  // ------------------------------------------------------------- helpers

  /**
   * Conditions for the Unassigned queues of the user's roles: for each stage
   * whose default role the user holds, the statuses that stage handles.
   */
  private roleQueues(principal: ShopPrincipal, ctx: WorkContext): Prisma.PieceWhereInput[] {
    const mine = ctx.stages.filter((s) => belongsToQueue(s, principal));
    const conditions: Prisma.PieceWhereInput[] = [];
    const firstStep = stageOf({ status: 'assigned', stageId: null }, ctx.setup);
    for (const stage of mine) {
      const statuses: PieceStatus[] = [];
      if (stage.key === 'stitching')
        statuses.push('in_stitching', 'alteration_required', 'finalized');
      if (stage.key === 'trial') statuses.push('awaiting_trial');
      if (stage.key === 'finishing') statuses.push('stitched');
      if (stage.key === 'delivery') statuses.push('ready_for_delivery');
      if (stage.key === firstStep || stage.id === firstStep) statuses.push('assigned');
      if (statuses.length) {
        conditions.push({ status: { in: statuses } });
        conditions.push({ status: 'on_hold', heldFromStatus: { in: statuses } });
      }
      if (!stage.builtIn) {
        conditions.push({ status: 'in_stage', stageId: stage.id });
        conditions.push({
          status: 'on_hold',
          heldFromStatus: 'in_stage',
          heldFromStageId: stage.id,
        });
      }
    }
    // An impossible condition keeps the queue empty when the user holds no stage role.
    return conditions.length ? [{ OR: conditions, NOT: manualWork }] : [{ id: { in: [] } }];
  }

  private async findPiece(principal: ShopPrincipal, id: string): Promise<WorkRow> {
    const row = await this.db.tx.piece.findFirst({
      where: { id, order: { AND: [{ deletedAt: null }, branchFilter(principal)] } },
      include: WORK_INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  }

  /** Locks the piece's order, then loads the piece and checks the version the caller read. */
  private async lockPiece(principal: ShopPrincipal, id: string, version: number) {
    const found = await this.findPiece(principal, id);
    await this.db.tx.$queryRaw`SELECT id FROM orders WHERE id = ${found.orderId}::uuid FOR UPDATE`;
    const piece = await this.findPiece(principal, id);
    const ctx = await this.context.forPieces(principal, [piece]);
    if (!mayWorkOn(piece, ctx)) throw new AppError('NOT_FOUND');
    if (piece.version !== version) throw new AppError('VERSION_CONFLICT');
    return { piece, ctx };
  }

  private async lockOrder(
    principal: ShopPrincipal,
    id: string,
    version: number,
  ): Promise<OrderRow> {
    await this.orders.find(principal, id);
    await this.db.tx.$queryRaw`SELECT id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    const order = await this.orders.find(principal, id);
    if (order.version !== version) throw new AppError('VERSION_CONFLICT');
    return order;
  }

  /**
   * Saves a move and its event. When the piece enters another stage, it goes
   * to that stage's default person, or to the stage role's Unassigned queue.
   */
  private async saveMove(
    piece: WorkRow,
    action: MoveAction,
    to: PiecePosition,
    data: Prisma.PieceUncheckedUpdateInput,
    actor: Actor,
    extra: { reason?: string | null; stitchedBy?: string | null; at?: Date },
  ): Promise<void> {
    const ctx = await this.context.build(actor.principal);
    const update: Prisma.PieceUncheckedUpdateInput = { ...data, version: { increment: 1 } };
    if (!('assigneeId' in data)) {
      const fromStage = stageRow(queuePosition(piece), ctx);
      const toPosition = to.status === 'on_hold' ? queuePosition(piece) : to;
      const toStage = stageRow(toPosition, ctx);
      if (toStage?.id !== fromStage?.id)
        update.assigneeId =
          toStage && ['stitching', 'trial', 'delivery'].includes(toStage.key)
            ? null
            : (toStage?.defaultUserId ?? null);
      // A tailor who starts an unassigned piece from their role's queue takes
      // it. Counter staff updating a scanned slip for a tailor do not.
      else if (
        action === 'advance' &&
        piece.assigneeId === null &&
        toStage &&
        belongsToQueue(toStage, actor.principal)
      ) {
        update.assigneeId = actor.principal.userId;
      }
    }
    if (action === 'ready' && !actor.principal.client) {
      const worker = piece.assigneeId ?? (await this.returnTailor(piece));
      if (worker)
        await this.wages.ready(
          piece.id,
          worker,
          actor.principal.userId,
          piece.line.formVersion.formId,
          [
            piece.order.receiptNo,
            piece.line.formVersion.nameEn,
            piece.pieceNo + '/' + piece.line.quantity,
          ].join(' · '),
          ctx.today,
        );
    }
    const saved = await this.db.tx.piece.update({ where: { id: piece.id }, data: update });
    await this.db.tx.pieceEvent.create({
      data: {
        shopId: this.db.shopId,
        orderId: piece.orderId,
        pieceId: piece.id,
        action,
        fromStatus: piece.status,
        toStatus: to.status,
        fromStageId: piece.stageId,
        toStageId: to.stageId,
        stitchedBy: extra.stitchedBy ?? null,
        fromAssigneeId: piece.assigneeId,
        assigneeId: saved.assigneeId,
        reason: extra.reason ?? null,
        userId: actor.principal.userId,
        ...(extra.at ? { at: extra.at } : {}),
      },
    });
  }

  /** Saves the order's totals and status, writes the event and returns the item. */
  private async finish(
    principal: ShopPrincipal,
    orderId: string,
    pieceId: string,
    event: string,
    from: PieceStatus,
  ): Promise<WorkItem> {
    await this.orders.saveTotal(await this.orders.reload(orderId));
    const item = await this.changed(principal, pieceId);
    await this.outbox.add(event, { orderId, pieceId, from, to: item.status });
    return item;
  }

  private async cancelOne(
    piece: WorkRow,
    ctx: WorkContext,
    keptCharge: bigint | null,
    field: string,
    input: { reason: string; fabricReturned: boolean },
    actor: Actor,
  ): Promise<void> {
    const state = pieceState(piece, piece, ctx);
    const plan = planMove(state, 'cancel', ctx.setup);
    if (!plan.ok) throw new AppError('STATUS_NOT_ALLOWED');
    const charge = paisa(piece.line.chargePerPiece);
    const check = checkCancel({ state, charge, keptCharge });
    if (!check.ok) {
      if (check.problem === 'AMOUNT_TOO_HIGH') {
        throw new AppError('AMOUNT_TOO_HIGH', undefined, [{ field, message: 'AMOUNT_TOO_HIGH' }], {
          ...(actor.principal.permissions.has('payments.view')
            ? { limit: formatMoney(charge) }
            : {}),
        });
      }
      throw AppError.validation([
        { field, message: check.problem === 'KEPT_CHARGE_REQUIRED' ? 'REQUIRED' : 'INVALID' },
      ]);
    }
    const now = new Date();
    await this.db.tx.alteration.updateMany({
      where: { pieceId: piece.id, completedAt: null },
      data: { completedAt: now },
    });
    await this.saveMove(
      piece,
      'cancel',
      plan.to,
      {
        status: 'cancelled',
        stageId: null,
        heldFromStatus: null,
        heldFromStageId: null,
        assigneeId: null,
        cancelReason: input.reason.trim(),
        cancelledAt: now,
        cancelCharge: money(check.keptCharge),
        fabricReturned: input.fabricReturned,
      },
      actor,
      { reason: input.reason.trim(), at: now },
    );
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'piece.cancelled',
      record: 'piece',
      recordId: piece.id,
      oldValue: { status: piece.status },
      newValue: { keptCharge: formatMoney(check.keptCharge), fabricReturned: input.fabricReturned },
      reason: input.reason.trim(),
      requestId: actor.requestId,
    });
    // The tailor is alerted at once, so work stops (Proposal "Cancellation").
    await this.outbox.add('piece.cancelled', {
      orderId: piece.orderId,
      pieceId: piece.id,
      assigneeId: piece.assigneeId,
    });
  }

  /**
   * Changed values of an alteration. Keys must belong to the line's form, and
   * each value must be valid for its field. Unchanged values are dropped.
   */
  private async checkChanges(
    piece: WorkRow,
    changes: FormValues,
    errors: FieldError[],
  ): Promise<FormValues> {
    const definition = piece.line.formVersion.definition as unknown as FormVersionDefinition;
    const keys = new Set(definition.groups.flatMap((g) => g.fields).map((f) => f.key));
    const current = currentValues(piece, piece.line);
    for (const key of Object.keys(changes)) {
      if (!keys.has(key)) errors.push({ field: `changes/${key}`, message: 'NOT_FOUND' });
    }
    const check = checkFormValues(definition, { ...current, ...changes });
    await this.orders.checkImages(definition, check.values);
    for (const e of check.errors) {
      if (e.key in changes) errors.push({ field: `changes/${e.key}`, message: e.code });
    }
    const result: FormValues = {};
    for (const key of Object.keys(changes)) {
      if (!keys.has(key)) continue;
      const value = (check.values as FormValues)[key];
      // An emptied value is not a change: the alteration keeps the earlier one.
      if (value === undefined) continue;
      if (JSON.stringify(value) !== JSON.stringify(current[key])) result[key] = value;
    }
    return result;
  }

  /** An assignee must be an active user who works in the branch. */
  private async checkAssignee(
    userId: string,
    branchId: string | null,
    field: string,
    errors?: FieldError[],
  ): Promise<void> {
    const user = await this.db.tx.user.findFirst({
      where: {
        id: userId,
        status: 'active',
        ...(branchId ? { OR: [{ allBranches: true }, { branches: { some: { branchId } } }] } : {}),
      },
      select: { id: true },
    });
    if (user) return;
    const error = { field, message: 'NOT_FOUND' };
    if (errors) errors.push(error);
    else throw AppError.validation([error]);
  }

  private toItem(row: WorkRow, ctx: WorkContext): WorkItem {
    const open = openAlteration(row);
    const preview =
      ctx.principal.starterKeys?.includes('tailor') &&
      (row.status === 'assigned' ||
        row.status === 'alteration_required' ||
        pendingReturn(row) ||
        (!row.assigneeId && row.status === 'in_stitching'));
    return {
      ...pieceView(row, row, ctx),
      ...(preview ? { alterations: [], fabricFileId: null, fabricNote: null } : {}),
      order: {
        id: row.order.id,
        receiptNo: row.order.receiptNo!,
        revision: row.order.revision,
        status: row.order.status,
        branch: row.order.branch,
        customerName: row.order.customer.name,
        trialDate: dateText(row.line.trialDate ?? row.order.trialDate),
        deliveryDate: dateText(row.line.deliveryDate ?? row.order.deliveryDate),
      },
      line: {
        id: row.line.id,
        form: {
          formId: row.line.formVersion.formId,
          versionId: row.line.formVersion.id,
          versionNo: row.line.formVersion.versionNo,
          nameEn: row.line.formVersion.nameEn,
          nameUr: row.line.formVersion.nameUr,
        },
        instructions: preview ? null : row.line.instructions,
        values: preview ? {} : currentValues(row, row.line),
        changedKeys: !preview && open ? Object.keys(open.changes as object) : [],
      },
    };
  }

  private async handoverView(principal: ShopPrincipal, order: OrderRow): Promise<Handover> {
    return {
      orderId: order.id,
      receiptNo: order.receiptNo ?? '',
      customer: order.customer,
      status: order.status,
      currency: await this.orders.currency(),
      totals: totalsView(orderTotals(order)),
      mayDeliverWithBalance: principal.permissions.has('payments.deliver_with_balance'),
      pieces: order.lines.flatMap((line) =>
        line.pieces.map((piece) => ({
          id: piece.id,
          pieceNo: piece.pieceNo,
          quantity: line.quantity,
          form: {
            formId: line.formVersion.formId,
            versionId: line.formVersion.id,
            versionNo: line.formVersion.versionNo,
            nameEn: line.formVersion.nameEn,
            nameUr: line.formVersion.nameUr,
          },
          status: piece.status,
        })),
      ),
      version: order.version,
    };
  }
}

/** A required text input, trimmed. */
function required(value: string | undefined, field: string): string {
  const text = value?.trim();
  if (!text) throw AppError.validation([{ field, message: 'REQUIRED' }]);
  return text;
}

/**
 * Stages in working order: added stages before stitching, stitching, added
 * stages after it, then trial, finishing and delivery.
 */
function stageList(stages: WorkflowStage[]): StageList['items'] {
  const builtIn = (key: string) => stages.filter((s) => s.key === key);
  const custom = (position: string) =>
    stages
      .filter((s) => !s.builtIn && s.position === position)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  return [
    ...custom('before_stitching'),
    ...builtIn('stitching'),
    ...custom('after_stitching'),
    ...builtIn('trial'),
    ...builtIn('finishing'),
    ...builtIn('delivery'),
  ].map((s) => ({
    ...stageRef(s)!,
    position: s.position,
    sortOrder: s.sortOrder,
    enabled: s.enabled,
    defaultUserId: s.defaultUserId,
    defaultRoleId: s.defaultRoleId,
    version: s.version,
  }));
}

function stageSummary(s: StageList['items'][number]) {
  return {
    key: s.key,
    name: s.nameEn,
    enabled: s.enabled,
    user: s.defaultUserId,
    role: s.defaultRoleId,
  };
}
