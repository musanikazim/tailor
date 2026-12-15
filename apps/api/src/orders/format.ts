/**
 * Small conversions between database columns and API values, shared by the
 * order and work views.
 */
import type { FormValues } from '@tailor/contract';
import type { Prisma } from '@tailor/database';

/** Amounts in the database are numeric(12,2). Prisma gives Decimal; read it as text. */
export function paisa(amount: Prisma.Decimal | { toFixed(digits: number): string }): bigint {
  const [whole, fraction] = amount.toFixed(2).split('.');
  const sign = whole!.startsWith('-') ? -1n : 1n;
  return sign * (BigInt(whole!.replace('-', '')) * 100n + BigInt(fraction!));
}

/** A date column as YYYY-MM-DD. */
export function dateText(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** "2027-01-15" as a date column value. */
export function dateValue(text: string | null | undefined): Date | null | undefined {
  if (text === undefined) return undefined;
  return text === null ? null : new Date(`${text}T00:00:00.000Z`);
}

/** The values of a line, as sent and received by the API. */
export function lineValues(line: { measurements: unknown; choices: unknown }): FormValues {
  return {
    ...(line.measurements as FormValues),
    ...(line.choices as FormValues),
  };
}
