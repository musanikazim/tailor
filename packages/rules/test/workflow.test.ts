import { describe, expect, it } from 'vitest';
import {
  checkCancel,
  dueDate,
  isLate,
  orderStatus,
  planMove,
  planUndo,
  stageOf,
  workSteps,
  type PieceState,
  type WorkflowSetup,
} from '../src/workflow.js';

const plain: WorkflowSetup = { customStages: [], trialEnabled: true };
const withStages: WorkflowSetup = {
  trialEnabled: true,
  customStages: [
    { id: 'cut', position: 'before_stitching', enabled: true },
    { id: 'press', position: 'after_stitching', enabled: false },
    { id: 'emb', position: 'after_stitching', enabled: true },
  ],
};

const piece = (overrides: Partial<PieceState> = {}): PieceState => ({
  status: 'assigned',
  stageId: null,
  heldFrom: null,
  trialPending: false,
  everDelivered: false,
  ...overrides,
});

describe('workSteps', () => {
  it('is only stitching without added stages', () => {
    expect(workSteps(plain)).toEqual([{ status: 'in_stitching', stageId: null }]);
  });

  it('places added stages before or after stitching and skips disabled ones', () => {
    expect(workSteps(withStages)).toEqual([
      { status: 'in_stage', stageId: 'cut' },
      { status: 'in_stitching', stageId: null },
      { status: 'in_stage', stageId: 'emb' },
    ]);
  });
});

describe('planMove: the BRD table', () => {
  it('Assigned to In stitching needs the stitcher name', () => {
    const plan = planMove(piece(), 'advance', plain);
    expect(plan).toMatchObject({
      ok: true,
      to: { status: 'in_stitching', stageId: null },
      permission: 'work.update_status',
      requires: ['stitchedBy'],
    });
  });

  it('In stitching to Stitched when no trial is pending', () => {
    const plan = planMove(piece({ status: 'in_stitching' }), 'advance', plain);
    expect(plan).toMatchObject({ ok: true, to: { status: 'stitched' }, requires: [] });
  });

  it('Stitched moves on to Awaiting trial by itself when a trial is set', () => {
    const plan = planMove(piece({ status: 'in_stitching', trialPending: true }), 'advance', plain);
    expect(plan).toMatchObject({ ok: true, to: { status: 'awaiting_trial' } });
  });

  it('skips the trial when the shop has switched the trial stage off', () => {
    const plan = planMove(piece({ status: 'in_stitching', trialPending: true }), 'advance', {
      ...plain,
      trialEnabled: false,
    });
    expect(plan).toMatchObject({ ok: true, to: { status: 'stitched' } });
  });

  it('walks through added stages in order', () => {
    let state = piece();
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const plan = planMove(state, 'advance', withStages);
      if (!plan.ok) throw new Error(plan.problem);
      seen.push(plan.to.stageId ?? plan.to.status);
      state = piece({ ...plan.to });
    }
    expect(seen).toEqual(['cut', 'in_stitching', 'emb', 'stitched']);
  });

  it('a piece left in a stage that was switched off moves to the next enabled step', () => {
    const plan = planMove(piece({ status: 'in_stage', stageId: 'press' }), 'advance', withStages);
    expect(plan).toMatchObject({ ok: true, to: { status: 'in_stage', stageId: 'emb' } });
  });

  it('counter staff finalize after stitching or after the trial', () => {
    expect(planMove(piece({ status: 'stitched' }), 'finalize', plain)).toMatchObject({
      ok: true,
      to: { status: 'finalized' },
    });
    expect(planMove(piece({ status: 'awaiting_trial' }), 'finalize', plain)).toMatchObject({
      ok: true,
      to: { status: 'finalized' },
    });
  });

  it('Finalized to Ready for delivery', () => {
    expect(planMove(piece({ status: 'finalized' }), 'ready', plain)).toMatchObject({
      ok: true,
      to: { status: 'ready_for_delivery' },
      event: 'piece.ready',
    });
  });

  it('alteration from trial, finalized, ready (C1) and delivered needs text and a date', () => {
    for (const status of [
      'awaiting_trial',
      'finalized',
      'ready_for_delivery',
      'delivered',
    ] as const) {
      expect(planMove(piece({ status }), 'alter', plain)).toMatchObject({
        ok: true,
        to: { status: 'alteration_required' },
        permission: 'work.alter',
        requires: ['requestText', 'dueDate'],
      });
    }
  });

  it('an altered piece goes back to stitching, not to the added stages before it', () => {
    expect(planMove(piece({ status: 'alteration_required' }), 'advance', withStages)).toMatchObject(
      { ok: true, to: { status: 'in_stitching', stageId: null }, requires: ['stitchedBy'] },
    );
  });

  it('only Ready for delivery can be delivered', () => {
    expect(planMove(piece({ status: 'ready_for_delivery' }), 'deliver', plain)).toMatchObject({
      ok: true,
      to: { status: 'delivered' },
    });
    expect(planMove(piece({ status: 'finalized' }), 'deliver', plain)).toEqual({
      ok: false,
      problem: 'STATUS_NOT_ALLOWED',
    });
  });

  it('hold keeps the status to return to, and resume goes back there', () => {
    const held = planMove(piece({ status: 'in_stage', stageId: 'cut' }), 'hold', withStages);
    expect(held).toMatchObject({ ok: true, to: { status: 'on_hold' }, requires: ['reason'] });
    const resumed = planMove(
      piece({ status: 'on_hold', heldFrom: { status: 'in_stage', stageId: 'cut' } }),
      'resume',
      withStages,
    );
    expect(resumed).toMatchObject({ ok: true, to: { status: 'in_stage', stageId: 'cut' } });
  });

  it('cancel is allowed before delivery, also from hold, and needs a reason', () => {
    expect(planMove(piece({ status: 'on_hold' }), 'cancel', plain)).toMatchObject({
      ok: true,
      to: { status: 'cancelled' },
      permission: 'orders.cancel',
      requires: ['reason', 'fabricReturned'],
    });
  });

  it('refuses any other change', () => {
    const refused = [
      [piece({ status: 'assigned' }), 'finalize'],
      [piece({ status: 'stitched' }), 'advance'],
      [piece({ status: 'stitched' }), 'alter'],
      [piece({ status: 'delivered' }), 'cancel'],
      [piece({ status: 'delivered' }), 'hold'],
      [piece({ status: 'cancelled' }), 'alter'],
      [piece({ status: 'on_hold' }), 'hold'],
      [piece({ status: 'in_stitching' }), 'resume'],
      [piece({ status: 'awaiting_trial' }), 'ready'],
    ] as const;
    for (const [state, action] of refused) {
      expect(planMove(state, action, plain)).toEqual({ ok: false, problem: 'STATUS_NOT_ALLOWED' });
    }
  });

  it('a piece that was delivered once cannot be cancelled after it comes back', () => {
    expect(
      planMove(piece({ status: 'alteration_required', everDelivered: true }), 'cancel', plain),
    ).toEqual({ ok: false, problem: 'STATUS_NOT_ALLOWED' });
  });
});

