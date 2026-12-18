/**
 * Step 2 checks: a new form is published and filled in, and customers are
 * registered with a shared phone number and a unique CNIC.
 * Uses the sample shop DEMO1.
 */
import { expect, test } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

test('a new form is published and filled in, in English and Urdu', async ({ page }) => {
  const key = unique('kurti_chest_').replace(/[^a-z0-9_]/g, '');
  const formName = unique('Kurti ');

  await signIn(page, 'DEMO1', 'superadmin', samplePassword('DEMO1', 'superadmin'));
  await waitForShell(page);
  const nav = page.locator('.shell__nav');

  // A new measurement field in the library.
  await nav.getByRole('link', { name: 'Field library' }).click();
  await page.getByRole('button', { name: 'New field' }).click();
  await page.getByLabel('Key', { exact: true }).fill(key);
  await page.getByLabel('English label').fill('Kurti chest');
  await page.getByLabel('Urdu label').fill('کرتی چھاتی');
  await page.getByLabel('Lowest usual value').fill('20');
  await page.getByLabel('Highest usual value').fill('60');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: key })).toBeVisible();

  // A new form using it.
  await nav.getByRole('link', { name: 'Forms' }).click();
  await page.getByLabel('English name').fill(formName);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Add group' }).click();
  await page.getByLabel('Group title (English)').fill('Measurements');
  await page.getByLabel('Add field').selectOption({ label: `Kurti chest (${key})` });
  await page.getByRole('checkbox', { name: 'Required' }).check();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Version 1 published.')).toBeVisible();

  // Filled in through the live preview: required, quarter inches, then correct.
  const preview = page.locator('.builder .tl-card').last();
  await preview.getByRole('button', { name: 'Check as on Submit' }).click();
  await expect(preview.getByText('Required.')).toBeVisible();
  await preview.getByLabel('Kurti chest *').fill('40.3');
  await preview.getByRole('button', { name: 'Check as on Submit' }).click();
  await expect(preview.getByText('Use quarter inches')).toBeVisible();
  await preview.getByLabel('Kurti chest *').fill('40¼');
  await preview.getByRole('button', { name: 'Check as on Submit' }).click();
  await expect(preview.getByText('Everything is filled in correctly')).toBeVisible();
  await expect(preview.locator('.values-list')).toContainText('40¼');

  // The same form in Urdu shows the Urdu label.
  await preview.getByLabel('Preview language').selectOption('ur');
  await expect(preview.getByLabel('کرتی چھاتی *')).toBeVisible();

  // It is listed as published.
  await nav.getByRole('link', { name: 'Forms' }).click();
  await expect(page.getByRole('row', { name: new RegExp(formName) })).toContainText('Version 1');
});

test('customers share a phone number, and a CNIC is unique', async ({ page }) => {
  const phone = `0333${Date.now().toString().slice(-7)}`;
  const cnic = `42101${Date.now().toString().slice(-7)}1`;

  await signIn(page, 'DEMO1', 'counter1', samplePassword('DEMO1', 'counter1'));
  await waitForShell(page);
  await page.locator('.shell__nav').getByRole('link', { name: 'Customers' }).click();

  const register = async (name: string, withCnic: boolean) => {
    await page.getByRole('button', { name: 'New customer' }).click();
    await page.getByLabel('Phone').fill(phone);
    await page.getByLabel('Name').fill(name);
    if (withCnic) await page.getByLabel('CNIC').fill(cnic);
    await page.getByRole('button', { name: 'Save' }).click();
  };

  await register('Kazim Test', true);
  await expect(page.getByRole('heading', { name: 'Kazim Test' })).toBeVisible();
  await page.locator('.shell__nav').getByRole('link', { name: 'Customers' }).click();

  // A second person on the same number: the first is listed, and both are saved.
  await page.getByRole('button', { name: 'New customer' }).click();
  await page.getByLabel('Phone').fill(phone);
  await expect(page.getByText('Already registered on this number')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Kazim Test' })).toBeVisible();
  await page.getByLabel('Name').fill('Ali Test');
  // The same CNIC is refused and names the customer who has it.
  await page.getByLabel('CNIC').fill(cnic);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Kazim Test already has this CNIC.')).toBeVisible();
  await page.getByLabel('CNIC').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Ali Test' })).toBeVisible();

  // Search finds both by phone, with the country code.
  await page.locator('.shell__nav').getByRole('link', { name: 'Customers' }).click();
  await page.getByLabel('Search').fill(`+92${phone.slice(1)}`);
  await expect(page.getByRole('link', { name: 'Kazim Test' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ali Test' })).toBeVisible();
});
