import type { Me } from '@tailor/contract';
import type { PermissionKey } from '@tailor/rules';
import { can } from './can';

export interface MenuItem {
  path: string;
  /** Key under "menu" in the text files. */
  label: string;
  /** Shown when the user holds any of these. Empty means everyone. */
  permissions: PermissionKey[];
  /** Also required, all of them, on top of one of `permissions`. */
  alsoNeeds?: PermissionKey[];
  /** Built in a later step. The page says so. */
  later?: boolean;
}

/**
 * The menu. Items appear only for users holding a matching permission, so a
 * user never sees an action they cannot take (ACC-9).
 */
export const SHOP_MENU: MenuItem[] = [
  { path: '/dashboard', label: 'dashboard', permissions: [] },
  { path: '/orders/new', label: 'newOrder', permissions: ['orders.create'] },
  { path: '/orders', label: 'orders', permissions: ['orders.view'] },
  { path: '/scan', label: 'scan', permissions: ['orders.view'] },
  { path: '/work', label: 'myWork', permissions: ['work.view_assigned', 'work.view_all'] },
  {
    path: '/delivery',
    label: 'delivery',
    permissions: ['work.update_status'],
    // Handing over shows the balance (decision C5), so amounts must be visible too.
    alsoNeeds: ['payments.view'],
  },
  { path: '/customers', label: 'customers', permissions: ['customers.view'] },
  { path: '/reports/activity', label: 'reports', permissions: ['reports.view'] },
  { path: '/messages', label: 'messages', permissions: ['messages.manage'] },
  { path: '/users', label: 'users', permissions: ['users.manage'] },
  { path: '/roles', label: 'roles', permissions: ['roles.manage'] },
  { path: '/settings/shop', label: 'shopSettings', permissions: ['settings.manage'] },
  { path: '/settings/branches', label: 'branches', permissions: ['branches.manage'] },
  { path: '/settings/stages', label: 'stages', permissions: ['settings.manage'] },
  { path: '/settings/messages', label: 'messageSettings', permissions: ['messages.manage'] },
  {
    path: '/settings/integrations',
    label: 'integrations',
    permissions: ['integrations.manage'],
  },
  { path: '/settings/forms', label: 'forms', permissions: ['forms.manage'] },
  { path: '/settings/fields', label: 'fields', permissions: ['forms.manage'] },
  { path: '/wages', label: 'wages', permissions: ['wages.manage', 'wages.view_own'] },
  { path: '/audit', label: 'audit', permissions: ['audit.view'] },
  { path: '/account', label: 'account', permissions: [] },
];

export const PLATFORM_MENU: MenuItem[] = [
  { path: '/platform/shops', label: 'shops', permissions: [] },
  { path: '/account', label: 'account', permissions: [] },
];

export function menuFor(me: Me): MenuItem[] {
  if (me.kind === 'platform') return PLATFORM_MENU;
  return SHOP_MENU.map((item) =>
    item.path === '/wages' && !can(me, 'wages.manage') ? { ...item, label: 'myWages' } : item,
  ).filter(
    (item) =>
      (item.permissions.length === 0 || can(me, ...item.permissions)) &&
      (item.alsoNeeds ?? []).every((key) => can(me, key)),
  );
}
