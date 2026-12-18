/**
 * Step 4 done-when: an altered order is delivered and closed.
 * Acceptance test 5 through the screens, with the sample shop DEMO1: the
 * tailor works the piece from the work list, the counter hands it over, it
 * comes back for an alteration with a charge, the tailor sees the changed
 * value marked, and it is handed over again once the charge is paid.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

/** A signed-in page of its own, with the token the app uses for API calls. */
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

/** Moves on to the next step from the work list card of this receipt. */
async function workCard(page: Page, receiptNo: string) {
  await page.locator('.shell__nav').getByRole('link', { name: 'My work' }).click();
  await page.getByLabel('Search by receipt number or name').fill(receiptNo);
  return page.locator('.tl-card', { hasText: receiptNo });
}

async function paidShirt(counter: Awaited<ReturnType<typeof as>>, trial = false) {
  // The counter takes a paid-up order for one shirt through the API (step 3 covers the screen).
  const branch = (await api(counter.page, counter.token(), 'GET', '/me')).branches.find(
    (b: { name: string }) => b.name === 'Main Branch',
  );
  const forms = await api(counter.page, counter.token(), 'GET', '/forms?usable=true&limit=200');
  const shirt = forms.items.find((f: { nameEn: string }) => f.nameEn === 'Shirt');
  const customer = await api(counter.page, counter.token(), 'POST', '/customers', {
    name: unique('Zain '),
    phone: `0333${Date.now().toString().slice(-7)}`,
    messageConsent: false,
  });
  const draft = await api(counter.page, counter.token(), 'POST', '/orders', {
    branchId: branch.id,
    customerId: customer.id,
    deliveryDate: '2027-03-01',
    ...(trial ? { trialDate: '2027-02-28' } : {}),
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
  const order = await api(counter.page, counter.token(), 'POST', `/orders/${draft.id}/submit`, {
    version: draft.version,
  });
  return order;
}

test('Counter records a tailor and the owner changes an open work queue', async ({ browser }) => {
  const counter = await as(browser, 'counter1');
  const owner = await as(browser, 'owner');
  const tailor = await as(browser, 'tailor1');
  const order = await paidShirt(counter);
  const url = '/orders/' + order.id;
  await counter.page.goto(url);
  await counter.page.locator('.piece-options summary').click();
  await counter.page.getByRole('button', { name: 'Record stitching manually' }).click();
  await expect(counter.page.getByLabel('Given to')).toHaveCount(0);
  await counter.page.getByLabel('Choose tailor').selectOption({ label: 'Tariq Tailor' });
  await counter.page.getByRole('button', { name: 'Start' }).click();
  await expect(counter.page.getByRole('button', { name: 'Move to Stitched' })).toBeVisible();
  const card = await workCard(tailor.page, order.receiptNo);
  await tailor.page.getByRole('tab', { name: 'Unassigned' }).click();
  await expect(card).toContainText('Stitched by: Tariq Tailor');
  await tailor.page.getByRole('tab', { name: 'Mine' }).click();
  await expect(card).toHaveCount(0);
  await owner.page.goto(url);
  await owner.page.locator('.piece-options summary').click();
  const given = owner.page.getByLabel('Given to');
  await given.selectOption({ label: 'Tariq Tailor' });
  await expect(card).toContainText('Given to: Tariq Tailor', { timeout: 10000 });
  await expect(card).not.toContainText('1,500');
  await given.selectOption({ value: '' });
  await expect(card).toHaveCount(0, { timeout: 10000 });
  await tailor.page.getByRole('tab', { name: 'Unassigned' }).click();
  await card.getByRole('button', { name: 'Accept work' }).click();
  await expect(card).toHaveCount(0);
  await tailor.page.getByRole('tab', { name: 'Mine' }).click();
  await expect(card).toContainText('Given to: Tariq Tailor');
});

test('Counter sends a new piece directly to a tailor without starting it', async ({ browser }) => {
  const counter = await as(browser, 'counter1');
  const tailor = await as(browser, 'tailor1');
  const order = await paidShirt(counter);
  await counter.page.goto('/orders/' + order.id);
  await counter.page.getByRole('button', { name: 'Assign tailor' }).click();
  await counter.page.getByLabel('Assign tailor').selectOption({ label: 'Tariq Tailor' });
  await counter.page.locator('.piece-panel').getByRole('button', { name: 'Save' }).click();
  await expect(counter.page.getByRole('button', { name: 'Assign tailor' })).toHaveCount(0);
  const card = await workCard(tailor.page, order.receiptNo);
  await expect(card).toContainText('Given to: Tariq Tailor');
  await expect(card.getByRole('button', { name: 'Accept work' })).toBeVisible();
});

test('an altered order is delivered and closed', async ({ browser }) => {
  const counter = await as(browser, 'counter1');
  const tailor = await as(browser, 'tailor1');
  const owner = await as(browser, 'owner');

  const order = await paidShirt(counter);
  const receiptNo: string = order.receiptNo;

  // A counter operator can choose the actual tailor or enter an outside name.
  await counter.page.goto(`/orders/${order.id}`);
  await counter.page.locator('.piece-options summary').click();
  await counter.page.getByRole('button', { name: 'Record stitching manually' }).click();
  const nameField = counter.page.getByLabel('Stitched by');
  await expect(nameField).toHaveValue('');
  const picker = counter.page.getByLabel('Choose tailor');
  await picker.selectOption({ label: 'Tariq Tailor' });
  await expect(nameField).toHaveValue('Tariq Tailor');
  await nameField.fill('Akram');
  await expect(picker).toHaveValue('');
  await counter.page.reload();

  // The tailor finds it in the Unassigned queue, starts it under their own name, and stitches it.
  let card = await workCard(tailor.page, receiptNo);
  await tailor.page.getByRole('tab', { name: 'Unassigned' }).click();
  await card.getByRole('button', { name: 'Accept work' }).click();
  await expect(card).toHaveCount(0);
  await tailor.page.getByRole('tab', { name: 'Mine' }).click();
  card = tailor.page.locator('.tl-card', { hasText: receiptNo });
  await expect(card).toContainText('In stitching');
  // No amounts on the work list.
  await expect(card).not.toContainText('1,500');
  await card.getByRole('button', { name: 'Ready for delivery' }).click();
  await expect(card).toHaveCount(0);

  // The counter hands it over: the order closes.
  const orderUrl = `/orders/${order.id}`;
  await counter.page.goto(orderUrl);
  const handover = counter.page.locator('.tl-card', { hasText: 'Deliver garment' });
  await expect(handover.getByRole('checkbox')).toHaveCount(0);
  await handover.getByRole('button', { name: 'Deliver garment' }).click();
  await expect(counter.page.locator('h1')).toContainText('Closed');

  // It comes back: the owner records an alteration with a 300 charge. The order reopens.
  await owner.page.goto(orderUrl);
  await owner.page.locator('.piece-options summary').click();
  await owner.page.getByRole('button', { name: 'Alteration' }).click();
  await owner.page.getByLabel("Customer's request").fill('Chest one inch wider');
  await owner.page.getByLabel('New delivery date').fill('2027-03-10');
  await owner.page.getByLabel('Alteration charge').fill('300');
  await owner.page.locator('.piece-panel').getByLabel('Chest').fill('43');
  await owner.page.getByRole('button', { name: 'Send back to the tailor' }).click();
  await expect(owner.page.locator('h1')).toContainText('In progress');
  const payments = owner.page.locator('.tl-card', { hasText: 'Payments' });
  await expect(payments.locator('tr.is-strong')).toContainText('300.00');

  // The tailor sees it again, with the changed chest marked.
  card = await workCard(tailor.page, receiptNo);
  await tailor.page.getByRole('tab', { name: 'Unassigned' }).click();
  await expect(card).toContainText('Chest one inch wider');
  await expect(card.locator('.is-changed')).toContainText('43');
  await card.getByRole('button', { name: 'Accept work' }).click();
  await expect(card).toHaveCount(0);
  await tailor.page.getByRole('tab', { name: 'Mine' }).click();
  await tailor.page
    .locator('.tl-card', { hasText: receiptNo })
    .getByRole('button', { name: 'Ready for delivery' })
    .click();

  // Back at the counter: the Delivery screen asks for the 300 first.
  await counter.page.goto(orderUrl);
  await counter.page.locator('.shell__nav').getByRole('link', { name: 'Delivery' }).click();
  await counter.page.getByLabel('Search by receipt number or name').fill(receiptNo);
  await counter.page.getByRole('button', { name: 'Hand over' }).click();
  const desk = counter.page.locator('.tl-card', { hasText: 'Deliver garment' });
  await expect(desk).toContainText('The full balance must be paid');
  await expect(desk.getByRole('checkbox')).toHaveCount(0);
  await expect(desk.getByRole('button', { name: 'Deliver garment' })).toBeDisabled();
  await desk.getByLabel('Amount').fill('500');
  await expect(desk.locator('.cash-change')).toContainText('Change to return 200.00');
  await expect(desk.locator('.cash-change')).toContainText('Applied to invoice 300.00');
  await desk.getByRole('button', { name: 'Record payment' }).click();
  await expect(desk).toContainText('0.00');
  await expect(desk.getByRole('checkbox')).toHaveCount(0);
  await desk.getByRole('button', { name: 'Deliver garment' }).click();

  // Closed again, with both hand-overs and the alteration in the history.
  await counter.page.goto(orderUrl);
  await expect(counter.page.locator('h1')).toContainText('Closed');
  const history = counter.page.locator('.tl-card', { hasText: 'History' });
  await expect(history.getByText('Handed over')).toHaveCount(2);
  await expect(history).toContainText('Chest one inch wider');
  await counter.page.screenshot({ path: 'test-results/step4-order-closed.png', fullPage: true });
});

async function fitsPhone(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(1);
  expect(
    await page
      .locator('.shell button:visible')
      .evaluateAll((nodes) =>
        nodes.filter((n) => n.getBoundingClientRect().height < 43).map((n) => n.textContent),
      ),
  ).toEqual([]);
}

test('phone trial returns to the same tailor for acceptance and final delivery', async ({
  browser,
}) => {
  const counter = await as(browser, 'counter1');
  const tailor = await as(browser, 'tailor1');
  const order = await paidShirt(counter, true);
  const page = tailor.page;
  await page.setViewportSize({ width: 320, height: 720 });
  await page.locator('.shell__menu-button').click();
  const card = await workCard(page, order.receiptNo);
  await expect(card.getByRole('button', { name: 'Accept work' })).toBeVisible();
  await fitsPhone(page);
  await page.locator('.shell__actions button[lang=ur]').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await fitsPhone(page);
  await page.locator('.shell__actions button[lang=en]').click();
  await card.getByRole('button', { name: 'Accept work' }).click();
  await expect(card).toContainText('Given to: Tariq Tailor');
  await card.getByRole('button', { name: 'Ready for trial' }).click();
  await expect(card).toHaveCount(0);
  await counter.page.setViewportSize({ width: 375, height: 812 });
  await counter.page.goto('/orders/' + order.id);
  await expect(counter.page.getByRole('button', { name: 'Assign trial' })).toBeVisible();
  await fitsPhone(counter.page);
  await counter.page.getByRole('button', { name: 'Approve trial' }).click();
  await expect(card.getByRole('button', { name: 'Forward work' })).toBeVisible({ timeout: 12000 });
  await card.getByRole('button', { name: 'Accept work' }).click();
  await card.getByRole('button', { name: 'Ready for delivery' }).click();
  await expect(counter.page.getByRole('button', { name: 'Deliver garment' })).toBeVisible({
    timeout: 12000,
  });
  await fitsPhone(counter.page);
  await counter.page.getByRole('button', { name: 'Deliver garment' }).click();
  await expect(counter.page.locator('h1')).toContainText('Closed');
});

test('small phone layouts in English and Urdu', async ({ browser }) => {
  const { page } = await as(browser, 'owner');
  await page.setViewportSize({ width: 360, height: 740 });
  // Follow the same navigation on a narrow touchscreen.
  for (const path of [
    '/dashboard',
    '/reports/activity',
    '/orders',
    '/customers',
    '/work',
    '/delivery',
    '/audit',
  ]) {
    await page.goto(path);
    await expect(page.locator('.shell__main h1')).toBeVisible();
    await page.locator('.shell__menu-button').click();
    await fitsPhone(page);
    await page.locator('.shell__menu-button').click();
    await page.locator('.shell__actions button[lang=ur]').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await fitsPhone(page);
    await page.locator('.shell__actions button[lang=en]').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  }
});

test('a counter can measure a garment on a narrow phone', async ({ browser }) => {
  const { page } = await as(browser, 'counter1');
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/orders/new');
  await page.getByLabel('Garment').selectOption({ label: 'Shirt' });
  await page.getByLabel('Length *').fill('29');
  await page.getByLabel('Chest').fill('42');
  await expect(page.locator('.garment-preview')).toContainText('42');
  await fitsPhone(page);
  await page.locator('.shell__actions button[lang=ur]').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await fitsPhone(page);
  await page.locator('.shell__actions button[lang=en]').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});
