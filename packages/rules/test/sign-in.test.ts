import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCKOUT_POLICY, isLocked, recordFailedAttempt } from '../src/sign-in.js';

const now = new Date('2026-12-15T10:00:00Z');
const policy = DEFAULT_LOCKOUT_POLICY;

describe('lockout (ACC-2)', () => {
  it('uses five attempts and fifteen minutes by default', () => {
    expect(policy).toEqual({ maxFailedAttempts: 5, lockMinutes: 15 });
  });

  it('does not lock before the fifth failure', () => {
    const result = recordFailedAttempt({ failedAttempts: 3, lockedUntil: null }, policy, now);
    expect(result).toEqual({ failedAttempts: 4, lockedUntil: null });
  });

  it('locks for fifteen minutes on the fifth failure', () => {
    const result = recordFailedAttempt({ failedAttempts: 4, lockedUntil: null }, policy, now);
    expect(result.failedAttempts).toBe(5);
    expect(result.lockedUntil).toEqual(new Date('2026-12-15T10:15:00Z'));
  });

  it('refuses the sixth attempt while locked, even with the right password', () => {
    const lockedUntil = new Date('2026-12-15T10:15:00Z');
    expect(isLocked({ failedAttempts: 5, lockedUntil }, now)).toBe(true);
  });

  it('opens again once the lock has passed', () => {
    const lockedUntil = new Date('2026-12-15T09:59:59Z');
    expect(isLocked({ failedAttempts: 5, lockedUntil }, now)).toBe(false);
  });

  it('starts a fresh count after an expired lock', () => {
    const state = { failedAttempts: 5, lockedUntil: new Date('2026-12-15T09:00:00Z') };
    expect(recordFailedAttempt(state, policy, now)).toEqual({
      failedAttempts: 1,
      lockedUntil: null,
    });
  });
});
