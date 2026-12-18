import type { PermissionKey } from '@tailor/rules';

/**
 * A caller inside one shop, as checked by AuthGuard on every request: a
 * signed-in user, or an outside system using an API client (step 6).
 */
export interface ShopPrincipal {
  kind: 'shop';
  shopId: string;
  /**
   * The user, or for an outside system the API client's ID. It is recorded as
   * the actor in the audit log and on records the caller creates.
   */
  userId: string;
  username: string;
  permissions: ReadonlySet<PermissionKey>;
  allBranches: boolean;
  /** Branch IDs the user works in. Ignored when allBranches is true. */
  branchIds: readonly string[];
  /** Roles the user holds. A stage's Unassigned queue is shown to its default role. */
  roleIds: readonly string[];
  /** Starter roles opt into the shared queues even after a stage is reconfigured. */
  starterKeys?: readonly string[];
  /** Set when the caller is an outside system rather than a user. */
  client?: { id: string; name: string; scopes: readonly string[] };
}

/** A signed-in Fintizan Platform Admin. Has no access to any shop's data. */
export interface PlatformPrincipal {
  kind: 'platform';
  adminId: string;
  username: string;
}

export type Principal = ShopPrincipal | PlatformPrincipal;

/** The account ID stored in sign-in tokens. Holds only IDs, never permissions. */
export function accountIdFor(
  principal:
    { kind: 'shop'; shopId: string; userId: string } | { kind: 'platform'; adminId: string },
): string {
  return principal.kind === 'shop'
    ? `shop:${principal.shopId}:${principal.userId}`
    : `platform:${principal.adminId}`;
}

export type ParsedAccountId =
  { kind: 'shop'; shopId: string; userId: string } | { kind: 'platform'; adminId: string };

export function parseAccountId(accountId: string): ParsedAccountId | null {
  const parts = accountId.split(':');
  if (parts[0] === 'shop' && parts.length === 3) {
    return { kind: 'shop', shopId: parts[1]!, userId: parts[2]! };
  }
  if (parts[0] === 'platform' && parts.length === 2) {
    return { kind: 'platform', adminId: parts[1]! };
  }
  return null;
}
