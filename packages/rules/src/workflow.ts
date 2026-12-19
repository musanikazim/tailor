/**
 * Piece status changes (BRD "Allowed status changes", TSD "Status changes").
 *
 * Status belongs to each piece. This module holds the one table of allowed
 * moves; the API looks up a move here, checks the permission it names and the
 * inputs it requires, and refuses anything the table does not allow.
 *
 * Moves added on top of the BRD table by the shop owner's decision C1
 * (15 Dec 2026):
 * - Finalized and Ready for delivery can go back to Alteration required, for a
 *   fitting that fails at pickup.
 * - "Undo last step" returns a piece to where its last forward step started.
 *   It has its own permission (`work.undo`) and needs a reason.
 * - A trial after an alteration belongs to the alteration, not the order.
 * - Shops can add stages before or after In stitching.
 */
import type { PermissionKey } from './permissions.js';

export const PIECE_STATUSES = [
  'assigned',
  'in_stitching',
  'in_stage',
  'stitched',
  'awaiting_trial',
  'finalized',
  'alteration_required',
  'ready_for_delivery',
  'delivered',
  'on_hold',
  'cancelled',
] as const;
export type PieceStatus = (typeof PIECE_STATUSES)[number];

/** Built-in stages. Added stages are known by their own id. */
export const BUILT_IN_STAGES = ['stitching', 'trial', 'finishing', 'delivery'] as const;
export type BuiltInStage = (typeof BUILT_IN_STAGES)[number];

export interface CustomStage {
  id: string;
  position: 'before_stitching' | 'after_stitching';
  enabled: boolean;
}

export interface WorkflowSetup {
  /** Added stages in the order the shop set them. */
  customStages: CustomStage[];
  /** A shop can skip trials entirely (Proposal, "Optional stages"). */
  trialEnabled: boolean;
}

/** Where a piece is: a status, plus the added stage when the status is `in_stage`. */
export interface PiecePosition {
  status: PieceStatus;
  stageId: string | null;
}

export interface PieceState extends PiecePosition {
  /** Set while on hold: the position to return to. */
  heldFrom: PiecePosition | null;
  /** A trial is still due: from the line's trial date, or from an open alteration. */
  trialPending: boolean;
  /** Handed over at least once. Such a piece can be altered but not cancelled. */
  everDelivered: boolean;
}

export type MoveAction =
  'advance' | 'finalize' | 'ready' | 'alter' | 'deliver' | 'hold' | 'resume' | 'cancel' | 'undo';

export type MoveInput = 'stitchedBy' | 'reason' | 'requestText' | 'dueDate' | 'fabricReturned';

export interface MoveRule {
  action: Exclude<MoveAction, 'undo'>;
  from: readonly PieceStatus[];
  permission: PermissionKey;
  requires: readonly MoveInput[];
  /** Outbox event written with the move. Messages pick these up in step 5. */
  event: string;
}

/** Statuses a piece can be in before it is handed over. */
const BEFORE_DELIVERY: readonly PieceStatus[] = [
  'assigned',
  'in_stitching',
  'in_stage',
  'stitched',
  'awaiting_trial',
  'finalized',
  'alteration_required',
  'ready_for_delivery',
];

/** The table of allowed moves. Anything not listed is refused. */
export const MOVES: readonly MoveRule[] = [
  {
    // Tailor work: Assigned, each work step in turn, then Stitched.
    action: 'advance',
    from: ['assigned', 'in_stage', 'in_stitching', 'alteration_required'],
    permission: 'work.update_status',
    requires: [],
    event: 'piece.status_changed',
  },
  {
    action: 'finalize',
    from: ['stitched', 'awaiting_trial'],
    permission: 'work.update_status',
    requires: [],
    event: 'piece.status_changed',
  },
  {
    action: 'ready',
    from: ['finalized'],
    permission: 'work.update_status',
    requires: [],
    event: 'piece.ready',
  },
  {
    action: 'alter',
    from: ['awaiting_trial', 'finalized', 'ready_for_delivery', 'delivered'],
    permission: 'work.alter',
    requires: ['requestText', 'dueDate'],
    event: 'piece.alteration_required',
  },
  {
    action: 'deliver',
    from: ['ready_for_delivery'],
    permission: 'work.update_status',
    requires: [],
    event: 'piece.delivered',
  },
  {
    action: 'hold',
    from: BEFORE_DELIVERY,
    permission: 'work.assign',
    requires: ['reason'],
    event: 'piece.status_changed',
  },
  {
    action: 'resume',
    from: ['on_hold'],
    permission: 'work.assign',
    requires: [],
    event: 'piece.status_changed',
  },
  {
    action: 'cancel',
    from: [...BEFORE_DELIVERY, 'on_hold'],
    permission: 'orders.cancel',
    requires: ['reason', 'fabricReturned'],
    event: 'piece.cancelled',
  },
];

