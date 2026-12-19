/**
 * Pieces as the work list and the order screens show them.
 *
 * Turns database rows into the rules' PieceState, works out due dates, late
 * work and the actions the signed-in user may take, and builds the API views.
 * No amount is ever placed in these views (TSD "Hiding amounts").
 */
import type {
  Alteration as AlterationView,
  FormValues,
  MoveAction,
  PieceState as PieceStateView,
  StageRef,
} from '@tailor/contract';
import type { Prisma, WorkflowStage } from '@tailor/database';
import {
  MOVES,
  UNDO_PERMISSION,
  dueDate,
  isLate,
  planMove,
  planUndo,
  stageOf,
  type LastMove,
  type PieceState,
  type WorkflowSetup,
} from '@tailor/rules';
import type { ShopPrincipal } from '../common/principal.js';
import { dateText, lineValues } from './format.js';

/** What every piece is loaded with. */
export const PIECE_INCLUDE = {
  alterations: { orderBy: { createdAt: 'asc' } },
  events: { orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 1 },
} satisfies Prisma.PieceInclude;

export type PieceRow = Prisma.PieceGetPayload<{ include: typeof PIECE_INCLUDE }>;
type AlterationRow = PieceRow['alterations'][number];

/** The line and order fields a piece needs. */
export interface PieceParent {
  line: {
    measurements: unknown;
    choices: unknown;
    quantity: number;
    trialDate: Date | null;
    deliveryDate: Date | null;
  };
  order: { trialDate: Date | null; deliveryDate: Date | null };
}

/**
 * Shop-wide facts needed to show pieces: the stages, today's date in the
 * shop's time zone, user names and who is asking.
 */
export interface WorkContext {
  principal: ShopPrincipal;
  stages: WorkflowStage[];
  setup: WorkflowSetup;
  today: string;
  timezone: string;
  names: Map<string, string>;
}

/** The rules' view of the shop's stages. */
export function workflowSetup(stages: WorkflowStage[]): WorkflowSetup {
  return {
    trialEnabled: stages.find((s) => s.key === 'trial')?.enabled ?? true,
    customStages: stages
      .filter((s) => !s.builtIn)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({ id: s.id, position: s.position!, enabled: s.enabled })),
  };
}

/** Today as YYYY-MM-DD in the shop's own time zone. */
export function shopToday(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now);
}

export function openAlteration(piece: PieceRow): AlterationRow | undefined {
  return piece.alterations.find((a) => !a.completedAt);
}

/** The rules' state of a piece. */
export function pieceState(piece: PieceRow, parent: PieceParent, ctx: WorkContext): PieceState {
  const open = openAlteration(piece);
  const trialDate = parent.line.trialDate ?? parent.order.trialDate;
  return {
    status: piece.status,
    stageId: piece.stageId,
    heldFrom: piece.heldFromStatus
      ? { status: piece.heldFromStatus, stageId: piece.heldFromStageId }
      : null,
    // A trial is due from the order's trial date until the fit is first accepted,
    // and after that only when an alteration asks for one (decision C1).
    trialPending:
      ctx.setup.trialEnabled &&
      (open ? open.trialDate !== null : trialDate !== null && !piece.finalizedAt),
    everDelivered: piece.deliveredAt !== null,
  };
}

/** The piece's last recorded move, for undo. */
export function lastMove(piece: PieceRow): LastMove | null {
  const event = piece.events[0];
  if (!event || !event.fromStatus) return null;
  return {
    action: event.action as LastMove['action'],
    from: { status: event.fromStatus, stageId: event.fromStageId },
    to: { status: event.toStatus, stageId: event.toStageId },
  };
}

/** Where the piece counts as being for queues and due dates: a held piece counts where it was held. */
export function queuePosition(piece: {
  status: PieceState['status'];
  stageId: string | null;
  heldFromStatus: PieceState['status'] | null;
  heldFromStageId: string | null;
}): { status: PieceState['status']; stageId: string | null } {
  return piece.status === 'on_hold' && piece.heldFromStatus
    ? { status: piece.heldFromStatus, stageId: piece.heldFromStageId }
    : { status: piece.status, stageId: piece.stageId };
}

/** The stage row whose queue the piece is in. */
export function stageRow(
  position: { status: PieceState['status']; stageId: string | null },
  ctx: WorkContext,
): WorkflowStage | null {
  const key = stageOf(position, ctx.setup);
  if (!key) return null;
  return ctx.stages.find((s) => s.key === key || s.id === key) ?? null;
}

export function belongsToQueue(stage: WorkflowStage, principal: ShopPrincipal): boolean {
  if (!principal.permissions.has('work.view_assigned')) return false;
  if (stage.defaultRoleId && principal.roleIds.includes(stage.defaultRoleId)) return true;
  const starter =
    stage.key === 'stitching'
      ? 'tailor'
      : stage.key === 'trial'
        ? 'counter_staff'
        : stage.key === 'delivery'
          ? 'delivery'
          : null;
  return !!starter && !!principal.starterKeys?.includes(starter);
}

