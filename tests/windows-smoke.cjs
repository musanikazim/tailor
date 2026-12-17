/* eslint-disable @typescript-eslint/no-require-imports */
// Only for disposable, freshly installed Windows CI machines.
const { join } = require('node:path');
const root = process.env.FINTIZAN_TEST_ROOT || join(process.env.ProgramFiles, 'Fintizan Tailor');
const { chromium } = require(join(root, 'current', 'worker', 'node_modules', 'playwright-core'));
const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const path = join(process.env.RUNNER_TEMP, 'windows-smoke.json');
const site = 'http://localhost:17480';
const state = existsSync(path)
  ? JSON.parse(readFileSync(path))
  : {
      temp: readFileSync(join(root, 'Store', 'first.txt'), 'utf8')
        .trim()
        .split(/\s+/)
        .at(-1),
    };
function save() {
  writeFileSync(path, JSON.stringify(state), { mode: 0o600 });
}
let browser;
async function login(username, shop) {
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);
  let token;
  page.on('request', (r) => {
    if (r.url().includes('/api/v1/') && r.headers().authorization)
      token = r.headers().authorization;
  });
  page.on('response', (r) => {
    if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
  });
  page.on('pageerror', (err) => console.log(err.message.slice(0, 90)));
  await page.goto(site);
  const field = (key, text) => page.locator('input[name=' + key + ']').fill(text);
  if (shop) await field('shopCode', shop);
  else await page.getByRole('checkbox').check();
  await field('username', username);
  await field('password', state[username] || state.temp);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  if (!state[username]) {
    const pass = randomUUID() + 'Z8!';
    await field('newPassword', pass);
    await field('confirmPassword', pass);
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.locator('.shell').waitFor();
    state[username] = pass;
    save();
  }
  await page.locator('.shell').waitFor();
  console.log('Signed in', username);
  async function api(method, route, data, opts = {}) {
    const r = await page.request.fetch(site + '/api/v1' + route, {
      method,
      headers: { Authorization: token, 'Idempotency-Key': randomUUID(), ...opts.headers },
      data,
      multipart: opts.multipart,
    });
    if (!r.ok()) throw Error(route + ' ' + r.status() + ' ');
    if (opts.headers?.Accept === 'application/pdf') return r.body();
    return r.json();
  }
  return { page, api };
}
(async () => {
  browser = await chromium.launch({ channel: 'msedge' });
  if (!state.shop) {
    const { page } = await login('platform');
    await page.goto(site + '/platform/shops');
    await page.getByRole('button', { name: 'New shop' }).click();
    for (const [key, text] of Object.entries({
      code: 'PILOT',
      name: 'QA Tailors',
      displayName: 'Shop Admin',
      username: 'manager',
    }))
      await page.locator('input[name=' + key + ']').fill(text);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.locator('.tl-secret:visible').waitFor();
    state.temp = (await page.locator('.tl-secret:visible').innerText()).trim();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy password' }).click();
    await page.getByText(/Password copied/).waitFor();
    const matches = await page.evaluate(async (pw) => {
      const ok = (await navigator.clipboard.readText()) === pw;
      await navigator.clipboard.writeText('');
      return ok;
    }, state.temp);
    assert.ok(matches, 'Copied password did not match');
    state.shop = 'PILOT';
    save();
    await page.close();
  }
  if (!state.staff) {
    const { page, api } = await login('manager', state.shop);
    const branches = (await api('GET', '/branches')).items;
    const branch =
      branches[0] || (await api('POST', '/branches', { name: 'Main', address: 'Main Road' }));
    if (!state.number) {
      await page.locator('.shell__nav').getByRole('link', { name: 'Branches' }).click();
      await page
        .getByRole('row')
        .filter({ hasText: branch.name })
        .getByRole('button', { name: 'Edit' })
        .first()
        .click();
      const card = page.locator('section.tl-card').filter({ hasText: 'Receipt numbers' });
      await card.getByLabel('Prefix').fill('MB');
      await card.getByLabel('Suffix', { exact: true }).fill('{YYYY}');
      assert.equal(await card.getByRole('checkbox').isChecked(), false);
      await card.getByRole('button', { name: 'Save' }).click();
      await card.getByText('Saved', { exact: true }).waitFor();
      const series = await api('GET', '/branches/' + branch.id + '/numbering');
      assert.equal(series.yearlyRestart, false);
      assert.match(series.nextReceiptNo, /^MB\/001\/\d{4}$/);
      state.number = true;
      save();
    }
    const settings = await api('GET', '/settings/shop');
    await api('PATCH', '/settings/shop', {
      version: settings.version,
      receiptFooter: 'PILOT QA',
      dateFormat: 'YYYY-MM-DD',
      customerReceiptLanguage: 'en',
      tailorReceiptLanguage: 'ur',
    });
    const user = await api('POST', '/users', {
      username: 'counter',
      displayName: 'Test Counter',
      branchIds: [branch.id],
      permissions: [
        'customers.view',
        'customers.create',
        'forms.view',
        'orders.view',
        'orders.create',
        'orders.submit',
        'payments.view',
        'payments.record',
      ],
    });
    state.temp = user.temporaryPassword;
    state.staff = true;
    save();
    await page.close();
  }
  const { page, api } = await login('counter', state.shop);
  if (!state.order) {
    await page.locator('.shell__nav').getByRole('link', { name: 'New order' }).click();
    await page.getByRole('button', { name: 'New customer' }).click();
    await page.getByLabel('Phone').fill('0345' + String(Date.now()).slice(-7));
    await page.getByLabel('Name').fill('Test Buyer');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Test Buyer').first().waitFor();
    await page.getByLabel('Garment').selectOption({ label: 'Shirt' });
    for (const [name, value] of [
      ['Quantity', '3'],
      ['Charge per piece', '1500'],
      ['Length *', '29½'],
      ['Chest', '42'],
      ['Delivery date *', '2027-03-14'],
      ['Discount', '500'],
      ['Advance', '1000'],
    ])
      await page.getByLabel(name).fill(value);
    await page.getByRole('button', { name: 'Submit' }).click();
    await page.getByText(/Order submitted/).waitFor();
    state.order = new URL(page.url()).pathname.split('/').pop();
    save();
  }
  const route = '/orders/' + state.order;
  const result = await api('GET', route);
  assert.equal(result.totals.balance, '3000.00');
  assert.equal(result.lines[0].pieces.length, 3);
  console.log('Validated', result.receiptNo);
  for (const [kind, lang] of [
    ['customer', 'en'],
    ['tailor', 'ur'],
  ]) {
    const url = route + '/receipts/' + kind;
    const json = await api('GET', url);
    assert.equal(json.language, lang);
    assert.equal(json.shop.receiptFooter, 'PILOT QA');
    const pdf = await api('GET', url, undefined, { headers: { Accept: 'application/pdf' } });
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.ok(pdf.length > 10000);
    console.log(kind, lang, pdf.length);
  }
  console.log('Shop check passed');
})()
  .catch((err) => {
    console.error('::error::' + err.message.split('\n')[0].slice(0, 160));
    process.exitCode = 1;
  })
  .finally(async () => browser?.close());