/** Permission for "undo last step" (C1). */
export const UNDO_PERMISSION: PermissionKey = 'work.undo';

/** Forward steps that undo can reverse. Money, paper and hold steps have their own way back. */
const UNDOABLE: readonly MoveAction[] = ['advance', 'finalize', 'ready'];

export type MovePlan =
  | { ok: true; to: PiecePosition; permission: PermissionKey; requires: MoveInput[]; event: string }
  | { ok: false; problem: 'STATUS_NOT_ALLOWED' };

const REFUSED = { ok: false, problem: 'STATUS_NOT_ALLOWED' } as const;
const at = (status: PieceStatus, stageId: string | null = null): PiecePosition => ({
  status,
  stageId,
});

/** The tailor's work steps in order: added stages around In stitching, disabled ones left out. */
export function workSteps(setup: WorkflowSetup): PiecePosition[] {
  const enabled = setup.customStages.filter((stage) => stage.enabled);
  return [
    ...enabled.filter((s) => s.position === 'before_stitching').map((s) => at('in_stage', s.id)),
    at('in_stitching'),
    ...enabled.filter((s) => s.position === 'after_stitching').map((s) => at('in_stage', s.id)),
  ];
}

/**
 * Where "advance" leads from the current position. Added stages are looked up
 * in the full list, so a piece sitting in a stage that was later switched off
 * still moves on to the next enabled step.
 */
function nextWorkStep(state: PieceState, setup: WorkflowSetup): PiecePosition {
  const all: PiecePosition[] = [
    ...setup.customStages
      .filter((s) => s.position === 'before_stitching')
      .map((s) => at('in_stage', s.id)),
    at('in_stitching'),
    ...setup.customStages
      .filter((s) => s.position === 'after_stitching')
      .map((s) => at('in_stage', s.id)),
  ];
  const enabled = new Set([
    'in_stitching',
    ...setup.customStages.filter((s) => s.enabled).map((s) => s.id),
  ]);
  const keyOf = (p: PiecePosition) => p.stageId ?? p.status;

  let start = -1;
  if (state.status === 'alteration_required') {
    // Alterations go straight back to the tailor, not through cutting again.
    start = all.findIndex((p) => p.status === 'in_stitching') - 1;
  } else if (state.status !== 'assigned') {
    start = all.findIndex((p) => keyOf(p) === keyOf(state));
  }
  const next = all.slice(start + 1).find((p) => enabled.has(keyOf(p)));
  if (next) return next;
  // After the last work step the piece is stitched, and waits for its trial if one is due.
  return state.trialPending && setup.trialEnabled ? at('awaiting_trial') : at('stitched');
}

export function planMove(
  state: PieceState,
  action: Exclude<MoveAction, 'undo'>,
  setup: WorkflowSetup,
): MovePlan {
  const rule = MOVES.find((m) => m.action === action);
  if (!rule || !rule.from.includes(state.status)) return REFUSED;
  if (action === 'cancel' && state.everDelivered) return REFUSED;

  let to: PiecePosition;
  const requires = [...rule.requires];
  switch (action) {
    case 'advance':
      to = nextWorkStep(state, setup);
      // BRD: the stitcher's name is required when stitching starts.
      if (to.status === 'in_stitching') requires.push('stitchedBy');
      break;
    case 'finalize':
      to = at('finalized');
      break;
    case 'ready':
      to = at('ready_for_delivery');
      break;
    case 'alter':
      to = at('alteration_required');
      break;
    case 'deliver':
      to = at('delivered');
      break;
    case 'hold':
      to = at('on_hold');
      break;
    case 'resume':
      if (!state.heldFrom) return REFUSED;
      to = { ...state.heldFrom };
      break;
    case 'cancel':
      to = at('cancelled');
      break;
  }
  return { ok: true, to, permission: rule.permission, requires, event: rule.event };
}

/** The piece's last recorded move, as needed by undo. */
export interface LastMove {
  action: MoveAction;
  from: PiecePosition;
  to: PiecePosition;
}

/**
 * Undo last step (C1): a wrong tap is put right by returning to where the last
 * forward step started. Only plain forward steps can be undone, and only while
 * the piece is still where that step left it.
 */
export function planUndo(
  state: PieceState,
  last: LastMove | null,
): { ok: true; to: PiecePosition } | { ok: false; problem: 'STATUS_NOT_ALLOWED' } {
  if (!last || !UNDOABLE.includes(last.action)) return REFUSED;
  if (last.to.status !== state.status || last.to.stageId !== state.stageId) return REFUSED;
  return { ok: true, to: { ...last.from } };
}

