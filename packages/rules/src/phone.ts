/**
 * Phone numbers are saved in international format (+923001234567), so one
 * number typed as "0300 1234567" or "+92 300 1234567" always matches (CUS-5).
 */

/** Pakistan. Numbers typed without a country code get this one. */
export const DEFAULT_COUNTRY_CODE = '92';

/** Digits after the "+" in an international number: at most 15 (E.164), at least 8. */
const MIN_DIGITS = 8;
const MAX_DIGITS = 15;

/** Turns what staff typed into digits with the country code, or null. */
function toInternationalDigits(input: string, countryCode: string): string | null {
  const trimmed = input.trim();
  if (!/^[+\d\s\-().]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) return digits;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return countryCode + digits.slice(1);
  // "923001234567" already has the code; "3001234567" does not.
  if (digits.startsWith(countryCode) && digits.length > 10) return digits;
  return countryCode + digits;
}

/** The saved form of a phone number, or null when it is not a phone number. */
export function normalizePhone(input: string, countryCode = DEFAULT_COUNTRY_CODE): string | null {
  const digits = toInternationalDigits(input, countryCode);
  if (!digits || digits.length < MIN_DIGITS || digits.length > MAX_DIGITS) return null;
  return `+${digits}`;
}

/**
 * The start of a saved number matching what has been typed so far, for search
 * as you type (CUS-2). Null for text that is not the start of a phone number.
 */
export function phoneSearchPrefix(
  input: string,
  countryCode = DEFAULT_COUNTRY_CODE,
): string | null {
  const typed = input.replace(/\D/g, '');
  if (typed.length < 4) return null;
  // A partial number cannot be told apart by length, so "92..." counts as having the code.
  const trimmed = input.trim();
  let digits: string | null;
  if (!/^[+\d\s\-().]+$/.test(trimmed)) digits = null;
  else if (trimmed.startsWith('+')) digits = typed;
  else if (typed.startsWith('00')) digits = typed.slice(2);
  else if (typed.startsWith('0')) digits = countryCode + typed.slice(1);
  else if (typed.startsWith(countryCode)) digits = typed;
  else digits = countryCode + typed;
  return digits ? `+${digits}` : null;
}
