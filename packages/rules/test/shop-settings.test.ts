import { describe, expect, it } from 'vitest';
import { DEFAULT_SHOP_SETTINGS, formatDate, readShopSettings } from '../src/shop-settings.js';

describe('shop settings', () => {
  it('starts with two-step sign-in off (ACC-4)', () => {
    expect(DEFAULT_SHOP_SETTINGS.twoStepRequired).toBe(false);
  });

  it('fills in defaults for a shop that saved nothing', () => {
    expect(readShopSettings({})).toEqual(DEFAULT_SHOP_SETTINGS);
    expect(readShopSettings(null)).toEqual(DEFAULT_SHOP_SETTINGS);
  });

  it('keeps saved values and ignores unknown keys', () => {
    const settings = readShopSettings({
      receiptFooter: 'Thank you',
      unknown: 1,
      lockout: { maxFailedAttempts: 6 },
    });
    expect(settings.receiptFooter).toBe('Thank you');
    expect(settings.lockout).toEqual({ maxFailedAttempts: 6, lockMinutes: 15 });
    expect(settings).not.toHaveProperty('unknown');
  });

  it('prints receipts in English by default, set separately per receipt (SHP-6)', () => {
    expect(DEFAULT_SHOP_SETTINGS.customerReceiptLanguage).toBe('en');
    expect(DEFAULT_SHOP_SETTINGS.tailorReceiptLanguage).toBe('en');
  });
});

describe('customer fields setting', () => {
  it('defaults to none and drops malformed entries', () => {
    expect(readShopSettings({}).customerFields).toEqual([]);
    const stored = {
      customerFields: [{ key: 'tribe', labelEn: 'Tribe', labelUr: null }, { key: 3 }],
    };
    expect(readShopSettings(stored).customerFields).toEqual([
      { key: 'tribe', labelEn: 'Tribe', labelUr: null },
    ]);
  });
});

describe('formatDate', () => {
  it('writes a date in each shop format', () => {
    expect(formatDate('2027-01-15', 'DD/MM/YYYY')).toBe('15/01/2027');
    expect(formatDate('2027-01-15', 'MM/DD/YYYY')).toBe('01/15/2027');
    expect(formatDate('2027-01-15', 'YYYY-MM-DD')).toBe('2027-01-15');
  });
});
