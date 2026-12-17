/**
 * The three checks that close step 1:
 * 1. A Super Admin creates a custom role, gives it to a user, and that user
 *    sees only the permitted branch and actions.
 * 2. Switching to Urdu changes the text and mirrors the layout.
 * (Shop separation is proven by the API and database tests in apps/api.)
 *
 * Uses the sample shop DEMO1, which has two branches.
 */
import { expect, test } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

test('a custom role limits a user to one branch and its own actions', async ({ page }) => {
  const roleName = unique('Audit clerk ');
  const username = unique('clerk');

  const nav = page.locator('.shell__nav');

  // Super Admin creates the role.
  await signIn(page, 'DEMO1', 'superadmin', samplePassword('DEMO1', 'superadmin'));
  await waitForShell(page);
  await nav.getByRole('link', { name: 'Roles' }).click();
  await page.getByRole('button', { name: 'New role' }).click();
  await page.getByLabel('Role name').fill(roleName);
  await page.getByLabel('View customers').check();
  await page.getByLabel('View audit log and Owner notices').check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: roleName })).toBeVisible();

  // ...and gives it to a new user who may work only in Saddar Branch.
  await nav.getByRole('link', { name: 'Users' }).click();
  await page.getByRole('button', { name: 'New user' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Branch clerk');
  await page.getByLabel('Username').fill(username);
  await page.getByRole('checkbox', { name: roleName }).check();
  await page.getByRole('checkbox', { name: 'Saddar Branch' }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  // The temporary password is shown once, in a dialog.
  const secret = page.locator('.tl-secret');
  await expect(secret).toHaveText(/\S{8,}/);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  async function copyTemporary() {
    const password = (await secret.innerText()).trim();
    await page.getByRole('button', { name: 'Copy password' }).click();
    await expect(page.getByText(/Password copied/)).toBeVisible();
    expect(
      await page.evaluate(async (value) => {
        const matches = (await navigator.clipboard.readText()) === value;
        await navigator.clipboard.writeText('');
        return matches;
      }, password),
    ).toBe(true);
    await page.getByRole('button', { name: 'Done' }).click();
    return password;
  }
  const initial = await copyTemporary();
  await page
    .getByRole('row')
    .filter({ hasText: username })
    .getByRole('button', { name: 'Edit' })
    .click();
  await page.getByRole('button', { name: 'Reset password', exact: true }).click();
  await expect(secret).toHaveText(/\S{8,}/);
  const temporary = await copyTemporary();
  expect(initial !== temporary).toBe(true);
  await page.getByRole('button', { name: 'Sign out' }).click();

  // The new user signs in and must choose a password first.
  await signIn(page, 'DEMO1', username, temporary);
  const chosen = `${username}-pass-1`;
  await page.getByLabel('New password', { exact: true }).fill(chosen);
  await page.getByLabel('Repeat the new password').fill(chosen);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await waitForShell(page);

  // Only the permitted branch is offered.
  const branch = page.locator('.shell__branch select');
  await expect(branch.locator('option')).toHaveText(['Saddar Branch']);

  // Only the permitted actions are in the menu.
  await expect(nav.getByRole('link', { name: 'Audit log' })).toBeVisible();
  for (const hidden of ['Users', 'Roles', 'Branches']) {
    await expect(nav.getByRole('link', { name: hidden, exact: true })).toHaveCount(0);
  }

  // Typing the address of a screen it may not use shows "not allowed".
  await page.goto('/users');
  await expect(page.getByRole('heading', { name: 'Users' })).toHaveCount(0);
  await page.goto('/audit');
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
});

test('switching to Urdu changes the text and mirrors the layout', async ({ page }) => {
  await signIn(page, 'DEMO1', 'owner', samplePassword('DEMO1', 'owner'));
  await waitForShell(page);
  await expect(page.locator('[data-figure="totalOrders"]')).toBeVisible();
  const html = page.locator('html');
  await expect(html).toHaveAttribute('dir', 'ltr');
  const navLeftInEnglish = (await page.locator('.shell__nav').boundingBox())!.x;

  await page.getByRole('button', { name: 'اردو' }).click();
  await expect(html).toHaveAttribute('lang', 'ur');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('button', { name: 'سائن آؤٹ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  // The menu moves from the left edge to the right edge.
  const navLeftInUrdu = (await page.locator('.shell__nav').boundingBox())!.x;
  expect(navLeftInUrdu).toBeGreaterThan(navLeftInEnglish + 500);

  // The choice is kept for the next visit (SHP-5), then put back.
  await page.reload();
  await expect(html).toHaveAttribute('dir', 'rtl');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(html).toHaveAttribute('dir', 'ltr');
});
