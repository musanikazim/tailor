/**
 * Business settings held in the shops.settings column. Columns of their own
 * (name, currency, time zone, language, unit, logo) are not repeated here.
 */
import { DEFAULT_LOCKOUT_POLICY, type LockoutPolicy } from './sign-in.js';
import { isLanguage, type Language } from './language.js';

export const DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export interface ShopSettingsJson {
  dateFormat: DateFormat;
  receiptFooter: string;
  customerReceiptLanguage: Language;
  tailorReceiptLanguage: Language;
  /** ACC-4: off by default. When on, every user signs in with an authenticator code. */
  twoStepRequired: boolean;
  lockout: LockoutPolicy;
}

export const DEFAULT_SHOP_SETTINGS: ShopSettingsJson = {
  dateFormat: 'DD/MM/YYYY',
  receiptFooter: '',
  customerReceiptLanguage: 'en',
  tailorReceiptLanguage: 'en',
  twoStepRequired: false,
  lockout: DEFAULT_LOCKOUT_POLICY,
};

/** Reads the stored JSON, using the default for anything missing or invalid. */
export function readShopSettings(stored: unknown): ShopSettingsJson {
  const raw = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  const lockout = (
    typeof raw.lockout === 'object' && raw.lockout !== null ? raw.lockout : {}
  ) as Record<string, unknown>;
  const d = DEFAULT_SHOP_SETTINGS;

  return {
    dateFormat: (DATE_FORMATS as readonly unknown[]).includes(raw.dateFormat)
      ? (raw.dateFormat as DateFormat)
      : d.dateFormat,
    receiptFooter: typeof raw.receiptFooter === 'string' ? raw.receiptFooter : d.receiptFooter,
    customerReceiptLanguage: isLanguage(raw.customerReceiptLanguage)
      ? raw.customerReceiptLanguage
      : d.customerReceiptLanguage,
    tailorReceiptLanguage: isLanguage(raw.tailorReceiptLanguage)
      ? raw.tailorReceiptLanguage
      : d.tailorReceiptLanguage,
    twoStepRequired:
      typeof raw.twoStepRequired === 'boolean' ? raw.twoStepRequired : d.twoStepRequired,
    lockout: {
      maxFailedAttempts: Number.isInteger(lockout.maxFailedAttempts)
        ? (lockout.maxFailedAttempts as number)
        : d.lockout.maxFailedAttempts,
      lockMinutes: Number.isInteger(lockout.lockMinutes)
        ? (lockout.lockMinutes as number)
        : d.lockout.lockMinutes,
    },
  };
}
