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

async function paidShirt(counter: Awaited<ReturnType<typeof as>>, trial = false, advance = '1500') {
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
    advance: { amount: advance, method: 'cash' },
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
  await expect(card).toHaveCount(0);
  await tailor.page.getByRole('tab', { name: 'Mine' }).click();
  await expect(card).toContainText('Stitched by: Tariq Tailor');
  await owner.page.goto(url);
  await owner.page.locator('.piece-options summary').click();
  const given = owner.page.getByLabel('Given to');
  await expect(given).not.toHaveValue('');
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
  await expect(card.locator('.values-list')).toHaveCount(0);
  await card.getByRole('button', { name: 'Accept work' }).click();
  await expect(card).toHaveCount(0);
  await tailor.page.getByRole('tab', { name: 'Mine' }).click();
  await expect(card).toContainText('Chest one inch wider');
  await expect(card.locator('.is-changed')).toContainText('43');
  await tailor.page
    .locator('.tl-card', { hasText: receiptNo })
    .getByRole('button', { name: 'Ready for delivery' })
    .click();

  // Back at the counter: the Delivery screen asks for the 300 first.
  await counter.page.goto(orderUrl);
  await counter.page.locator('.shell__nav').getByRole('link', { name: 'Delivery' }).click();
  await counter.page.getByLabel('Search by receipt number or name').fill(receiptNo);
  await counter.page.getByRole('button', { name: 'Hand over' }).click();
  const desk = counter.page.locator('.tl-card', {
    has: counter.page.getByRole('heading', { name: 'Hand over' }),
  });
  await expect(desk.getByRole('button', { name: 'Deliver on credit (Udhar)' })).toBeVisible();
  await expect(desk.getByRole('checkbox')).toHaveCount(0);
  await expect(desk.getByRole('button', { name: 'Deliver garment' })).toHaveCount(0);
  await desk.getByLabel('Amount').fill('500');
  await expect(desk.getByRole('button', { name: 'Deliver on credit (Udhar)' })).toHaveCount(0);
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
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /Available to accept/ }).click();
  await expect(page.locator('.work-stats')).toContainText('Pieces:');
  await fitsPhone(page);
  await page.getByRole('button', { name: /Completed by me/ }).click();
  await page.getByLabel('Completion dates').selectOption('last30');
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
    ),
    page.locator('.shell__actions button[lang=ur]').click(),
  ]);
  await fitsPhone(page);
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
    ),
    page.locator('.shell__actions button[lang=en]').click(),
  ]);
  await page.locator('.shell__menu-button').click();
  const card = await workCard(page, order.receiptNo);
  await expect(card.getByRole('button', { name: 'Accept work' })).toBeVisible();
  await expect(card.locator('.values-list')).toHaveCount(0);
  await expect(card).toContainText('Shirt');
  await fitsPhone(page);
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
    ),
    page.locator('.shell__actions button[lang=ur]').click(),
  ]);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await fitsPhone(page);
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
    ),
    page.locator('.shell__actions button[lang=en]').click(),
  ]);
  await card.getByRole('button', { name: 'Accept work' }).click();
  await expect(card).toContainText('Given to: Tariq Tailor');
  await expect(card.locator('.values-list')).toBeVisible();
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
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /Completed by me/ }).click();
  const finished = page.locator('.work-record', { hasText: order.receiptNo });
  await expect(finished).toContainText('Delivered');
  await expect(finished).toContainText('Shirt');
  await expect(finished).not.toContainText('1500');
  await page.getByLabel('Completion dates').selectOption('custom');
  await page.getByLabel('From', { exact: true }).fill('2000-01-01');
  await page.getByLabel('To', { exact: true }).fill('2000-01-31');
  await expect(page.getByText('No pieces in this list.')).toBeVisible();
  await page.getByLabel('Completion dates').selectOption('last30');
  await expect(finished).toHaveCount(1);
  await fitsPhone(page);
  await page.screenshot({ path: 'test-results/tailor-history.png' });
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
    '/wages',
    '/audit',
  ]) {
    await page.goto(path);
    await expect(page.locator('.shell__main h1')).toBeVisible();
    await page.locator('.shell__menu-button').click();
    await fitsPhone(page);
    await page.locator('.shell__menu-button').click();
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
      ),
      page.locator('.shell__actions button[lang=ur]').click(),
    ]);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await fitsPhone(page);
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
      ),
      page.locator('.shell__actions button[lang=en]').click(),
    ]);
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
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
    ),
    page.locator('.shell__actions button[lang=ur]').click(),
  ]);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await fitsPhone(page);
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
    ),
    page.locator('.shell__actions button[lang=en]').click(),
  ]);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('credit stays collectible and a delivery discount changes the invoice only', async ({
  browser,
}) => {
  const desk = await as(browser, 'counter1');
  const owner = await as(browser, 'owner');
  const tailor = await as(browser, 'tailor1');
  for (const credit of [true, false]) {
    const order = await paidShirt(desk, false, '1000');
    const card = await workCard(tailor.page, order.receiptNo);
    await card.getByRole('button', { name: 'Accept work' }).click();
    await card.getByRole('button', { name: 'Ready for delivery' }).click();
    await expect(card).toHaveCount(0);
    const page = credit ? desk.page : owner.page;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/orders/' + order.id);
    const hand = page
      .locator('.tl-card')
      .filter({ has: page.getByRole('button', { name: 'Deliver on credit (Udhar)' }) });
    await expect(hand).toContainText('500.00');
    if (credit) {
      await expect(hand.getByText('Give a delivery discount')).toHaveCount(0);
      await hand.getByText('Deliver on credit (Udhar)').click();
      await page.getByLabel('Reason to hand over with a balance').fill('Regular customer');
      await page.getByRole('button', { name: 'Confirm delivery on credit' }).click();
      await expect(page.locator('h1')).toContainText('Delivered · Partly paid');
      await page.goto('/orders');
      await page.getByLabel('Search orders').fill(order.receiptNo);
      await expect(page.getByRole('row').filter({ hasText: order.receiptNo })).toContainText(
        'Delivered · Partly paid',
      );
    } else {
      await hand.getByText('Give a delivery discount').click();
      await expect(page.getByLabel('Additional discount')).toHaveValue('500.00');
      await page.getByLabel('Reason for discount').fill('Pickup discount');
      await fitsPhone(page);
      await page.getByRole('button', { name: 'Apply discount and deliver' }).click();
      await expect(page.locator('h1')).toContainText('Closed');
      await expect(page.getByText('Pickup discount').first()).toBeVisible();
    }
  }
});

