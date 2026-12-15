/**
 * Sign-in lockout rules (ACC-2).
 *
 * The numbers are business settings held per shop. These defaults are used
 * when a shop has not changed them.
 */

export interface LockoutPolicy {
  readonly maxFailedAttempts: number;
  readonly lockMinutes: number;
}

export const DEFAULT_LOCKOUT_POLICY: LockoutPolicy = { maxFailedAttempts: 5, lockMinutes: 15 };

export interface LockoutState {
  readonly failedAttempts: number;
  readonly lockedUntil: Date | null;
}

/** True while the account is locked. A locked account refuses even the right password. */
export function isLocked(state: LockoutState, now: Date): boolean {
  return state.lockedUntil !== null && state.lockedUntil.getTime() > now.getTime();
}

/**
 * Returns the new state after a wrong password. Reaching the limit locks the
 * account. Failures counted before an expired lock are forgotten, so the user
 * gets the full number of attempts again.
 */
export function recordFailedAttempt(
  state: LockoutState,
  policy: LockoutPolicy,
  now: Date,
): LockoutState {
  const lockHasExpired = state.lockedUntil !== null && !isLocked(state, now);
  const failedAttempts = (lockHasExpired ? 0 : state.failedAttempts) + 1;

  if (failedAttempts >= policy.maxFailedAttempts) {
    const lockedUntil = new Date(now.getTime() + policy.lockMinutes * 60_000);
    return { failedAttempts, lockedUntil };
  }
  return { failedAttempts, lockedUntil: null };
}

/** State after a successful sign-in or an unlock by the Super Admin. */
export const CLEARED_LOCKOUT: LockoutState = { failedAttempts: 0, lockedUntil: null };