export function pendingReturn(piece: PieceRow): boolean {
  const last = piece.events[0];
  return (
    piece.status === 'finalized' &&
    !!last &&
    ((last.action === 'finalize' && last.fromStatus === 'awaiting_trial') ||
      (last.action === 'assign' && (!piece.assigneeId || last.userId !== piece.assigneeId)))
  );
}

/**
 * Whether the user may act on this piece at all. Users who see all work, and
 * counter staff who can open the order (scanning a slip for a tailor, WRK-3),
 * may act on any piece of their branches. Others only on pieces assigned to
 * them or waiting in their role's Unassigned queue.
 */
export function mayWorkOn(piece: PieceRow, ctx: WorkContext): boolean {
  const { principal } = ctx;
  if (principal.permissions.has('work.view_all') || principal.permissions.has('orders.view')) {
    return true;
  }
  if (piece.assigneeId === principal.userId) return true;
  if (piece.assigneeId !== null) return false;
  if (piece.stitchedBy && queuePosition(piece).status === 'in_stitching') return false;
  const stage =
    piece.status === 'finalized'
      ? ctx.stages.find((s) => s.key === 'stitching')
      : stageRow(queuePosition(piece), ctx);
  return !!stage && belongsToQueue(stage, principal);
}

/** Actions the user may take on the piece now. The screens show only these. */
export function allowedActions(
  piece: PieceRow,
  parent: PieceParent,
  ctx: WorkContext,
): MoveAction[] {
  if (!mayWorkOn(piece, ctx)) return [];
  const may = ctx.principal.permissions;
  const state = pieceState(piece, parent, ctx);
  const allowed: MoveAction[] = [];
  for (const rule of MOVES) {
    if (!may.has(rule.permission)) continue;
    // Handing over shows the balance, so it also needs payments.view.
    if (rule.action === 'deliver' && !may.has('payments.view')) continue;
    if (planMove(state, rule.action, ctx.setup).ok) allowed.push(rule.action);
  }
  if (may.has(UNDO_PERMISSION) && planUndo(state, lastMove(piece)).ok) allowed.push('undo');
  if (may.has('work.assign') && stageOf(queuePosition(piece), ctx.setup) !== null) {
    allowed.push('assign');
  }
  return allowed;
}

export function stageRef(stage: WorkflowStage | null): StageRef | null {
  if (!stage) return null;
  return {
    id: stage.id,
    key: stage.key,
    builtIn: stage.builtIn,
    nameEn: stage.nameEn,
    nameUr: stage.nameUr,
  };
}

export function alterationView(row: AlterationRow, ctx: WorkContext): AlterationView {
  return {
    id: row.id,
    requestText: row.requestText,
    changes: row.changes as FormValues,
    dueDate: dateText(row.dueDate)!,
    trialDate: dateText(row.trialDate),
    fromStatus: row.fromStatus,
    createdBy: row.createdById ? (ctx.names.get(row.createdById) ?? null) : null,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

/**
 * The piece's current values: the line's values with its alterations applied
 * in order (TSD "Measurements"). The line itself is never changed.
 */
export function currentValues(piece: PieceRow, line: PieceParent['line']): FormValues {
  let values: FormValues = lineValues(line);
  for (const alteration of piece.alterations) {
    values = { ...values, ...(alteration.changes as FormValues) };
  }
  return values;
}

export function pieceView(piece: PieceRow, parent: PieceParent, ctx: WorkContext): PieceStateView {
  const state = pieceState(piece, parent, ctx);
  const open = openAlteration(piece);
  const due = dueDate({
    status: queuePosition(piece).status,
    trialPending: state.trialPending,
    trialDate: dateText(parent.line.trialDate ?? parent.order.trialDate),
    deliveryDate: dateText(parent.line.deliveryDate ?? parent.order.deliveryDate),
    alteration: open
      ? { dueDate: dateText(open.dueDate)!, trialDate: dateText(open.trialDate) }
      : null,
  });
  return {
    id: piece.id,
    pieceNo: piece.pieceNo,
    quantity: parent.line.quantity,
    status: piece.status,
    stage: stageRef(stageRow(queuePosition(piece), ctx)),
    heldFromStatus: piece.heldFromStatus,
    assigneeId: piece.assigneeId,
    assigneeName: piece.assigneeId ? (ctx.names.get(piece.assigneeId) ?? null) : null,
    stitchedBy: piece.stitchedBy,
    dueDate: due,
    late: isLate(due, ctx.today),
    trialPending: state.trialPending,
    returnPending: pendingReturn(piece),
    everDelivered: state.everDelivered,
    cancelReason: piece.cancelReason,
    fabricReturned: piece.fabricReturned,
    fabricFileId: piece.fabricFileId,
    fabricNote: piece.fabricNote,
    alterations: piece.alterations.map((a) => alterationView(a, ctx)),
    allowed: allowedActions(piece, parent, ctx),
    version: piece.version,
  };
}

/** User IDs a set of pieces refers to, so their names can be loaded at once. */
export function userIdsOf(pieces: PieceRow[]): string[] {
  const ids = new Set<string>();
  for (const piece of pieces) {
    if (piece.assigneeId) ids.add(piece.assigneeId);
    for (const a of piece.alterations) if (a.createdById) ids.add(a.createdById);
  }
  return [...ids];
}
