import { describe, expect, it } from 'vitest';
import type { Me } from '@tailor/contract';
import en from '@tailor/ui/i18n/en.json';
import ur from '@tailor/ui/i18n/ur.json';
import { menuFor, PLATFORM_MENU, SHOP_MENU } from '../src/app/menu';

function shopUser(permissions: string[]): Me {
  return {
    kind: 'shop',
    user: { id: 'u', username: 'u', displayName: 'U', language: 'en', twoStepEnabled: false },
    shop: { id: 's', code: 'S', name: 'S', defaultLanguage: 'en', logoFileId: null },
    permissions,
    branches: [],
    allBranches: false,
    language: 'en',
  } as Me;
}

describe('menu', () => {
  it('shows only the items the user may use', () => {
    const labels = menuFor(shopUser(['audit.view', 'customers.view'])).map((i) => i.label);
    expect(labels).toEqual(['dashboard', 'customers', 'audit', 'account']);
  });

  it('a Platform Admin sees only the platform menu', () => {
    expect(menuFor({ ...shopUser([]), kind: 'platform' } as Me)).toBe(PLATFORM_MENU);
  });

  it('every menu item has English and Urdu text', () => {
    for (const item of [...SHOP_MENU, ...PLATFORM_MENU]) {
      expect(en.menu, item.label).toHaveProperty(item.label);
      expect(ur.menu, item.label).toHaveProperty(item.label);
    }
  });
});
