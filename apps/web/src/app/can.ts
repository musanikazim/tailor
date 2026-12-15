import type { Me } from '@tailor/contract';
import type { PermissionKey } from '@tailor/rules';

/** True when the user holds at least one of the permissions. */
export function can(me: Me | undefined, ...keys: PermissionKey[]): boolean {
  if (!me) return false;
  return keys.some((key) => me.permissions.includes(key));
}