/**
 * The stage whose queue a piece is in: a built-in stage, an added stage's id,
 * or null once it is finished. Each stage has a default person or role.
 */
export function stageOf(
  position: PiecePosition,
  setup: WorkflowSetup,
): BuiltInStage | string | null {
  switch (position.status) {
    case 'assigned': {
      // Waiting for the first work step: an added stage before stitching, or stitching.
      const first = workSteps(setup)[0]!;
      return first.stageId ?? 'stitching';
    }
    case 'in_stitching':
    case 'alteration_required':
      return 'stitching';
    case 'in_stage':
      return position.stageId;
    case 'awaiting_trial':
      return 'trial';
    case 'stitched':
    case 'finalized':
      return 'finishing';
    case 'ready_for_delivery':
      return 'delivery';
    default:
      return null;
  }
}

export type CancelCheck =
  | { ok: true; keptCharge: bigint }
  | { ok: false; problem: 'KEPT_CHARGE_REQUIRED' | 'AMOUNT_TOO_HIGH' | 'AMOUNT_NOT_POSITIVE' };

/**
 * CAN-3: before stitching starts the whole charge is refunded unless staff say
 * otherwise; once work has started, staff must say how much of the charge the
 * shop keeps. The kept amount is never more than the piece charge.
 */
export function checkCancel(input: {
  state: PieceState;
  charge: bigint;
  keptCharge: bigint | null;
}): CancelCheck {
  const where =
    input.state.status === 'on_hold' ? input.state.heldFrom?.status : input.state.status;
  const started = where !== 'assigned';
  if (input.keptCharge === null) {
    return started ? { ok: false, problem: 'KEPT_CHARGE_REQUIRED' } : { ok: true, keptCharge: 0n };
  }
  if (input.keptCharge < 0n) return { ok: false, problem: 'AMOUNT_NOT_POSITIVE' };
  if (input.keptCharge > input.charge) return { ok: false, problem: 'AMOUNT_TOO_HIGH' };
  return { ok: true, keptCharge: input.keptCharge };
}

export const ORDER_STATUSES = [
  'draft',
  'in_progress',
  'ready',
  'partly_delivered',
  'delivered_part_paid',
  'delivered_unpaid',
  'delivered_refund_due',
  'closed',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * The order's status, worked out from its pieces (shop owner's decision C2).
 * Drafts have no pieces and are handled by the caller.
 *
 * - Cancelled: every piece is cancelled.
 * - Closed: every piece is delivered or cancelled and the balance is zero.
 * - Partly delivered: at least one garment remains at the shop.
 * - Once delivery is complete, distinguish payment due from refund due.
 * - Ready: every piece still in work is Ready for delivery.
 * - In progress: anything else. A delivered piece back for alteration reopens
 *   the order (WRK-7).
 */
export function orderStatus(
  pieces: { status: PieceStatus }[],
  balance: bigint,
  paid: bigint,
): OrderStatus {
  const open = pieces.filter((p) => p.status !== 'delivered' && p.status !== 'cancelled');
  const delivered = pieces.some((p) => p.status === 'delivered');
  if (open.length === 0) {
    if (!delivered) return 'cancelled';
    if (balance === 0n) return 'closed';
    if (balance < 0n) return 'delivered_refund_due';
    return paid > 0n ? 'delivered_part_paid' : 'delivered_unpaid';
  }
  if (delivered) return 'partly_delivered';
  if (open.every((p) => p.status === 'ready_for_delivery')) return 'ready';
  return 'in_progress';
}

/** Pieces that are finished: no queue, no due date. */
const FINISHED: readonly PieceStatus[] = ['delivered', 'cancelled'];

/**
 * The date a piece is due by (WRK-1): the trial date while a trial is due,
 * otherwise the delivery date. An open alteration brings its own dates.
 * Dates are shop-local `YYYY-MM-DD` text.
 */
export function dueDate(input: {
  status: PieceStatus;
  trialPending: boolean;
  trialDate: string | null;
  deliveryDate: string | null;
  alteration: { dueDate: string; trialDate: string | null } | null;
}): string | null {
  if (FINISHED.includes(input.status)) return null;
  const trial = input.alteration ? input.alteration.trialDate : input.trialDate;
  const delivery = input.alteration ? input.alteration.dueDate : input.deliveryDate;
  if (input.trialPending && trial) return trial;
  return delivery;
}

/** Late once the due day has passed in the shop's own time zone. */
export function isLate(due: string | null, today: string): boolean {
  return due !== null && due < today;
}
