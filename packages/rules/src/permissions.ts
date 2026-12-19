/**
 * Permission catalogue.
 *
 * This list is the single source of truth for permission keys. The API checks
 * these keys (never role names), the role screen is built from them, and the
 * OpenAPI contract documents the same keys under `x-permissions`.
 *
 * Naming: `<area>.<action>`, with a further dot for sub-actions such as
 * `orders.edit.details`. Keys are stored in the database, so a key must never be
 * renamed once released. Add a new key and migrate instead.
 *
 * "Give discount" from the BRD has no key of its own: a discount on a draft is
 * part of `orders.create`, and changing it after submission needs
 * `orders.edit.charges`.
 */

export type PermissionGroup =
  'customers' | 'orders' | 'work' | 'payments' | 'administration' | 'insight';

export interface PermissionDefinition {
  readonly key: string;
  readonly group: PermissionGroup;
  /** Each use is recorded in the audit log with old value, new value and reason. */
  readonly sensitive: boolean;
}

export const PERMISSIONS = [
  // Customers
  { key: 'customers.view', group: 'customers', sensitive: false },
  { key: 'customers.create', group: 'customers', sensitive: false },
  { key: 'customers.edit', group: 'customers', sensitive: false },
  { key: 'customers.merge', group: 'customers', sensitive: false },
  { key: 'customers.view_cnic', group: 'customers', sensitive: true },
  { key: 'customers.export', group: 'customers', sensitive: true },

  // Orders
  { key: 'orders.view', group: 'orders', sensitive: false },
  { key: 'orders.create', group: 'orders', sensitive: false },
  { key: 'orders.submit', group: 'orders', sensitive: false },
  { key: 'orders.edit.details', group: 'orders', sensitive: true },
  { key: 'orders.edit.measurements', group: 'orders', sensitive: true },
  { key: 'orders.edit.charges', group: 'orders', sensitive: true },
  { key: 'orders.cancel', group: 'orders', sensitive: true },
  { key: 'orders.delete', group: 'orders', sensitive: true },

  // Work
  { key: 'work.view_assigned', group: 'work', sensitive: false },
  { key: 'work.view_all', group: 'work', sensitive: false },
  { key: 'work.update_status', group: 'work', sensitive: false },
  { key: 'work.assign', group: 'work', sensitive: false },
  { key: 'work.alter', group: 'work', sensitive: false },
  // Undo last step (decision C1). Sensitive: each use is audited with its reason.
  { key: 'work.undo', group: 'work', sensitive: true },

  // Payments
  { key: 'payments.view', group: 'payments', sensitive: false },
  { key: 'payments.record', group: 'payments', sensitive: false },
  { key: 'payments.refund', group: 'payments', sensitive: true },
  { key: 'payments.reverse', group: 'payments', sensitive: true },
  { key: 'payments.deliver_with_balance', group: 'payments', sensitive: true },

  // Administration
  { key: 'wages.manage', group: 'administration', sensitive: true },
  { key: 'wages.view_own', group: 'insight', sensitive: false },
  { key: 'users.manage', group: 'administration', sensitive: false },
  { key: 'roles.manage', group: 'administration', sensitive: false },
  { key: 'settings.manage', group: 'administration', sensitive: false },
  { key: 'branches.manage', group: 'administration', sensitive: false },
  { key: 'forms.view', group: 'administration', sensitive: false },
  { key: 'forms.manage', group: 'administration', sensitive: false },
  { key: 'messages.manage', group: 'administration', sensitive: false },
  { key: 'integrations.manage', group: 'administration', sensitive: false },

  // Insight
  { key: 'dashboard.view', group: 'insight', sensitive: false },
  { key: 'reports.view', group: 'insight', sensitive: false },
  { key: 'reports.export', group: 'insight', sensitive: false },
  { key: 'audit.view', group: 'insight', sensitive: false },
] as const satisfies readonly PermissionDefinition[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map((p) => p.key);

const KEY_SET: ReadonlySet<string> = new Set(PERMISSION_KEYS);
const GROUP_BY_KEY = new Map<string, PermissionGroup>(PERMISSIONS.map((p) => [p.key, p.group]));

export function isPermissionKey(value: string): value is PermissionKey {
  return KEY_SET.has(value);
}

/**
 * Operational permissions are everything outside the administration group.
 * A Super Admin starts without them (ACC-9), and gaining one notifies the
 * Owner (ACC-10).
 */
export function isOperationalPermission(key: string): boolean {
  const group = GROUP_BY_KEY.get(key);
  return group !== undefined && group !== 'administration';
}

/**
 * The permission that marks a user as a shop administrator. The last active
 * user holding it cannot be removed, blocked or stripped of it (ACC-11).
 */
export const SUPER_ADMIN_PERMISSION: PermissionKey = 'users.manage';

/**
 * The permission that marks a user as the Owner for notifications. Users with
 * it are told when a Super Admin gains operational access (ACC-10).
 */
export const OWNER_NOTICE_PERMISSION: PermissionKey = 'audit.view';

/**
 * Combines the permissions of all roles a user holds with permissions granted
 * to the user directly (ACC-6). Unknown keys are dropped, so a key removed from
 * the catalogue stops working at once. The result is sorted for stable output.
 */
export function combinePermissions(
  rolePermissions: ReadonlyArray<ReadonlyArray<string>>,
  directPermissions: ReadonlyArray<string>,
): PermissionKey[] {
  const combined = new Set<PermissionKey>();
  for (const key of [...rolePermissions.flat(), ...directPermissions]) {
    if (isPermissionKey(key)) combined.add(key);
  }
  return [...combined].sort();
}

export interface StarterRole {
  /** Stable key used by the seed and by tests. Shops may rename the role. */
  readonly key: string;
  readonly nameEn: string;
  readonly nameUr: string;
  readonly permissions: readonly PermissionKey[];
}

/**
 * Starter roles copied into every new shop. They are editable templates, taken
 * from the starter role table in the Proposal. Points marked in docs/progress.md
 * still need confirmation before the steps that use them.
 */
export const STARTER_ROLES: readonly StarterRole[] = [
  {
    key: 'super_admin',
    nameEn: 'Super Admin',
    nameUr: 'سپر ایڈمن',
    permissions: [
      'wages.manage',
      'users.manage',
      'roles.manage',
      'settings.manage',
      'branches.manage',
      'messages.manage',
      'integrations.manage',
      'forms.view',
      'forms.manage',
    ],
  },
  {
    key: 'it_admin',
    nameEn: 'IT Admin',
    nameUr: 'آئی ٹی ایڈمن',
    permissions: ['settings.manage', 'messages.manage', 'integrations.manage'],
  },
  {
    key: 'owner',
    nameEn: 'Owner',
    nameUr: 'مالک',
    permissions: [
      'forms.view',
      'forms.manage',
      'customers.view',
      'customers.create',
      'customers.edit',
      'customers.merge',
      'customers.view_cnic',
      'customers.export',
      'orders.view',
      'orders.create',
      'orders.submit',
      'orders.edit.details',
      'orders.edit.measurements',
      'orders.edit.charges',
      'orders.cancel',
      'orders.delete',
      'work.view_all',
      'work.update_status',
      'work.assign',
      'work.alter',
      'work.undo',
      'payments.view',
      'payments.record',
      'payments.refund',
      'payments.reverse',
      'payments.deliver_with_balance',
      'dashboard.view',
      'reports.view',
      'reports.export',
      'wages.manage',
      'audit.view',
    ],
  },
  {
    key: 'counter_staff',
    nameEn: 'Counter staff',
    nameUr: 'کاؤنٹر عملہ',
    permissions: [
      'forms.view',
      'customers.view',
      'customers.create',
      'customers.edit',
      'orders.view',
      'orders.create',
      'orders.submit',
      'work.view_assigned',
      'work.update_status',
      // Customers bring garments back to the counter (shop owner, 15 Dec 2026).
      'work.alter',
      'payments.view',
      'payments.record',
      'payments.deliver_with_balance',
    ],
  },
  {
    key: 'tailor',
    nameEn: 'Tailor',
    nameUr: 'درزی',
    permissions: ['work.view_assigned', 'work.update_status'],
  },
  {
    key: 'delivery',
    nameEn: 'Delivery staff',
    nameUr: 'ڈیلیوری عملہ',
    permissions: [
      'work.view_assigned',
      'work.update_status',
      'payments.view',
      'payments.record',
      'payments.deliver_with_balance',
    ],
  },
];
