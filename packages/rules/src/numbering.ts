/**
 * Receipt numbers (BRD NUM-1 to NUM-7, TSD "Receipt numbers").
 *
 * A branch has one active number series. The number itself is issued inside a
 * database lock; these functions only format and compare numbers.
 *
 * Decided by the shop owner (I3):
 * - Saving a format that could issue a number already used is refused.
 * - A yearly restart needs a suffix that can change each year: letters
 *   (A, B, ... Z, AA) or a year token ({YYYY} or {YY}).
 * - Prefixes and suffixes are compared without letter case, and an empty
 *   prefix counts as a value of its own.
 */

export interface NumberFormat {
  prefix: string;
  /** Printed between the parts. Not part of the comparison key (NUM-6). */
  separator: string;
  /** Digits to pad the number to. A longer number is printed in full (NUM-7). */
  length: number;
  start: number;
  /** Letters, plain text, or text holding {YYYY} or {YY}. */
  suffix: string;
  yearlyRestart: boolean;
}

/** The mark that joins the parts of a receipt key. It may not appear in a prefix or suffix. */
const KEY_MARK = '|';
const YEAR_TOKEN = /\{YYYY\}|\{YY\}/g;
const LETTERS = /^[A-Za-z]+$/;
const ALLOWED_SEPARATORS = ['', '/', '-', '.', ' ', '_'];
/** Text a prefix or suffix may hold once the year tokens are taken out. */
const PART_TEXT = /^[\p{L}\p{N} .\-_/]*$/u;

/** "XYZ", "/", 3, "A" and number 1 give "XYZ/001/A". Empty parts are left out. */
export function formatReceiptNo(format: NumberFormat, number: number, suffixValue: string): string {
  const digits = String(number).padStart(format.length, '0');
  return [format.prefix.trim(), digits, suffixValue.trim()]
    .filter((part) => part !== '')
    .join(format.separator);
}

/** One part of a receipt key: trimmed and in upper case. */
export function keyPart(text: string): string {
  return text.trim().toUpperCase();
}

/**
 * The value kept unique in the shop. It ignores the separator, leading zeros
 * and letter case, so XYZ-001-A and xyz/1/a are the same receipt (NUM-6).
 */
export function receiptKey(prefix: string, number: number, suffixValue: string): string {
  return [keyPart(prefix), String(number), keyPart(suffixValue)].join(KEY_MARK);
}

/** A -> B, Z -> AA, AZ -> BA (NUM-7). Always upper case. */
export function nextLetters(letters: string): string {
  const chars = letters.toUpperCase().split('');
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== 'Z') {
      chars[i] = String.fromCharCode(chars[i]!.charCodeAt(0) + 1);
      return chars.join('');
    }
    chars[i] = 'A';
  }
  return 'A' + chars.join('');
}

/** Fills {YYYY} and {YY} with the given year. Other text is kept. */
export function resolveSuffix(template: string, year: number): string {
  return template.replace(YEAR_TOKEN, (token) =>
    token === '{YYYY}' ? String(year) : String(year % 100).padStart(2, '0'),
  );
}

export function hasYearToken(template: string): boolean {
  return new RegExp(YEAR_TOKEN.source).test(template);
}

/**
 * The suffix of the series opened by a yearly restart (NUM-4): the next
 * letters, or the template filled with the new year.
 */
export function restartedSuffix(format: NumberFormat, currentValue: string, year: number): string {
  return hasYearToken(format.suffix)
    ? resolveSuffix(format.suffix, year)
    : nextLetters(currentValue);
}

export interface FormatProblem {
  field: keyof NumberFormat;
  code: 'INVALID' | 'RESTART_NEEDS_LETTERS_OR_YEAR' | 'YEAR_TOKEN_NEEDS_RESTART';
}

/** Checks a format typed on the settings screen. Returns an empty list when it is fine. */
export function checkNumberFormat(format: NumberFormat): FormatProblem[] {
  const problems: FormatProblem[] = [];
  const validPart = (text: string) =>
    text.length <= 20 && !text.includes(KEY_MARK) && PART_TEXT.test(text.replace(YEAR_TOKEN, ''));

  if (!validPart(format.prefix) || hasYearToken(format.prefix)) {
    problems.push({ field: 'prefix', code: 'INVALID' });
  }
  if (!ALLOWED_SEPARATORS.includes(format.separator)) {
    problems.push({ field: 'separator', code: 'INVALID' });
  }
  if (!Number.isInteger(format.length) || format.length < 1 || format.length > 10) {
    problems.push({ field: 'length', code: 'INVALID' });
  }
  if (!Number.isInteger(format.start) || format.start < 1 || format.start > 999_999_999) {
    problems.push({ field: 'start', code: 'INVALID' });
  }
  if (!validPart(format.suffix) || format.suffix.replace(YEAR_TOKEN, '').includes('{')) {
    problems.push({ field: 'suffix', code: 'INVALID' });
  } else if (format.yearlyRestart) {
    if (!LETTERS.test(format.suffix.trim()) && !hasYearToken(format.suffix)) {
      problems.push({ field: 'yearlyRestart', code: 'RESTART_NEEDS_LETTERS_OR_YEAR' });
    }
  } else if (hasYearToken(format.suffix)) {
    problems.push({ field: 'suffix', code: 'YEAR_TOKEN_NEEDS_RESTART' });
  }
  return problems;
}

/** The numbers a series has already issued, by comparison key. */
export interface IssuedRange {
  prefixKey: string;
  suffixKey: string;
  firstIssued: number;
  /** Below firstIssued when nothing was issued. */
  lastIssued: number;
}

/**
 * True when a series starting at `start` would issue a key that already
 * exists, which would make every Submit fail at the counter (I3).
 */
export function seriesClash(
  candidate: { prefixKey: string; suffixKey: string; start: number },
  used: IssuedRange[],
): boolean {
  return used.some(
    (range) =>
      range.prefixKey === candidate.prefixKey &&
      range.suffixKey === candidate.suffixKey &&
      range.lastIssued >= range.firstIssued &&
      range.lastIssued >= candidate.start,
  );
}

/** The calendar year at `moment` in the shop's time zone. */
export function yearIn(timezone: string, moment: Date = new Date()): number {
  const year = new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric' }).format(
    moment,
  );
  return Number(year);
}
