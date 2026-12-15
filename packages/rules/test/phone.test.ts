import { describe, expect, it } from 'vitest';
import { normalizePhone, phoneSearchPrefix } from '../src/phone.js';

describe('normalizePhone', () => {
  it.each([
    ['0300 1234567', '+923001234567'],
    ['0300-1234567', '+923001234567'],
    ['+92 300 1234567', '+923001234567'],
    ['0092 300 1234567', '+923001234567'],
    ['923001234567', '+923001234567'],
    ['3001234567', '+923001234567'],
    ['+44 20 7946 0958', '+442079460958'],
  ])('%s is saved as %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it('refuses things that are not phone numbers', () => {
    expect(normalizePhone('12')).toBeNull();
    expect(normalizePhone('call me')).toBeNull();
    expect(normalizePhone('+1234567890123456')).toBeNull();
  });
});

describe('phoneSearchPrefix (CUS-2, CUS-5)', () => {
  it('matches with and without the country code', () => {
    expect(phoneSearchPrefix('0300 123')).toBe('+92300123');
    expect(phoneSearchPrefix('+92300123')).toBe('+92300123');
    expect(phoneSearchPrefix('92300123')).toBe('+92300123');
  });
  it('ignores input too short to be a phone search', () => {
    expect(phoneSearchPrefix('03')).toBeNull();
    expect(phoneSearchPrefix('Ali')).toBeNull();
  });
});
