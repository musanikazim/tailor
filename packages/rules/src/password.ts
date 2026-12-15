/**
 * Rules for a new password chosen by a user (ACC-3).
 *
 * Kept deliberately simple: length matters more than character mixes. The
 * minimum is a constant here so it can be moved to shop settings later.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export type PasswordProblem = 'TOO_SHORT' | 'TOO_LONG' | 'SAME_AS_USERNAME' | 'SAME_AS_CURRENT';

export function checkNewPassword(
  password: string,
  context: { username: string; currentPassword?: string },
): PasswordProblem[] {
  const problems: PasswordProblem[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) problems.push('TOO_SHORT');
  if (password.length > MAX_PASSWORD_LENGTH) problems.push('TOO_LONG');
  if (password.toLowerCase() === context.username.toLowerCase()) problems.push('SAME_AS_USERNAME');
  if (context.currentPassword !== undefined && password === context.currentPassword) {
    problems.push('SAME_AS_CURRENT');
  }
  return problems;
}
