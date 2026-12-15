import { describe, expect, it } from 'vitest';
import {
  checkNumberFormat,
  formatReceiptNo,
  keyPart,
  nextLetters,
  receiptKey,
  restartedSuffix,
  resolveSuffix,
  seriesClash,
  yearIn,
  type NumberFormat,
} from '../src/numbering.js';

const format = (overrides: Partial<NumberFormat> = {}): NumberFormat => ({
  prefix: 'XYZ',
  separator: '/',
  length: 3,
  start: 1,
  suffix: 'A',
  yearlyRestart: false,
  ...overrides,
});

describe('formatReceiptNo (NUM-1, NUM-7)', () => {
  it('XYZ, slash, 001 and A give XYZ/001/A', () => {
    expect(formatReceiptNo(format(), 1, 'A')).toBe('XYZ/001/A');
  });

  it('leaves out empty parts', () => {
    expect(formatReceiptNo(format({ prefix: '', suffix: '' }), 7, '')).toBe('007');
    expect(formatReceiptNo(format({ prefix: '' }), 7, 'A')).toBe('007/A');
  });

  it('after 999 comes 1000, with no error', () => {
    expect(formatReceiptNo(format(), 1000, 'A')).toBe('XYZ/1000/A');
  });
});

describe('receiptKey (NUM-6)', () => {
  it('ignores separator, leading zeros and letter case', () => {
    expect(receiptKey('XYZ', 1, 'A')).toBe('XYZ|1|A');
    expect(receiptKey(' xyz ', 1, 'a')).toBe('XYZ|1|A');
  });

  it('treats an empty prefix as a value of its own', () => {
    expect(receiptKey('', 5, '')).toBe('|5|');
    expect(keyPart('')).toBe('');
  });
});

describe('nextLetters (NUM-7)', () => {
  it.each([
    ['A', 'B'],
    ['Y', 'Z'],
    ['Z', 'AA'],
    ['AZ', 'BA'],
    ['ZZ', 'AAA'],
    ['a', 'B'],
  ])('%s is followed by %s', (input, expected) => {
    expect(nextLetters(input)).toBe(expected);
  });
});

describe('resolveSuffix', () => {
  it('fills the year tokens', () => {
    expect(resolveSuffix('{YYYY}', 2027)).toBe('2027');
    expect(resolveSuffix('{YY}', 2027)).toBe('27');
    expect(resolveSuffix('K{YY}', 2027)).toBe('K27');
    expect(resolveSuffix('A', 2027)).toBe('A');
  });
});

describe('restartedSuffix (NUM-4)', () => {
  it('moves a letter suffix on: 001-A is followed next year by 001-B', () => {
    expect(restartedSuffix(format({ yearlyRestart: true }), 'A', 2027)).toBe('B');
  });

  it('fills the new year into a year token', () => {
    expect(restartedSuffix(format({ suffix: '{YY}', yearlyRestart: true }), '26', 2027)).toBe('27');
  });
});

describe('checkNumberFormat', () => {
  it('accepts a plain format', () => {
    expect(checkNumberFormat(format())).toEqual([]);
  });

  it('allows a yearly restart only with a letter suffix or a year token (decision I3)', () => {
    expect(checkNumberFormat(format({ yearlyRestart: true }))).toEqual([]);
    expect(checkNumberFormat(format({ suffix: '{YYYY}', yearlyRestart: true }))).toEqual([]);
    expect(checkNumberFormat(format({ suffix: 'K1', yearlyRestart: true }))).toEqual([
      { field: 'yearlyRestart', code: 'RESTART_NEEDS_LETTERS_OR_YEAR' },
    ]);
    expect(checkNumberFormat(format({ suffix: '', yearlyRestart: true }))).toEqual([
      { field: 'yearlyRestart', code: 'RESTART_NEEDS_LETTERS_OR_YEAR' },
    ]);
  });

  it('only uses a year token with a yearly restart', () => {
    expect(checkNumberFormat(format({ suffix: '{YY}' }))).toEqual([
      { field: 'suffix', code: 'YEAR_TOKEN_NEEDS_RESTART' },
    ]);
  });

  it('refuses unknown tokens, the key mark and bad numbers', () => {
    expect(checkNumberFormat(format({ suffix: '{MM}' }))).toEqual([
      { field: 'suffix', code: 'INVALID' },
    ]);
    expect(checkNumberFormat(format({ prefix: 'A|B' }))).toEqual([
      { field: 'prefix', code: 'INVALID' },
    ]);
    expect(checkNumberFormat(format({ separator: '7' }))).toEqual([
      { field: 'separator', code: 'INVALID' },
    ]);
    expect(checkNumberFormat(format({ start: 0, length: 11 }))).toEqual([
      { field: 'length', code: 'INVALID' },
      { field: 'start', code: 'INVALID' },
    ]);
  });
});

describe('seriesClash (decision I3)', () => {
  const used = { prefixKey: 'XYZ', suffixKey: 'A', firstIssued: 1, lastIssued: 40 };

  it('refuses a new series that would issue a number already used', () => {
    expect(seriesClash({ prefixKey: 'XYZ', suffixKey: 'A', start: 1 }, [used])).toBe(true);
    expect(seriesClash({ prefixKey: 'XYZ', suffixKey: 'A', start: 40 }, [used])).toBe(true);
  });

  it('allows one that starts after the last number used', () => {
    expect(seriesClash({ prefixKey: 'XYZ', suffixKey: 'A', start: 41 }, [used])).toBe(false);
  });

  it('allows a different prefix or suffix', () => {
    expect(seriesClash({ prefixKey: 'XYZ', suffixKey: 'B', start: 1 }, [used])).toBe(false);
    expect(seriesClash({ prefixKey: 'ABC', suffixKey: 'A', start: 1 }, [used])).toBe(false);
  });

  it('ignores series that never issued a number', () => {
    const unused = { prefixKey: 'XYZ', suffixKey: 'A', firstIssued: 1, lastIssued: 0 };
    expect(seriesClash({ prefixKey: 'XYZ', suffixKey: 'A', start: 1 }, [unused])).toBe(false);
  });
});

describe('yearIn', () => {
  it('uses the shop time zone, not UTC', () => {
    // 31 Dec 2026 20:00 UTC is already 1 Jan 2027 in Karachi (UTC+5).
    const moment = new Date('2026-12-31T20:00:00Z');
    expect(yearIn('Asia/Karachi', moment)).toBe(2027);
    expect(yearIn('UTC', moment)).toBe(2026);
  });
});
