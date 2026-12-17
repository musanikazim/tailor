import { expect, test } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

test('NUM-1: set the first receipt series on a newly saved branch', async ({ page }) => {
  const name = unique('New outlet ');
  await signIn(page, 'DEMO1', 'superadmin', samplePassword('DEMO1', 'superadmin'));
  await waitForShell(page);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.locator('.shell__nav a').first()).toHaveText('Dashboard');
  await expect(page.locator('[data-figure]')).toHaveCount(0);
  await page.locator('.shell__nav').getByRole('link', { name: 'Branches' }).click();
  await page.getByRole('button', { name: 'New branch' }).click();
  await page.getByLabel('Branch name').fill(name);
  await page.getByLabel('Address', { exact: true }).fill('Market Road');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const edit = page
    .getByRole('row')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Edit' });
  await edit.click();
  const card = page.locator('section.tl-card').filter({ hasText: 'Receipt numbers' });
  await expect(card.getByText(/no number format yet/)).toBeVisible();
  const prefix = Date.now().toString(36).toUpperCase();
  await card.getByLabel('Prefix').fill(prefix);
  await card.getByLabel('Suffix', { exact: true }).fill('{YYYY}');
  await expect(card.getByRole('checkbox')).not.toBeChecked();
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await edit.click();
  await expect(card.getByLabel('Prefix')).toHaveValue(prefix);
  await expect(card.getByLabel('Suffix', { exact: true })).toHaveValue('{YYYY}');
  await expect(card.getByRole('checkbox')).not.toBeChecked();
});

test('receipt settings show a retry after a failed read without offering a blank overwrite', async ({
  page,
}) => {
  await signIn(page, 'DEMO1', 'superadmin', samplePassword('DEMO1', 'superadmin'));
  await waitForShell(page);
  await page.locator('.shell__nav').getByRole('link', { name: 'Branches' }).click();
  const endpoint = '**/api/v1/branches/*/numbering';
  await page.route(endpoint, (route) =>
    route.fulfill({ status: 503, json: { code: 'INTERNAL_ERROR' } }),
  );
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  const card = page.locator('section.tl-card').filter({ hasText: 'Receipt numbers' });
  const retry = card.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await expect(card.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await page.unroute(endpoint);
  await retry.click();
  await expect(card.getByLabel('Prefix')).toBeVisible();
});
