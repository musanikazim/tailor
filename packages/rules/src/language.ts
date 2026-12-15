/** Screen and receipt languages (SHP-4 to SHP-6). */

export const LANGUAGES = ['en', 'ur'] as const;
export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = 'en';

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

/** Urdu runs right to left. */
export function textDirection(language: Language): 'ltr' | 'rtl' {
  return language === 'ur' ? 'rtl' : 'ltr';
}

/** A user's own choice wins over the shop default (SHP-5). */
export function resolveLanguage(
  userLanguage: Language | null | undefined,
  shopLanguage: Language | null | undefined,
): Language {
  return userLanguage ?? shopLanguage ?? DEFAULT_LANGUAGE;
}
