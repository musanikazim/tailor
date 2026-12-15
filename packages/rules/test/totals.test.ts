import { describe, expect, it } from 'vitest';
import {
  checkHandOver,
  checkPayment,
  checkRefund,
  checkReversal,
  computeTotals,
  type LedgerEntry,
  type PieceCharge,
} from '../src/totals.js';

const shirt = (overrides: Partial<PieceCharge> = {}): PieceCharge => ({
  charge: 150000n,
  cancelled: false,
  keptCancelCharge: 0n,
  ...overrides,
});
const pay = (id: string, amount: bigint): LedgerEntry => ({ id, type: 'payment', amount });

describe('computeTotals (PAY-1, PAY-2, acceptance tests 1 and 6)', () => {
  it('three shirts at 1,500 with 500 discount and 1,000 advance', () => {
    const totals = computeTotals({
      pieces: [shirt(), shirt(), shirt()],
      alterationCharges: [],
      discount: 50000n,
      entries: [pay('a', 100000n)],
    });
    expect(totals).toEqual({
      activeCharges: 450000n,
      discountUsed: 50000n,
      total: 400000n,
      paid: 100000n,
      balance: 300000n,
    });
  });

  it('one shirt cancelled before stitching leaves 2,500 total and 1,500 outstanding', () => {
    const totals = computeTotals({
      pieces: [shirt(), shirt(), shirt({ cancelled: true })],
      alterationCharges: [],
      discount: 50000n,
      entries: [pay('a', 100000n)],
    });
    expect(totals.total).toBe(250000n);
    expect(totals.balance).toBe(150000n);
  });

  it('adds alteration charges and kept cancellation charges', () => {
    const totals = computeTotals({
      pieces: [shirt(), shirt({ cancelled: true, keptCancelCharge: 40000n })],
      alterationCharges: [30000n],
      discount: 0n,
      entries: [],
    });
    expect(totals.total).toBe(150000n + 30000n + 40000n);
  });

  it('never lets the discount exceed the active charges', () => {
    const totals = computeTotals({
      pieces: [shirt({ charge: 20000n }), shirt({ cancelled: true })],
      alterationCharges: [],
      discount: 50000n,
      entries: [],
    });
    expect(totals.discountUsed).toBe(20000n);
    expect(totals.total).toBe(0n);
  });

  it('subtracts refunds and reversed payments, and shows refund due as negative', () => {
    const entries: LedgerEntry[] = [
      pay('a', 100000n),
      pay('b', 50000n),
      { id: 'c', type: 'reversal', amount: 50000n, reversesId: 'b' },
      { id: 'd', type: 'refund', amount: 20000n },
    ];
    const totals = computeTotals({
      pieces: [shirt({ cancelled: true })],
      alterationCharges: [],
      discount: 0n,
      entries,
    });
    expect(totals.paid).toBe(80000n);
    expect(totals.balance).toBe(-80000n);
  });

  it('reversing a refund adds it back', () => {
    const totals = computeTotals({
      pieces: [shirt()],
      alterationCharges: [],
      discount: 0n,
      entries: [
        pay('a', 100000n),
        { id: 'b', type: 'refund', amount: 10000n },
        { id: 'c', type: 'reversal', amount: 10000n, reversesId: 'b' },
      ],
    });
    expect(totals.paid).toBe(100000n);
  });
});

describe('checkPayment (PAY-5)', () => {
  const totals = computeTotals({
    pieces: [shirt()],
    alterationCharges: [],
    discount: 0n,
    entries: [pay('a', 100000n)],
  });

  it('accepts up to the outstanding amount', () => {
    expect(checkPayment(totals, 50000n)).toBeNull();
  });

  it('refuses more than the outstanding amount', () => {
    expect(checkPayment(totals, 50001n)).toBe('AMOUNT_TOO_HIGH');
  });

  it('refuses zero', () => {
    expect(checkPayment(totals, 0n)).toBe('AMOUNT_NOT_POSITIVE');
  });
});

describe('checkRefund (PAY-6)', () => {
  const totals = computeTotals({
    pieces: [shirt()],
    alterationCharges: [],
    discount: 0n,
    entries: [pay('a', 100000n)],
  });

  it('accepts up to the amount received', () => {
    expect(checkRefund(totals, 100000n)).toBeNull();
  });

  it('refuses more than the amount received', () => {
    expect(checkRefund(totals, 100001n)).toBe('AMOUNT_TOO_HIGH');
  });
});

describe('checkReversal (PAY-7)', () => {
  const entries: LedgerEntry[] = [
    pay('a', 100000n),
    pay('b', 5000n),
    { id: 'r', type: 'reversal', amount: 5000n, reversesId: 'b' },
  ];

  it('allows reversing a payment once', () => {
    expect(checkReversal('a', entries)).toBeNull();
    expect(checkReversal('b', entries)).toBe('ALREADY_REVERSED');
  });

  it('does not reverse a reversal', () => {
    expect(checkReversal('r', entries)).toBe('CANNOT_REVERSE_REVERSAL');
  });
});

describe('checkHandOver (WRK-8, PAY-8, decision C5)', () => {
  it('hands over when nothing is outstanding', () => {
    expect(checkHandOver({ balance: 0n, mayDeliverWithBalance: false, reason: null })).toBeNull();
    expect(
      checkHandOver({ balance: -500n, mayDeliverWithBalance: false, reason: null }),
    ).toBeNull();
  });

  it('asks for the full order balance at the first pickup, even for one piece', () => {
    expect(checkHandOver({ balance: 1n, mayDeliverWithBalance: false, reason: null })).toBe(
      'BALANCE_DUE',
    );
  });

  it('lets a permitted user hand over with a balance, with a reason', () => {
    expect(checkHandOver({ balance: 1n, mayDeliverWithBalance: true, reason: ' ' })).toBe(
      'REASON_REQUIRED',
    );
    expect(
      checkHandOver({ balance: 1n, mayDeliverWithBalance: true, reason: 'Regular customer' }),
    ).toBeNull();
  });
});
