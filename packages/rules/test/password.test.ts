import { describe, expect, it } from 'vitest';
import { checkNewPassword, MIN_PASSWORD_LENGTH } from '../src/password.js';

describe('new password rules (ACC-3)', () => {
  it('accepts a long enough password', () => {
    expect(checkNewPassword('stitch-and-sew', { username: 'ali' })).toEqual([]);
  });

  it('refuses a short password', () => {
    expect(checkNewPassword('short', { username: 'ali' })).toContain('TOO_SHORT');
    expect(MIN_PASSWORD_LENGTH).toBe(8);
  });

  it('refuses the username as the password', () => {
    expect(checkNewPassword('counter01', { username: 'Counter01' })).toContain('SAME_AS_USERNAME');
  });

  it('refuses reusing the temporary password', () => {
    expect(
      checkNewPassword('temp-pass-123', { username: 'ali', currentPassword: 'temp-pass-123' }),
    ).toContain('SAME_AS_CURRENT');
  });
});
