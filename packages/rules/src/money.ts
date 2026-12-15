/**
 * Money (TSD "Conventions": amounts are sent as text such as "1500.00").
 *
 * Amounts are never floating-point numbers. Inside the rules they are whole
 * paisa (hundredths) held in a bigint, and the database keeps numeric(12,2).
 */

/** Up to ten digits before the point and two after, which fits numeric(12,2). */
const MONEY_PATTERN = /^(\d{1,10})(?:\.(\d{1,2}))?$/;

/** "1500.5" -> 150050n. Returns null for anything that is not a plain amount. */
export function parseMoney(text: string): bigint | null {
  const match = MONEY_PATTERN.exec(text.trim());
  if (!match) return null;
  const [, whole, fraction = ''] = match;
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'));
}

/** 150050n -> "1500.50". A negative amount keeps its sign. */
export function formatMoney(amount: bigint): string {
  const sign = amount < 0n ? '-' : '';
  const absolute = amount < 0n ? -amount : amount;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}

/** Sum of a list of amounts. */
export function sumMoney(amounts: Iterable<bigint>): bigint {
  let total = 0n;
  for (const amount of amounts) total += amount;
  return total;
}
