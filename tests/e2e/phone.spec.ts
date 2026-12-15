/**
 * PRF-4 in part: the main screens fit a phone in Urdu. The page must not
 * scroll sideways (wide lists scroll inside their own box) and the layout
 * must run right to left. Safari and Edge still need a check by a person.
 */
import { expect, test } from '@playwright/test';
import { samplePassword, signIn, waitForShell } from './support';

test.use({ viewport: { width: 390, height: 844 } });

const SCREENS = [
  '/',
  '/customers',
  '/orders',
  '/orders/new',
  '/work',
  '/delivery',
  '/dashboard',
  '/messages',
  '/scan',
  '/settings/shop',
  '/settings/forms',
  '/users',
  '/roles',
];

test('the main screens fit a phone in Urdu', async ({ page }) => {
  await signIn(page, 'DEMO1', 'owner', samplePassword('DEMO1', 'owner'));
  await waitForShell(page);
  // The language is saved to the user's account, so switch it back at the end.
  await page.locator('button[lang="ur"]').first().click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  try {
    for (const path of SCREENS) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const width = await page.locator('html').evaluate((html) => html.scrollWidth);
      expect(width, `${path} is wider than the phone`).toBeLessThanOrEqual(390);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    }
  } finally {
    await page.locator('button[lang="en"]').first().click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  }
});
