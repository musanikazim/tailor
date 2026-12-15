import { describe, expect, it } from 'vitest';
import { resolveLanguage, textDirection } from '../src/language.js';

describe('language (SHP-4, SHP-5)', () => {
  it('runs Urdu right to left and English left to right', () => {
    expect(textDirection('ur')).toBe('rtl');
    expect(textDirection('en')).toBe('ltr');
  });

  it('prefers the user choice, then the shop default', () => {
    expect(resolveLanguage('ur', 'en')).toBe('ur');
    expect(resolveLanguage(null, 'ur')).toBe('ur');
    expect(resolveLanguage(null, null)).toBe('en');
  });
});
