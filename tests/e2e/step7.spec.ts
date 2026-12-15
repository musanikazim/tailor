/**
 * Acceptance test 9, "Repeat order": last year's order is copied in under two
 * minutes and gets a new number; the old order is unchanged. Also checks that
 * the customer page lists both orders (CUS-6) and offers the copy there.
 */
import { expect, test, type Page } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

async function api(page: Page, token: string, method: 'GET' | 'POST', url: string, data?: object) {
  const res = await page.request.fetch(`/api/v1${url}`, {
    method,
    headers: { Authorization: token, 'Idempotency-Key': crypto.randomUUID() },
    data,
  });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
}

test('a repeat order is copied in under two minutes with a new number', async ({ page }) => {
  let token = '';
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth && r.url().includes('/api/v1/')) token = auth;
  });
  await signIn(page, 'DEMO1', 'counter1', samplePassword('DEMO1', 'counter1'));
  await waitForShell(page);
  await expect.poll(() => token).not.toBe('');

  // Last year's order, made through the API.
  const o = (url: string, data?: object) => api(page, token, data ? 'POST' : 'GET', url, data);
  const branch = (await o('/me')).branches.find((b: { name: string }) => b.name === 'Main Branch');
  const shirt = (await o('/forms?usable=true&limit=200')).items.find(
    (f: { nameEn: string }) => f.nameEn === 'Shirt',
  );
  const customer = await o('/customers', {
    name: unique('Repeat '),
    phone: `0345${Date.now().toString().slice(-7)}`,
    messageConsent: false,
  });
  const draft = await o('/orders', {
    branchId: branch.id,
    customerId: customer.id,
    deliveryDate: '2026-01-15',
    lines: [
      {
        formVersionId: shirt.published.id,
        quantity: 1,
        chargePerPiece: '1800',
        values: {
          shirt_length: { value: '30', unit: 'inch' },
          shirt_chest: { value: '41', unit: 'inch' },
        },
      },
    ],
  });
  const old = await o(`/orders/${draft.id}/submit`, { version: draft.version });

  // The copy itself, timed from opening the customer to the new number.
  const started = Date.now();
  await page.goto(`/customers/${customer.id}`);
  await expect(page.getByText(old.receiptNo).first()).toBeVisible();
  await page.getByRole('button', { name: 'Copy to new order' }).first().click();
  await page.waitForURL(/\/orders\/[0-9a-f-]+\/edit$/);
  await expect(page.getByText(`Copied from receipt ${old.receiptNo}`)).toBeVisible();
  await expect(page.locator('.copied-values')).toHaveCount(1);

  // Submit is refused until the copied values are checked.
  await page.getByLabel('Delivery date').fill('2027-01-15');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText('Check the copied values')).toBeVisible();
  await page.getByRole('button', { name: 'Values checked' }).click();
  await expect(page.locator('.copied-values')).toHaveCount(0);
  await page.getByRole('button', { name: 'Submit' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]+\?submitted=1$/);
  const newId = /\/orders\/([0-9a-f-]+)\?/.exec(page.url())![1]!;
  expect(Date.now() - started).toBeLessThan(120_000);

  const copy = await o(`/orders/${newId}`);
  expect(copy.receiptNo).toBeTruthy();
  expect(copy.receiptNo).not.toBe(old.receiptNo);
  expect(copy.lines[0].values.shirt_chest.value).toBe('41');
  const before = await o(`/orders/${old.id}`);
  expect(before.version).toBe(old.version);
  expect(before.lines[0].values).toEqual(old.lines[0].values);

  // The customer's history now shows both orders.
  await page.goto(`/customers/${customer.id}`);
  await expect(page.getByText(copy.receiptNo).first()).toBeVisible();
  await expect(page.getByText(old.receiptNo).first()).toBeVisible();
});
