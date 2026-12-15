import { describe, expect, it } from 'vitest';
import { maskCnic, normalizeCnic } from '../src/cnic.js';

describe('normalizeCnic', () => {
  it('stores Pakistani CNICs in the standard layout', () => {
    expect(normalizeCnic('4210112345671')).toBe('42101-1234567-1');
    expect(normalizeCnic('42101-1234567-1')).toBe('42101-1234567-1');
    expect(normalizeCnic(' 42101 1234567 1 ')).toBe('42101-1234567-1');
  });
  it('accepts other national ID numbers as letters and digits', () => {
    expect(normalizeCnic('ab-123456')).toBe('AB123456');
  });
  it('refuses values that are too short or have other characters', () => {
    expect(normalizeCnic('123')).toBeNull();
    expect(normalizeCnic('42101#1234567')).toBeNull();
  });
});

describe('maskCnic', () => {
  it('shows only the last four characters', () => {
    expect(maskCnic('42101-1234567-1')).toBe('•••••-••••567-1');
    expect(maskCnic('AB123456')).toBe('••••3456');
  });
});
