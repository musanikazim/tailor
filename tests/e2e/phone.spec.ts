/** PRF-4: Chromium responsive layout. Edge and Safari need separate checks. */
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
  '/reports/activity',
  '/reports/payments',
  '/messages',
  '/scan',
  '/settings/shop',
  '/settings/forms',
  '/users',
  '/roles',
];

for (const language of ['en', 'ur']) {
  test(`15 screens fit phone, tablet and desktop widths in ${language}`, async ({ page }) => {
    await signIn(page, 'DEMO1', 'owner', samplePassword('DEMO1', 'owner'));
    await waitForShell(page);
    const direction = language === 'ur' ? 'rtl' : 'ltr';
    try {
      if (language === 'ur') await page.locator('button[lang="ur"]').first().click();
      await expect(page.locator('html')).toHaveAttribute('dir', direction);
      for (const path of SCREENS) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('.shell')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        await expect(page.locator('html')).toHaveAttribute('dir', direction);
        for (const width of [390, 768, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          if (path.startsWith('/reports/')) {
            await expect(page.locator('.report-tabs a')).toHaveCount(7);
            await expect(page.locator('.report-tabs a.selected')).toHaveCount(1);
            await expect(page.locator('.report-tabs')).toHaveCSS('display', 'grid');
          }
          await expect
            .poll(() => page.locator('html').evaluate((html) => html.scrollWidth), {
              message: `${path} overflows at ${width}px in ${language}`,
            })
            .toBeLessThanOrEqual(width);
        }
      }
    } finally {
      if (language === 'ur') {
        await page.locator('button[lang="en"]').first().click();
        await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
      }
    }
  });
}