test('each measurement in every starter form changes a garment outline', async ({ browser }) => {
  const { page } = await as(browser, 'counter1');
  await page.goto('/orders/new');
  const diagram = page.locator('.garment-drawings');
  for (const [name, count] of Object.entries({
    Shirt: 7,
    'Shalwar Kameez': 11,
    'Kurta Pajama': 10,
    Pants: 8,
    Waistcoat: 5,
    "Ladies' Dress": 11,
    Generic: 6,
  })) {
    await page.getByLabel('Garment', { exact: true }).selectOption({ label: name });
    const fields = page.locator('.garment-layout input[inputmode=decimal]');
    await expect(fields).toHaveCount(count);
    const paths = () =>
      diagram
        .locator('path')
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('d')).join(' '));
    for (let i = 0; i < count; i++) {
      const input = fields.nth(i);
      await input.fill('18');
      const before = await paths();
      await input.fill('20');
      expect(await paths(), name + ' field ' + String(i + 1)).not.toBe(before);
    }
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
  }
});

test('owner sets a per-piece charge and counter uses Discount instead of overriding it', async ({
  browser,
}) => {
  const owner = await as(browser, 'owner');
  const counter = await as(browser, 'counter1');
  const page = owner.page;
  await page.goto('/settings/forms');
  const price = page.getByRole('button', { name: /Set price · Generic/ });
  await expect(price).toBeVisible();
  const change = async (value: string) => {
    await price.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Default charge per piece').fill(value);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  const original = (await price.locator('bdi').allTextContents())[0] ?? '';
  await change('3600.25');
  try {
    await counter.page.goto('/orders/new');
    await counter.page.getByLabel('Garment', { exact: true }).selectOption({ label: 'Generic' });
    const charge = counter.page.getByLabel('Charge per piece');
    await expect(charge).toHaveValue('3600.25');
    await expect(charge).toHaveAttribute('readonly', '');
    await expect(counter.page.getByRole('button', { name: /Set price/ })).toHaveCount(0);
    await counter.page.getByLabel('Discount').fill('100');
    await expect(counter.page.locator('.totals')).toContainText('3500.25');
  } finally {
    await change(original);
  }
});

test('staff wages show worked days and payments privately on a phone', async ({ browser }) => {
  const admin = await as(browser, 'superadmin');
  const username = unique('worker');
  const role = (await api(admin.page, admin.token(), 'GET', '/roles')).items.find(
    (r: { name: string }) => r.name === 'Tailor',
  );
  const created = await api(admin.page, admin.token(), 'POST', '/users', {
    username,
    displayName: 'Daily worker',
    allBranches: true,
    permissions: ['wages.view_own'],
    roleIds: [role.id],
  });
  const page = admin.page;
  await page.locator('.shell__nav').getByRole('link', { name: 'Staff wages' }).click();
  await page.getByLabel('Employee', { exact: true }).selectOption(created.user.id);
  const dialog = page.getByRole('dialog');
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await page.getByRole('button', { name: 'Set rates' }).click();
  await dialog.getByLabel('Amount').fill('850.50');
  await save();
  await page.getByRole('button', { name: 'Mark day worked' }).click();
  await save();
  await expect(page.locator('.wage-row')).toContainText('850.50');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await dialog.getByLabel('Amount').fill('250');
  await save();
  await expect(page.locator('.wage-summary')).toContainText('600.50');
  const worker = await browser.newPage();
  await signIn(worker, 'DEMO1', username, created.temporaryPassword);
  await worker.getByLabel('New password', { exact: true }).fill(username + '-pass-1');
  await worker.getByLabel('Repeat the new password').fill(username + '-pass-1');
  await worker.getByRole('button', { name: 'Save and continue' }).click();
  await waitForShell(worker);
  await worker.locator('.shell__nav').getByRole('link', { name: 'My wages' }).click();
  await expect(worker.locator('.wage-row')).toHaveCount(2);
  await expect(worker.locator('.wage-summary')).toContainText('600.50');
  await expect(worker.getByLabel('Employee', { exact: true })).toHaveCount(0);
  await expect(worker.getByRole('button', { name: 'Record payment' })).toHaveCount(0);
  await worker.setViewportSize({ width: 360, height: 780 });
  await fitsPhone(worker);
  await worker.screenshot({ path: 'test-results/my-wages.png', fullPage: true });
  await worker.locator('.shell__actions button[lang=ur]').click();
  await expect(worker.locator('html')).toHaveAttribute('dir', 'rtl');
  await fitsPhone(worker);
  await worker.locator('.shell__actions button[lang=en]').click();
  await worker.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Set rates' }).click();
  await dialog.getByLabel('Type', { exact: true }).selectOption('piece');
  await dialog.getByLabel('Shalwar Kameez', { exact: true }).fill('100');
  await dialog.getByLabel('Shirt', { exact: true }).fill('200');
  await save();
  await expect(page.locator('.wage-rates')).toContainText('200.00');
  const order = await paidShirt(await as(browser, 'counter1'));
  const card = await workCard(worker, order.receiptNo);
  await card.getByRole('button', { name: 'Accept work' }).click();
  await card.getByRole('button', { name: 'Ready for delivery' }).click();
  await expect(card).toHaveCount(0);
  await worker.locator('.shell__nav').getByRole('link', { name: 'My wages' }).click();
  await expect(worker.locator('.wage-row')).toHaveCount(3);
  await expect(worker.locator('.wage-summary')).toContainText('800.50');
  await page.reload();
  await page.getByLabel('Employee', { exact: true }).selectOption(created.user.id);
  await expect(page.locator('.wage-summary')).toContainText('800.50');
  await page.screenshot({ path: 'test-results/staff-wages.png' });
});

test('an accepted garment has an expandable fabric photo and amount-free tailor slip', async ({
  browser,
}) => {
  const counter = await as(browser, 'counter1');
  const tailor = await as(browser, 'tailor1');
  const order = await paidShirt(counter);
  await counter.page.goto('/orders/' + order.id);
  const cloth = counter.page.locator('.fabric input[type=file]');
  await cloth.setInputFiles({
    name: 'cloth.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      await counter.page.evaluate(() => {
        const cloth = document.createElement('canvas');
        cloth.width = 480;
        cloth.height = 270;
        const brush = cloth.getContext('2d')!;
        brush.fillStyle = '#f6dec1';
        brush.fillRect(0, 0, 480, 270);
        brush.globalAlpha = 0.72;
        for (let i = 0; i < 480; i += 60) {
          brush.fillStyle = '#842145';
          brush.fillRect(i, 0, 22, 270);
          brush.fillRect(0, i, 480, 22);
          brush.fillStyle = '#ad7532';
          brush.fillRect(i + 39, 0, 3, 270);
          brush.fillRect(0, i + 39, 480, 3);
        }
        return cloth.toDataURL().split(',')[1]!;
      }),
      'base64',
    ),
  });
  await expect(counter.page.locator('.fabric__photo')).toBeVisible();
  const page = tailor.page;
  const card = await workCard(page, order.receiptNo);
  await expect(card.getByRole('button', { name: 'Accept work' })).toBeVisible();
  await expect(card.locator('.fabric__photo')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'View tailor slip' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Accept work' }).click();
  await expect(card.locator('.fabric__photo')).toBeVisible();
  await card.getByText('View larger photo').click();
  await expect(page.getByRole('dialog').locator('img')).toBeVisible();
  await page.getByRole('dialog').getByText('Back').click();
  await page.setViewportSize({ width: 360, height: 780 });
  await card.getByRole('button', { name: 'View tailor slip' }).click();
  const slip = page.getByRole('dialog');
  await expect(slip).toContainText(order.receiptNo);
  await expect(slip).toContainText('Shirt');
  await expect(slip).toContainText('Chest');
  await expect(slip.locator('img')).toBeVisible();
  await expect
    .poll(() => slip.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(100);
  await expect(slip).not.toContainText(/1,?500|balance|paid|charge/i);
  await fitsPhone(page);
  await page.screenshot({ path: 'test-results/piece-slip.png' });
});
