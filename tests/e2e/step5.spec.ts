/**
 * Step 5 done-when: a ready message arrives and the figures match.
 * The IT admin switches SMS on (test provider), an order for a customer who
 * agreed to messages becomes ready, and the "Order ready" message shows as
 * delivered on the order page. Then the dashboard figures are checked against
 * the totals of the reports they open.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

async function as(browser: Browser, username: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  let token = '';
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth && r.url().includes('/api/v1/')) token = auth;
  });
  await signIn(page, 'DEMO1', username, samplePassword('DEMO1', username));
  await waitForShell(page);
  await expect.poll(() => token).not.toBe('');
  return { page, token: () => token };
}

async function api(page: Page, token: string, method: 'GET' | 'POST', url: string, data?: object) {
  const res = await page.request.fetch(`/api/v1${url}`, {
    method,
    headers: {
      Authorization: token,
      'Idempotency-Key': `e2e-${Math.random().toString(36).slice(2)}`,
    },
    data,
  });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
}

test('a ready message arrives and the figures match', async ({ browser }) => {
  const it = await as(browser, 'itadmin');
  const owner = await as(browser, 'owner');

  // SMS on, with the test provider that records messages without sending them.
  await it.page.locator('.shell__nav').getByRole('link', { name: 'Message settings' }).click();
  await it.page.getByLabel('SMS').check();
  await it.page.getByRole('button', { name: 'Save' }).click();
  await expect(it.page.getByText('Saved')).toBeVisible();

  // An order for a customer who agreed to messages, paid in full.
  const o = (url: string, data?: object) =>
    api(owner.page, owner.token(), data ? 'POST' : 'GET', url, data);
  const branch = (await o('/me')).branches.find((b: { name: string }) => b.name === 'Main Branch');
  const shirt = (await o('/forms?usable=true&limit=200')).items.find(
    (f: { nameEn: string }) => f.nameEn === 'Shirt',
  );
  const customer = await o('/customers', {
    name: unique('Rafay '),
    phone: `0344${Date.now().toString().slice(-7)}`,
    messageConsent: true,
  });
  const draft = await o('/orders', {
    branchId: branch.id,
    customerId: customer.id,
    deliveryDate: '2027-03-01',
    advance: { amount: '1500', method: 'cash' },
    lines: [
      {
        formVersionId: shirt.published.id,
        quantity: 1,
        chargePerPiece: '1500',
        values: {
          shirt_length: { value: '29', unit: 'inch' },
          shirt_chest: { value: '42', unit: 'inch' },
        },
      },
    ],
  });
  const order = await o(`/orders/${draft.id}/submit`, { version: draft.version });
  const pieceId = order.lines[0].pieces[0].id;
  const move = async (action: string, extra: object = {}) => {
    const item = await o(`/work-items/${pieceId}`);
    return o(`/work-items/${pieceId}/transitions`, { action, version: item.version, ...extra });
  };
  await move('advance', { stitchedBy: 'Akram' });
  const stitched = await move('advance');
  if (stitched.status !== 'finalized' && stitched.status !== 'ready_for_delivery') {
    await move('finalize');
  }
  await move('ready');

  // The order page lists the messages; the worker sends them within seconds.
  const messages = owner.page.locator('.tl-card', { hasText: 'Messages' }).last();
  const ready = messages.locator('tr[data-message-event="ready"]');
  await expect(async () => {
    await owner.page.goto(`/orders/${order.id}`);
    await expect(ready).toContainText('Delivered', { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(ready).toContainText('Order ready');
  await expect(ready).toContainText(order.receiptNo);
  await expect(messages.locator('tr[data-message-event="order_submitted"]')).toContainText(
    'Delivered',
  );

  // Figures match the reports behind them.
  await owner.page.locator('.shell__nav').getByRole('link', { name: 'Dashboard' }).click();
  const figure = async (key: string) =>
    (await owner.page.locator(`[data-figure="${key}"] .figure-value`).textContent())!.trim();
  for (const key of ['dayNet', 'monthNet']) {
    const net = await figure(key);
    await owner.page.locator('[data-figure="' + key + '"]').click();
    await expect(owner.page.locator('.report-total')).toContainText(net);
    await owner.page.goBack();
  }
  const ordersReceived = await figure('totalOrders');
  const paymentsReceived = await figure('totalPaymentsReceived');
  const outstanding = await figure('outstanding');

  await owner.page.locator('[data-figure="totalOrders"]').click();
  await expect(owner.page.locator('.report-total')).toContainText(ordersReceived);
  await owner.page.goBack();
  await owner.page.locator('[data-figure="totalPaymentsReceived"]').click();
  await expect(owner.page.locator('.report-total')).toContainText(paymentsReceived);
  await owner.page.goBack();
  await owner.page.locator('[data-figure="outstanding"]').click();
  await expect(owner.page.locator('.report-total')).toContainText(outstanding);

  // Saving as Excel gives a spreadsheet file.
  const download = owner.page.waitForEvent('download');
  await owner.page.getByRole('button', { name: 'Save as Excel' }).click();
  expect((await download).suggestedFilename()).toMatch(/^outstanding-.*\.xlsx$/);
  // And as PDF, printed by the worker.
  const pdf = owner.page.waitForEvent('download');
  await owner.page.getByRole('button', { name: 'Save as PDF' }).click();
  expect((await pdf).suggestedFilename()).toMatch(/^outstanding-.*\.pdf$/);

  // Switch SMS off again so other tests start from a quiet shop.
  await it.page.getByLabel('SMS').uncheck();
  await it.page.getByRole('button', { name: 'Save' }).click();
});

test('audit shows readable events and no raw identifiers', async ({ browser }) => {
  const owner = await as(browser, 'owner');
  await owner.page.goto('/audit');
  const log = owner.page.locator('.audit-list');
  await expect(log.locator('li').first()).toBeVisible();
  await expect(log).not.toContainText(/payment\.received|[0-9a-f]{8}-[0-9a-f]{4}-|paymentId/);
  await expect(log.locator('pre')).toHaveCount(0);
});
