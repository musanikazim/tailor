/**
 * Measurements (FRM-6, FRM-7).
 *
 * Inches are kept in quarter steps and centimetres to one decimal place. Values
 * are handled as whole numbers of quarters (inches) or tenths (centimetres),
 * so 40¼ and 40.25 always give exactly the same saved text, "40.25".
 */

export const MEASUREMENT_UNITS = ['inch', 'cm'] as const;
export type MeasurementUnit = (typeof MEASUREMENT_UNITS)[number];

export type MeasurementError =
  'NOT_A_NUMBER' | 'NOT_QUARTER_STEP' | 'TOO_MANY_DECIMALS' | 'OUT_OF_RANGE';
export type ParsedMeasurement =
  { ok: true; value: string } | { ok: false; error: MeasurementError };

/** Anything at or above this is a typing mistake, in either unit. */
const MAX_VALUE = 1000;

const FRACTION_SIGNS: Record<string, number> = { '¼': 1, '½': 2, '¾': 3 };
const QUARTER_SIGNS = ['', '¼', '½', '¾'];

/**
 * Reads what staff typed: "40", "40.25", "40¼", "40 1/4" or "40-1/4".
 * Returns the saved form: a plain decimal without trailing zeros.
 */
export function parseMeasurement(input: string, unit: MeasurementUnit): ParsedMeasurement {
  const text = input.trim();
  return unit === 'inch' ? parseInches(text) : parseCentimetres(text);
}

function parseInches(text: string): ParsedMeasurement {
  // Whole number, then an optional fraction sign or "n/d".
  const match = /^(\d+)?(?:[\s-]*(?:([¼½¾])|(\d+)\/(\d+)))?$|^(\d*)\.(\d+)$/.exec(text);
  if (!text || !match) return { ok: false, error: 'NOT_A_NUMBER' };

  let quarters: number;
  if (match[5] !== undefined || match[6] !== undefined) {
    // Decimal: only .0, .25, .5 and .75 are quarter steps.
    const whole = Number(match[5] || '0');
    const fraction = Number(`0.${match[6]}`);
    if (!Number.isInteger(fraction * 4)) return { ok: false, error: 'NOT_QUARTER_STEP' };
    quarters = whole * 4 + fraction * 4;
  } else {
    const whole = Number(match[1] ?? '0');
    let part = 0;
    if (match[2]) part = FRACTION_SIGNS[match[2]]!;
    if (match[3]) {
      const numerator = Number(match[3]);
      const denominator = Number(match[4]);
      if (denominator === 0) return { ok: false, error: 'NOT_A_NUMBER' };
      if ((numerator * 4) % denominator !== 0) return { ok: false, error: 'NOT_QUARTER_STEP' };
      part = (numerator * 4) / denominator;
    }
    if (match[1] === undefined && !match[2] && !match[3])
      return { ok: false, error: 'NOT_A_NUMBER' };
    quarters = whole * 4 + part;
  }
  if (quarters <= 0 || quarters >= MAX_VALUE * 4) return { ok: false, error: 'OUT_OF_RANGE' };
  return { ok: true, value: fromSteps(quarters, 4) };
}

function parseCentimetres(text: string): ParsedMeasurement {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return { ok: false, error: 'NOT_A_NUMBER' };
  const decimals = (match[2] ?? '').replace(/0+$/, '');
  if (decimals.length > 1) return { ok: false, error: 'TOO_MANY_DECIMALS' };
  const tenths = Number(match[1]) * 10 + Number(decimals || '0');
  if (tenths <= 0 || tenths >= MAX_VALUE * 10) return { ok: false, error: 'OUT_OF_RANGE' };
  return { ok: true, value: fromSteps(tenths, 10) };
}

/** Turns a whole number of steps into decimal text, e.g. 161 quarters -> "40.25". */
function fromSteps(steps: number, perUnit: number): string {
  const whole = Math.floor(steps / perUnit);
  const rest = steps % perUnit;
  if (rest === 0) return String(whole);
  const decimals = perUnit === 4 ? ['', '25', '5', '75'][rest]! : String(rest);
  return `${whole}.${decimals}`;
}

/** Converts a saved value to inches or centimetres as a number, for display and limit checks. */
function toNumber(value: string, from: MeasurementUnit, to: MeasurementUnit): number {
  const n = Number(value);
  if (from === to) return n;
  return from === 'inch' ? n * 2.54 : n / 2.54;
}

/**
 * Text to show. Switching units changes only the display, never the saved
 * value. Inches show fraction signs and are rounded to the nearest quarter.
 */
export function formatMeasurement(
  value: string,
  unit: MeasurementUnit,
  showIn: MeasurementUnit = unit,
): string {
  const n = toNumber(value, unit, showIn);
  if (showIn === 'cm') return String(Math.round(n * 10) / 10);
  const quarters = Math.round(n * 4);
  const whole = Math.floor(quarters / 4);
  const sign = QUARTER_SIGNS[quarters % 4]!;
  return whole === 0 && sign ? sign : `${whole}${sign}`;
}

export interface MeasurementLimits {
  /** Unit the limits are written in. */
  unit: MeasurementUnit | null;
  min: string | null;
  max: string | null;
}

/** Warning for a value outside the field's limits (FRM-7). Staff may confirm and continue. */
export function checkLimits(
  value: string,
  unit: MeasurementUnit,
  limits: MeasurementLimits,
): 'BELOW_MIN' | 'ABOVE_MAX' | null {
  const n = toNumber(value, unit, limits.unit ?? unit);
  if (limits.min !== null && n < Number(limits.min)) return 'BELOW_MIN';
  if (limits.max !== null && n > Number(limits.max)) return 'ABOVE_MAX';
  return null;
}