describe('planUndo (C1)', () => {
  it('returns to where the last forward step started', () => {
    const plan = planUndo(piece({ status: 'stitched' }), {
      action: 'advance',
      from: { status: 'in_stitching', stageId: null },
      to: { status: 'stitched', stageId: null },
    });
    expect(plan).toEqual({ ok: true, to: { status: 'in_stitching', stageId: null } });
  });

  it('undoes Stitched and the automatic trial step together', () => {
    const plan = planUndo(piece({ status: 'awaiting_trial' }), {
      action: 'advance',
      from: { status: 'in_stitching', stageId: null },
      to: { status: 'awaiting_trial', stageId: null },
    });
    expect(plan).toEqual({ ok: true, to: { status: 'in_stitching', stageId: null } });
  });

  it('does not undo money or paper steps: delivery, cancellation, alteration, hold', () => {
    for (const action of ['deliver', 'cancel', 'alter', 'hold', 'resume', 'undo'] as const) {
      const plan = planUndo(piece({ status: 'delivered' }), {
        action,
        from: { status: 'ready_for_delivery', stageId: null },
        to: { status: 'delivered', stageId: null },
      });
      expect(plan).toEqual({ ok: false, problem: 'STATUS_NOT_ALLOWED' });
    }
  });

  it('refuses when nothing was done or the piece has moved since', () => {
    expect(planUndo(piece(), null)).toEqual({ ok: false, problem: 'STATUS_NOT_ALLOWED' });
    expect(
      planUndo(piece({ status: 'finalized' }), {
        action: 'advance',
        from: { status: 'in_stitching', stageId: null },
        to: { status: 'stitched', stageId: null },
      }),
    ).toEqual({ ok: false, problem: 'STATUS_NOT_ALLOWED' });
  });
});

describe('stageOf: whose queue a piece is in', () => {
  it('maps statuses to stages', () => {
    expect(stageOf({ status: 'assigned', stageId: null }, plain)).toBe('stitching');
    expect(stageOf({ status: 'assigned', stageId: null }, withStages)).toBe('cut');
    expect(stageOf({ status: 'alteration_required', stageId: null }, plain)).toBe('stitching');
    expect(stageOf({ status: 'in_stage', stageId: 'cut' }, plain)).toBe('cut');
    expect(stageOf({ status: 'awaiting_trial', stageId: null }, plain)).toBe('trial');
    expect(stageOf({ status: 'stitched', stageId: null }, plain)).toBe('finishing');
    expect(stageOf({ status: 'finalized', stageId: null }, plain)).toBe('finishing');
    expect(stageOf({ status: 'ready_for_delivery', stageId: null }, plain)).toBe('delivery');
    expect(stageOf({ status: 'delivered', stageId: null }, plain)).toBeNull();
    expect(stageOf({ status: 'cancelled', stageId: null }, plain)).toBeNull();
  });
});

