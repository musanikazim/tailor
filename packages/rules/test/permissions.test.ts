import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  PERMISSION_KEYS,
  STARTER_ROLES,
  isOperationalPermission,
  isPermissionKey,
  combinePermissions,
} from '../src/permissions.js';

describe('permission catalogue', () => {
  it('has unique keys', () => {
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
  });

  it('covers every BRD permission group', () => {
    const groups = new Set(PERMISSIONS.map((p) => p.group));
    expect([...groups].sort()).toEqual(
      ['administration', 'customers', 'insight', 'orders', 'payments', 'work'].sort(),
    );
  });

  it('recognises known keys and rejects unknown ones', () => {
    expect(isPermissionKey('users.manage')).toBe(true);
    expect(isPermissionKey('orders.modify')).toBe(false);
  });

  it('treats everything outside the administration group as operational (ACC-9)', () => {
    expect(isOperationalPermission('orders.create')).toBe(true);
    expect(isOperationalPermission('audit.view')).toBe(true);
    expect(isOperationalPermission('users.manage')).toBe(false);
    expect(isOperationalPermission('forms.manage')).toBe(false);
  });
});

describe('starter roles', () => {
  it('give counter, tailor and delivery staff no reports, dashboard or audit log', () => {
    // Kazim, 15 Dec 2026: these staff see detailed reports only when an admin grants it.
    for (const key of ['counter_staff', 'tailor', 'delivery']) {
      const role = STARTER_ROLES.find((r) => r.key === key)!;
      const insight = role.permissions.filter(
        (p) => PERMISSIONS.find((q) => q.key === p)!.group === 'insight',
      );
      expect(insight, key).toEqual([]);
    }
  });

  it('only use keys from the catalogue', () => {
    for (const role of STARTER_ROLES) {
      for (const key of role.permissions) {
        expect(isPermissionKey(key), `${role.key}: ${key}`).toBe(true);
      }
    }
  });

  it('give the Super Admin no operational permission (ACC-9)', () => {
    const superAdmin = STARTER_ROLES.find((r) => r.key === 'super_admin');
    expect(superAdmin).toBeDefined();
    expect(superAdmin!.permissions.filter(isOperationalPermission)).toEqual([]);
    expect(superAdmin!.permissions).toContain('users.manage');
  });

  it('let counter staff create orders, which includes giving a discount on a draft', () => {
    const counter = STARTER_ROLES.find((r) => r.key === 'counter_staff')!;
    expect(counter.permissions).toContain('orders.create');
    expect(counter.permissions).not.toContain('orders.edit.charges');
  });

  it('keep amounts away from tailors', () => {
    const tailor = STARTER_ROLES.find((r) => r.key === 'tailor')!;
    expect(tailor.permissions.some((key) => key.startsWith('payments.'))).toBe(false);
    expect(tailor.permissions).toContain('work.view_assigned');
  });
});

describe('combinePermissions (ACC-6)', () => {
  it('joins role permissions and direct grants without repeats', () => {
    const result = combinePermissions(
      [
        ['orders.view', 'orders.create'],
        ['orders.view', 'work.view_all'],
      ],
      ['audit.view'],
    );
    expect(result).toEqual(['audit.view', 'orders.create', 'orders.view', 'work.view_all']);
  });

  it('drops keys that are no longer in the catalogue', () => {
    expect(combinePermissions([['orders.view', 'old.permission']], [])).toEqual(['orders.view']);
  });
});
