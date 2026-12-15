import { describe, expect, it } from 'vitest';
import { checkLimits, formatMeasurement, parseMeasurement } from '../src/measurement.js';

describe('parseMeasurement in inches (FRM-6)', () => {
  it.each([
    ['40', '40'],
    ['40.25', '40.25'],
    ['40¼', '40.25'],
    ['40 ¼', '40.25'],
    ['40 1/4', '40.25'],
    ['40-1/4', '40.25'],
    ['40½', '40.5'],
    ['40 3/4', '40.75'],
    ['40.50', '40.5'],
    [' 7.0 ', '7'],
    ['¾', '0.75'],
  ])('%s is saved as %s', (input, value) => {
    expect(parseMeasurement(input, 'inch')).toEqual({ ok: true, value });
  });

  it('40¼ and 40.25 save as the same value', () => {
    expect(parseMeasurement('40¼', 'inch')).toEqual(parseMeasurement('40.25', 'inch'));
  });

  it.each([
    ['40.3', 'NOT_QUARTER_STEP'],
    ['40 1/3', 'NOT_QUARTER_STEP'],
    ['abc', 'NOT_A_NUMBER'],
    ['', 'NOT_A_NUMBER'],
    ['-4', 'NOT_A_NUMBER'],
    ['0', 'OUT_OF_RANGE'],
    ['1000', 'OUT_OF_RANGE'],
  ])('%s is refused with %s', (input, error) => {
    expect(parseMeasurement(input, 'inch')).toEqual({ ok: false, error });
  });
});

describe('parseMeasurement in centimetres', () => {
  it('accepts one decimal place', () => {
    expect(parseMeasurement('102.5', 'cm')).toEqual({ ok: true, value: '102.5' });
    expect(parseMeasurement('102', 'cm')).toEqual({ ok: true, value: '102' });
  });
  it('refuses fractions and more decimals', () => {
    expect(parseMeasurement('102 1/2', 'cm')).toEqual({ ok: false, error: 'NOT_A_NUMBER' });
    expect(parseMeasurement('102.25', 'cm')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
  });
});

describe('formatMeasurement', () => {
  it('shows inches with fraction signs', () => {
    expect(formatMeasurement('40.25', 'inch')).toBe('40¼');
    expect(formatMeasurement('40.5', 'inch')).toBe('40½');
    expect(formatMeasurement('40.75', 'inch')).toBe('40¾');
    expect(formatMeasurement('40', 'inch')).toBe('40');
  });
  it('shows centimetres as numbers', () => {
    expect(formatMeasurement('102.5', 'cm')).toBe('102.5');
  });
  it('converts for display only', () => {
    expect(formatMeasurement('10', 'inch', 'cm')).toBe('25.4');
    expect(formatMeasurement('25.4', 'cm', 'inch')).toBe('10');
    // Rounded to the nearest quarter inch.
    expect(formatMeasurement('100', 'cm', 'inch')).toBe('39¼');
  });
});

describe('checkLimits (FRM-7)', () => {
  const field = { unit: 'inch' as const, min: '10', max: '60' };
  it('warns below and above the limits', () => {
    expect(checkLimits('9.75', 'inch', field)).toBe('BELOW_MIN');
    expect(checkLimits('60.25', 'inch', field)).toBe('ABOVE_MAX');
    expect(checkLimits('40', 'inch', field)).toBeNull();
  });
  it('compares values typed in another unit', () => {
    expect(checkLimits('20', 'cm', field)).toBe('BELOW_MIN');
    expect(checkLimits('100', 'cm', field)).toBeNull();
  });
  it('has no warning when no limits are set', () => {
    expect(checkLimits('400', 'inch', { unit: 'inch', min: null, max: null })).toBeNull();
  });
});