describe('checkCancel (CAN-3)', () => {
  it('suggests a full refund before stitching starts', () => {
    expect(checkCancel({ state: piece(), charge: 150000n, keptCharge: null })).toEqual({
      ok: true,
      keptCharge: 0n,
    });
  });

  it('asks for the amount to keep once work has started', () => {
    const state = piece({ status: 'in_stitching' });
    expect(checkCancel({ state, charge: 150000n, keptCharge: null })).toEqual({
      ok: false,
      problem: 'KEPT_CHARGE_REQUIRED',
    });
    expect(checkCancel({ state, charge: 150000n, keptCharge: 50000n })).toEqual({
      ok: true,
      keptCharge: 50000n,
    });
  });

  it('never keeps more than the piece charge', () => {
    expect(checkCancel({ state: piece(), charge: 150000n, keptCharge: 150001n })).toEqual({
      ok: false,
      problem: 'AMOUNT_TOO_HIGH',
    });
    expect(checkCancel({ state: piece(), charge: 150000n, keptCharge: -1n })).toEqual({
      ok: false,
      problem: 'AMOUNT_NOT_POSITIVE',
    });
  });

  it('a held piece counts from where it was held', () => {
    const state = piece({ status: 'on_hold', heldFrom: { status: 'assigned', stageId: null } });
    expect(checkCancel({ state, charge: 150000n, keptCharge: null })).toEqual({
      ok: true,
      keptCharge: 0n,
    });
  });
});

describe('orderStatus (C2)', () => {
  const p = (status: PieceState['status']) => ({ status });

  it('In progress until every active piece is ready', () => {
    expect(orderStatus([p('assigned'), p('ready_for_delivery')], 0n, 0n)).toBe('in_progress');
    expect(orderStatus([p('on_hold'), p('ready_for_delivery')], 0n, 0n)).toBe('in_progress');
  });

  it('Ready when every active piece is ready, cancelled ones ignored', () => {
    expect(orderStatus([p('ready_for_delivery'), p('cancelled')], 300000n, 0n)).toBe('ready');
  });

  it('Partly delivered while some pieces are handed over and others are not', () => {
    expect(orderStatus([p('delivered'), p('in_stitching')], 0n, 0n)).toBe('partly_delivered');
  });

  it('Closed when everything is delivered or cancelled and nothing is owed either way', () => {
    expect(orderStatus([p('delivered'), p('cancelled')], 0n, 0n)).toBe('closed');
  });

  it('distinguishes unpaid, part payment and refund due after the last handover', () => {
    expect(orderStatus([p('delivered')], 50000n, 0n)).toBe('delivered_unpaid');
    expect(orderStatus([p('delivered'), p('cancelled')], 50000n, 50000n)).toBe(
      'delivered_part_paid',
    );
    expect(orderStatus([p('delivered')], -50000n, 50000n)).toBe('delivered_refund_due');
  });

  it('Cancelled when every piece is cancelled', () => {
    expect(orderStatus([p('cancelled'), p('cancelled')], -100000n, 0n)).toBe('cancelled');
  });

  it('a delivered piece back for alteration reopens the order (WRK-7)', () => {
    expect(orderStatus([p('alteration_required')], 30000n, 0n)).toBe('in_progress');
  });
});

describe('dueDate and isLate (WRK-1)', () => {
  const dates = { trialDate: '2026-12-20', deliveryDate: '2026-12-28' };

  it('is the trial date while a trial is pending, then the delivery date', () => {
    expect(
      dueDate({ ...dates, status: 'in_stitching', trialPending: true, alteration: null }),
    ).toBe('2026-12-20');
    expect(dueDate({ ...dates, status: 'finalized', trialPending: false, alteration: null })).toBe(
      '2026-12-28',
    );
  });

  it('an open alteration brings its own dates', () => {
    const alteration = { dueDate: '2027-01-05', trialDate: '2027-01-02' };
    expect(
      dueDate({ ...dates, status: 'alteration_required', trialPending: true, alteration }),
    ).toBe('2027-01-02');
    expect(dueDate({ ...dates, status: 'finalized', trialPending: false, alteration })).toBe(
      '2027-01-05',
    );
  });

  it('finished pieces have no due date and are never late', () => {
    expect(dueDate({ ...dates, status: 'delivered', trialPending: false, alteration: null })).toBe(
      null,
    );
    expect(isLate(null, '2027-01-01')).toBe(false);
  });

  it('late means the due day has passed in the shop', () => {
    expect(isLate('2026-12-20', '2026-12-20')).toBe(false);
    expect(isLate('2026-12-20', '2026-12-21')).toBe(true);
  });
});
