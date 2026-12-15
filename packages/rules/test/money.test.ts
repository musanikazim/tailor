import { describe, expect, it } from 'vitest';
import { formatMoney, parseMoney } from '../src/money.js';

describe('parseMoney', () => {
  it.each([
    ['1500', 150000n],
    ['1500.5', 150050n],
    ['1500.00', 150000n],
    ['0.01', 1n],
    ['0', 0n],
    [' 4000.00 ', 400000n],
  ])('%s is %s paisa', (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });

  it.each(['', '-1', '1.234', '1e3', 'abc', '1,500', '12345678901'])('refuses %j', (input) => {
    expect(parseMoney(input)).toBeNull();
  });
});

describe('formatMoney', () => {
  it('always shows two decimals', () => {
    expect(formatMoney(150000n)).toBe('1500.00');
    expect(formatMoney(5n)).toBe('0.05');
    expect(formatMoney(0n)).toBe('0.00');
  });

  it('keeps the sign of a refund due', () => {
    expect(formatMoney(-150050n)).toBe('-1500.50');
  });
});
