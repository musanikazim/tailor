/**
 * Orders, receipt numbers, payments and receipts (build step 3):
 * ORD-1 to ORD-6, NUM-1 to NUM-7, PAY-1 to PAY-7, RCP-1, RCP-2, RCP-5,
 * DEL-1, DEL-2 and acceptance tests 1, 2, 7 and 10.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  createPlatformAdmin,
  createShop,
  newKey,
  signIn,
  startApp,
  type TestContext,
  type TestShop,
} from './helpers.js';

let ctx: TestContext;
let shop: TestShop;
let admin: ReturnType<typeof as>;
let mainBranch: string;
let otherBranch: string;
let shirtVersion: string;
let customerId: string;

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'OR');
  admin = as(ctx, shop.superAdmin);
  // The Super Admin has no operational permissions, so give it the ones under test.
  const me = await admin.get(`/api/v1/users/${shop.superAdmin.userId}`);
  await admin.patch(`/api/v1/users/${shop.superAdmin.userId}`, {
    version: me.body.version,
    permissions: [
      'customers.view',
      'customers.create',
      'orders.view',
      'orders.create',
      'orders.submit',
      'orders.delete',
      'payments.view',
      'payments.record',
      'payments.refund',
      'payments.reverse',
      'audit.view',
    ],
  });
  mainBranch = await addBranch('Main');
  otherBranch = await addBranch('Other');
  const forms = await admin.get('/api/v1/forms').query({ usable: true });
  shirtVersion = forms.body.items.find((f: { nameEn: string }) => f.nameEn === 'Shirt').published
    .id;
  const customer = await admin.post(
    '/api/v1/customers',
    { name: 'Ahmed Raza', phone: '0300 1234567', messageConsent: false },
    newKey(),
  );
  expect(customer.status, JSON.stringify(customer.body)).toBe(201);
  customerId = customer.body.id;
  const saved = await admin.put(`/api/v1/branches/${mainBranch}/numbering`, {
    version: null,
    prefix: 'XYZ',
    separator: '/',
    length: 3,
    start: 1,
    suffix: 'A',
    yearlyRestart: true,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
});
afterAll(() => ctx.app.close());

async function addBranch(name: string): Promise<string> {
  const res = await admin.post('/api/v1/branches', { name, address: `${name} road` }, newKey());
  expect(res.status).toBe(201);
  return res.body.id;
}

async function addUser(username: string, extra: object) {
  const res = await admin.post(
    '/api/v1/users',
    { username, displayName: `User ${username}`, ...extra },
    newKey(),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const session = await signIn(ctx, {
    shopCode: shop.code,
    username,
    password: res.body.temporaryPassword,
  });
  return as(ctx, session);
}

const shirtLine = (overrides: object = {}) => ({
  formVersionId: shirtVersion,
  quantity: 3,
  chargePerPiece: '1500',
  values: {
    shirt_length: { value: '29½', unit: 'inch' },
    shirt_chest: { value: '42', unit: 'inch' },
  },
  instructions: 'Double stitch on shoulders',
  ...overrides,
});

/** Acceptance test 1: three shirts at 1,500, discount 500, advance 1,000. */
const threeShirts = (overrides: object = {}) => ({
  branchId: mainBranch,
  customerId,
  trialDate: '2027-01-10',
  deliveryDate: '2027-01-15',
  discount: '500',
  advance: { amount: '1000', method: 'cash' },
  lines: [shirtLine()],
  ...overrides,
});

async function draft(body: object = threeShirts()) {
  const res = await admin.post('/api/v1/orders', body, newKey());
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; version: number };
}

async function submitted(body: object = threeShirts()) {
  const order = await draft(body);
  const res = await admin.post(
    `/api/v1/orders/${order.id}/submit`,
    { version: order.version },
    newKey(),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

/** Every key anywhere in a JSON value. */
function keysOf(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, keys));
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      keysOf(v, keys);
    }
  return keys;
}
const AMOUNT_KEYS = [
  'chargePerPiece',
  'amount',
  'total',
  'totals',
  'paid',
  'balance',
  'discount',
  'advance',
  'currency',
];

describe('number format (NUM-1, NUM-5, decision I3)', () => {
  it('XYZ, slash, 001 and A give XYZ/001/A', async () => {
    const res = await admin.get(`/api/v1/branches/${mainBranch}/numbering`);
    expect(res.body).toMatchObject({ nextReceiptNo: 'XYZ/001/A', issuedAny: false });
  });

  it('refuses a prefix used by another branch, whatever the letter case', async () => {
    const res = await admin.put(`/api/v1/branches/${otherBranch}/numbering`, {
      version: null,
      prefix: 'xyz',
      separator: '-',
      length: 4,
      start: 1,
      suffix: '',
      yearlyRestart: false,
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PREFIX_IN_USE');
  });

  it('allows a yearly restart only with letters or a year token', async () => {
    const base = { version: null, prefix: 'OT', separator: '-', length: 3, start: 1 };
    const bad = await admin.put(`/api/v1/branches/${otherBranch}/numbering`, {
      ...base,
      suffix: 'K1',
      yearlyRestart: true,
    });
    expect(bad.status).toBe(400);
    expect(bad.body.errors).toEqual([
      { field: 'yearlyRestart', message: 'RESTART_NEEDS_LETTERS_OR_YEAR' },
    ]);

    const good = await admin.put(`/api/v1/branches/${otherBranch}/numbering`, {
      ...base,
      suffix: '{YY}',
      yearlyRestart: true,
    });
    expect(good.status).toBe(200);
    const yy = String(new Date().getFullYear() % 100).padStart(2, '0');
    expect(good.body.nextReceiptNo).toBe(`OT-001-${yy}`);
  });
});

describe('drafts (ORD-1 to ORD-5)', () => {
  it('a draft has no receipt number and can be incomplete', async () => {
    const order = await draft(threeShirts({ lines: [shirtLine({ values: {} })], advance: null }));
    const res = await admin.get(`/api/v1/orders/${order.id}`);
    expect(res.body).toMatchObject({ status: 'draft', receiptNo: null, revision: 0 });
  });

  it('refuses a value in the wrong format at once', async () => {
    const res = await admin.post(
      '/api/v1/orders',
      threeShirts({
        lines: [shirtLine({ values: { shirt_chest: { value: '42.3', unit: 'inch' } } })],
      }),
      newKey(),
    );
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      { field: 'lines/0/values/shirt_chest', message: 'NOT_QUARTER_STEP' },
    ]);
  });

  it('refuses delivery before trial (ORD-4)', async () => {
    const res = await admin.post(
      '/api/v1/orders',
      threeShirts({ trialDate: '2027-01-20', deliveryDate: '2027-01-15' }),
      newKey(),
    );
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ field: 'deliveryDate', message: 'BEFORE_TRIAL' }]);
  });

  it('refuses a discount above the charges (PAY-1)', async () => {
    const res = await admin.post('/api/v1/orders', threeShirts({ discount: '4501' }), newKey());
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ field: 'discount', message: 'MORE_THAN_CHARGES' }]);
  });

  it('a bank transfer advance needs a reference (PAY-4)', async () => {
    const res = await admin.post(
      '/api/v1/orders',
      threeShirts({ advance: { amount: '1000', method: 'bank_transfer' } }),
      newKey(),
    );
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ field: 'advance/reference', message: 'REQUIRED' }]);
  });

  it('a draft can be changed and erased', async () => {
    const order = await draft();
    const changed = await admin.patch(`/api/v1/orders/${order.id}`, {
      version: order.version,
      lines: [shirtLine({ quantity: 2 })],
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body.totals.total).toBe('2500.00');
    const erased = await admin.post(`/api/v1/orders/${order.id}/delete`, {
      reason: 'Customer left',
    });
    expect(erased.status).toBe(204);
    expect((await admin.get(`/api/v1/orders/${order.id}`)).status).toBe(404);
  });
});

describe('submit (ORD-6, acceptance test 1)', () => {
  it('three shirts give total 4,000, 3,000 outstanding and three pieces', async () => {
    const order = await submitted();
    expect(order).toMatchObject({
      status: 'in_progress',
      revision: 1,
      totals: {
        activeCharges: '4500.00',
        discountUsed: '500.00',
        total: '4000.00',
        paid: '1000.00',
        balance: '3000.00',
      },
      advance: null,
    });
    expect(order.receiptNo).toMatch(/^XYZ\/\d{3}\/A$/);
    expect(
      order.lines[0].pieces.map((p: { pieceNo: number; quantity: number; status: string }) => [
        p.pieceNo,
        p.quantity,
        p.status,
      ]),
    ).toEqual([
      [1, 3, 'assigned'],
      [2, 3, 'assigned'],
      [3, 3, 'assigned'],
    ]);
    const payments = await admin.get(`/api/v1/orders/${order.id}/payments`);
    expect(payments.body.items).toMatchObject([
      { type: 'payment', amount: '1000.00', method: 'cash' },
    ]);
  });

  it('pressing Submit twice creates one order', async () => {
    const order = await draft();
    const key = newKey();
    const first = await admin.post(
      `/api/v1/orders/${order.id}/submit`,
      { version: order.version },
      key,
    );
    const again = await admin.post(
      `/api/v1/orders/${order.id}/submit`,
      { version: order.version },
      key,
    );
    expect(again.body.receiptNo).toBe(first.body.receiptNo);
    const otherKey = await admin.post(
      `/api/v1/orders/${order.id}/submit`,
      { version: order.version },
      newKey(),
    );
    expect(otherKey.status).toBe(409);
    expect(otherKey.body.code).toBe('ORDER_LOCKED');
    const payments = await admin.get(`/api/v1/orders/${order.id}/payments`);
    expect(payments.body.items).toHaveLength(1);
  });

  it('checks required fields on submit, and uses no number when it fails', async () => {
    const before = await admin.get(`/api/v1/branches/${mainBranch}/numbering`);
    const order = await draft(threeShirts({ lines: [shirtLine({ values: {} })] }));
    const res = await admin.post(
      `/api/v1/orders/${order.id}/submit`,
      { version: order.version },
      newKey(),
    );
    expect(res.status).toBe(400);
    expect(res.body.errors).toContainEqual({
      field: 'lines/0/values/shirt_length',
      message: 'REQUIRED',
    });
    const after = await admin.get(`/api/v1/branches/${mainBranch}/numbering`);
    expect(after.body.nextNumber).toBe(before.body.nextNumber);
  });

  it('refuses when the branch has no number format', async () => {
    const third = await addBranch('Third');
    const order = await draft(threeShirts({ branchId: third }));
    const res = await admin.post(
      `/api/v1/orders/${order.id}/submit`,
      { version: order.version },
      newKey(),
    );
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NO_NUMBER_FORMAT');
  });

  it('50 orders sent together get 50 numbers in sequence, with no repeats (NUM-2)', async () => {
    const drafts = await Promise.all(Array.from({ length: 50 }, () => draft()));
    const results = await Promise.all(
      drafts.map((d) =>
        admin.post(`/api/v1/orders/${d.id}/submit`, { version: d.version }, newKey()),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(50).fill(200));
    const numbers = results
      .map((r) => Number(r.body.receiptNo.split('/')[1]))
      .sort((a, b) => a - b);
    for (const [index, result] of results.entries()) {
      expect(result.body).toMatchObject({
        id: drafts[index]!.id,
        version: drafts[index]!.version + 1,
        revision: 1,
        advance: null,
        totals: { total: '4000.00', paid: '1000.00', balance: '3000.00' },
      });
      expect(result.body.lines[0].pieces).toHaveLength(3);
    }
    expect(new Set(numbers).size).toBe(50);
    expect(numbers[49]! - numbers[0]!).toBe(49);
  }, 60_000);
});

describe('payments (PAY-3 to PAY-7)', () => {
  it('records part payments up to the balance, and refuses more', async () => {
    const order = await submitted();
    const tooMuch = await admin.post(
      `/api/v1/orders/${order.id}/payments`,
      { amount: '3000.01', method: 'cash' },
      newKey(),
    );
    expect(tooMuch.status).toBe(422);
    expect(tooMuch.body).toMatchObject({ code: 'AMOUNT_TOO_HIGH', limit: '3000.00' });

    const part = await admin.post(
      `/api/v1/orders/${order.id}/payments`,
      { amount: '1000', method: 'card' },
      newKey(),
    );
    expect(part.status).toBe(201);
    const noRef = await admin.post(
      `/api/v1/orders/${order.id}/payments`,
      { amount: '10', method: 'bank_transfer' },
      newKey(),
    );
    expect(noRef.status).toBe(400);
    const read = await admin.get(`/api/v1/orders/${order.id}`);
    expect(read.body.totals).toMatchObject({ paid: '2000.00', balance: '2000.00' });
  });

  it('refunds no more than was received, with a reason', async () => {
    const order = await submitted();
    const tooMuch = await admin.post(
      `/api/v1/orders/${order.id}/refunds`,
      { amount: '1000.01', method: 'cash', reason: 'Fabric returned' },
      newKey(),
    );
    expect(tooMuch.status).toBe(422);
    const ok = await admin.post(
      `/api/v1/orders/${order.id}/refunds`,
      { amount: '400', method: 'cash', reason: 'Fabric returned' },
      newKey(),
    );
    expect(ok.status).toBe(201);
    expect((await admin.get(`/api/v1/orders/${order.id}`)).body.totals.paid).toBe('600.00');
  });

  it('corrects a mistake with a reversal, once', async () => {
    const order = await submitted();
    const [advance] = (await admin.get(`/api/v1/orders/${order.id}/payments`)).body.items;
    const reversed = await admin.post(
      `/api/v1/payments/${advance.id}/reverse`,
      { reason: 'Typed twice' },
      newKey(),
    );
    expect(reversed.status).toBe(201);
    expect(reversed.body).toMatchObject({
      type: 'reversal',
      amount: '1000.00',
      reversesId: advance.id,
    });
    const again = await admin.post(
      `/api/v1/payments/${advance.id}/reverse`,
      { reason: 'Typed twice' },
      newKey(),
    );
    expect(again.status).toBe(400);
    const ofReversal = await admin.post(
      `/api/v1/payments/${reversed.body.id}/reverse`,
      { reason: 'No' },
      newKey(),
    );
    expect(ofReversal.status).toBe(400);
    const list = await admin.get(`/api/v1/orders/${order.id}/payments`);
    expect(list.body.items[0].reversedById).toBe(reversed.body.id);
    expect((await admin.get(`/api/v1/orders/${order.id}`)).body.totals.balance).toBe('4000.00');
  });
});

describe('delete (DEL-1, DEL-2, NUM-3, acceptance test 7)', () => {
  it('refuses until payments are reversed, and never reuses the number', async () => {
    const order = await submitted();
    const refused = await admin.post(`/api/v1/orders/${order.id}/delete`, {
      reason: 'Typed by mistake',
    });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('PAYMENTS_EXIST');

    const [advance] = (await admin.get(`/api/v1/orders/${order.id}/payments`)).body.items;
    await admin.post(
      `/api/v1/payments/${advance.id}/reverse`,
      { reason: 'Order typed by mistake' },
      newKey(),
    );
    const deleted = await admin.post(`/api/v1/orders/${order.id}/delete`, {
      reason: 'Typed by mistake',
    });
    expect(deleted.status).toBe(204);
    expect((await admin.get(`/api/v1/orders/${order.id}`)).status).toBe(404);

    const deletedNo = Number(order.receiptNo.split('/')[1]);
    const next = await submitted();
    expect(Number(next.receiptNo.split('/')[1])).toBe(deletedNo + 1);
  });
});

describe('number series changes (decision I3)', () => {
  it('refuses a format that would repeat a used number, and keeps the old series', async () => {
    const current = await admin.get(`/api/v1/branches/${mainBranch}/numbering`);
    const clash = await admin.put(`/api/v1/branches/${mainBranch}/numbering`, {
      version: current.body.version,
      prefix: 'xyz',
      separator: '-',
      length: 4,
      start: 1,
      suffix: 'a',
      yearlyRestart: true,
    });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('NUMBER_CLASH');

    const moved = await admin.put(`/api/v1/branches/${mainBranch}/numbering`, {
      version: current.body.version,
      prefix: 'XYZ',
      separator: '-',
      length: 4,
      start: current.body.nextNumber,
      suffix: 'A',
      yearlyRestart: true,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.id).not.toBe(current.body.id);
    expect(moved.body.issuedAny).toBe(false);
  });

  it('moves the suffix on at the first submit of a new year (NUM-4)', async () => {
    const before = await admin.get(`/api/v1/branches/${mainBranch}/numbering`);
    // Pretend the active series was opened last year.
    await ctx.db.inShop(shop.id, (tx) =>
      tx.numberSeries.updateMany({
        where: { branchId: mainBranch, active: true },
        data: { year: { decrement: 1 } },
      }),
    );
    const order = await submitted();
    // Same start number as the series it replaces, with the next letter.
    expect(order.receiptNo).toBe(`XYZ-${String(before.body.start).padStart(4, '0')}-B`);
  });
});

describe('who sees what (acceptance test 10, TSD "Hiding amounts")', () => {
  it('staff of another branch do not see the order', async () => {
    const order = await submitted();
    const other = await addUser('otherclerk', {
      branchIds: [otherBranch],
      permissions: ['orders.view', 'payments.view'],
    });
    expect((await other.get(`/api/v1/orders/${order.id}`)).status).toBe(404);
    const list = await other.get('/api/v1/orders');
    expect(list.body.items).toEqual([]);
  });

  it('users without payments.view get the order with no amount field at all', async () => {
    const order = await submitted();
    const viewer = await addUser('viewer', {
      branchIds: [mainBranch],
      permissions: ['orders.view'],
    });
    const res = await viewer.get(`/api/v1/orders/${order.id}`);
    expect(res.body.view).toBe('work');
    const keys = keysOf(res.body);
    for (const key of AMOUNT_KEYS) expect(keys.has(key), key).toBe(false);
    expect((await viewer.get(`/api/v1/orders/${order.id}/receipts/customer`)).status).toBe(403);
  });

  it('finds an order by receipt number, whatever the separator or zeros', async () => {
    const order = await submitted();
    const [, number] = order.receiptNo.split(/[-/]/);
    const res = await admin.get('/api/v1/orders').query({ q: `xyz ${Number(number)} b` });
    expect(res.body.items.map((o: { id: string }) => o.id)).toContain(order.id);
  });
});

describe('receipts (RCP-1, RCP-2, RCP-5, acceptance test 2)', () => {
  it('the tailor slip shows every measurement and no amount', async () => {
    const order = await submitted();
    const res = await admin.get(`/api/v1/orders/${order.id}/receipts/tailor`);
    expect(res.status).toBe(200);
    const keys = keysOf(res.body);
    for (const key of AMOUNT_KEYS) expect(keys.has(key), key).toBe(false);
    const items = res.body.garments[0].groups.flatMap((g: { items: unknown[] }) => g.items);
    expect(items).toContainEqual({ label: 'Length', value: '29½"', changed: false });
    expect(res.body.garments[0].pieces).toEqual(['1 of 3', '2 of 3', '3 of 3']);
    expect(res.body.qrUrl).toBe(`http://localhost:8080/orders/${order.id}`);
  });

  it('the customer receipt shows the amounts and no measurements', async () => {
    const order = await submitted();
    const res = await admin
      .get(`/api/v1/orders/${order.id}/receipts/customer`)
      .query({ lang: 'ur' });
    expect(res.body).toMatchObject({
      language: 'ur',
      customerName: 'Ahmed Raza',
      garments: [{ name: 'شرٹ', quantity: 3, chargePerPiece: '1500.00', amount: '4500.00' }],
      totals: { total: '4000.00', balance: '3000.00' },
    });
    expect(JSON.stringify(res.body)).not.toContain('29½');
    expect(keysOf(res.body).has('groups')).toBe(false);
  });

  it('a reprint is marked Copy and logged (RCP-5)', async () => {
    const order = await submitted();
    const first = await admin.post(`/api/v1/orders/${order.id}/receipts/customer/prints`);
    const second = await admin.post(`/api/v1/orders/${order.id}/receipts/customer/prints`);
    expect(first.body).toEqual({ copy: false, printCount: 1 });
    expect(second.body).toEqual({ copy: true, printCount: 2 });
    const audit = await admin.get('/api/v1/audit');
    expect(audit.body.items.map((e: { action: string }) => e.action)).toContain(
      'receipt.reprinted',
    );
  });
});

describe('printed settings and form pictures', () => {
  it('uses separate languages and the latest shop settings on an existing order (SHP-1, SHP-6)', async () => {
    const order = await submitted();
    const settings = await admin.get('/api/v1/settings/shop');
    const saved = await admin.patch('/api/v1/settings/shop', {
      version: settings.body.version,
      customerReceiptLanguage: 'en',
      tailorReceiptLanguage: 'ur',
      dateFormat: 'MM/DD/YYYY',
      receiptFooter: 'Thank you',
    });
    expect(saved.status).toBe(200);
    const path = `/api/v1/orders/${order.id}/receipts/`;
    for (const [kind, language] of [
      ['customer', 'en'],
      ['tailor', 'ur'],
    ]) {
      const r = await admin.get(path + kind);
      expect(r.body).toMatchObject({
        language,
        shop: { dateFormat: 'MM/DD/YYYY', receiptFooter: 'Thank you' },
      });
    }
    expect((await admin.get(path + 'tailor?lang=en')).body.language).toBe('en');
  });
  it('saves a required image for the tailor only and refuses unrelated IDs (FRM-3, SEC-1)', async () => {
    const field = await admin.post(
      '/api/v1/fields',
      { key: 'design_photo', type: 'image', labelEn: 'Design', labelUr: 'ڈیزائن' },
      newKey(),
    );
    expect(field.status, JSON.stringify(field.body)).toBe(201);
    const form = await admin.post(
      '/api/v1/forms',
      {
        nameEn: 'Photo form',
        layout: {
          groups: [
            { titleEn: 'Style', titleUr: null, fields: [{ key: 'design_photo', required: true }] },
          ],
        },
      },
      newKey(),
    );
    expect(form.status, JSON.stringify(form.body)).toBe(201);
    const version = await admin.post(
      `/api/v1/forms/${form.body.id}/versions`,
      { version: form.body.version },
      newKey(),
    );
    expect(version.status).toBe(201);
    const body = (id: string) =>
      threeShirts({
        lines: [shirtLine({ formVersionId: version.body.id, values: { design_photo: id } })],
      });
    expect((await admin.post('/api/v1/orders', body(customerId), newKey())).status).toBe(404);
    expect((await admin.post('/api/v1/orders', body('bad'), newKey())).status).toBe(400);
    const file = await ctx.http
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${shop.superAdmin.token}`)
      .set('Idempotency-Key', newKey())
      .field('purpose', 'fabric')
      .attach(
        'file',
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64',
        ),
        'sample.png',
      );
    expect(file.status, JSON.stringify(file.body)).toBe(201);
    const order = await submitted(body(file.body.id));
    const path = `/api/v1/orders/${order.id}/receipts/`;
    expect((await admin.get(path + 'tailor')).body.garments[0].groups[0].items[0]).toMatchObject({
      imageFileId: file.body.id,
      value: '',
    });
    expect(JSON.stringify((await admin.get(path + 'customer')).body)).not.toContain(file.body.id);
  });
});

it('prints a shirt and pants on the same receipt (ORD-1)', async () => {
  const forms = await admin.get('/api/v1/forms').query({ usable: true });
  const pants = forms.body.items.find((form: { nameEn: string }) => form.nameEn === 'Pants');
  const order = await submitted(
    threeShirts({
      lines: [
        shirtLine({ quantity: 1 }),
        {
          formVersionId: pants.published.id,
          quantity: 1,
          chargePerPiece: '1200',
          values: { pants_length: { value: '40', unit: 'inch' } },
        },
      ],
    }),
  );
  const receipt = await admin
    .get(`/api/v1/orders/${order.id}/receipts/customer`)
    .query({ lang: 'en' });
  expect(receipt.status).toBe(200);
  expect(receipt.body).toMatchObject({
    receiptNo: order.receiptNo,
    garments: [
      { name: 'Shirt', quantity: 1, amount: '1500.00' },
      { name: 'Pants', quantity: 1, amount: '1200.00' },
    ],
    totals: { total: '2200.00', balance: '1200.00' },
  });
});

describe('NUM-4 year suffix and independent restart policy', () => {
  it.each([
    ['{YYYY}', false, 'LONG'],
    ['{YY}', false, 'SHORT'],
    ['{YYYY}', true, 'RESET'],
    ['{YY}', true, 'RESTART'],
  ] as const)(
    'updates %s with restart %s on concurrent first orders',
    async (suffix, yearlyRestart, prefix) => {
      const path = `/api/v1/branches/${mainBranch}/numbering`;
      const current = await admin.get(path);
      const format = { prefix, separator: '-', length: 3, start: 7, suffix, yearlyRestart };
      const saved = await admin.put(path, { ...format, version: current.body.version });
      expect(saved.status).toBe(200);
      const year = saved.body.currentSuffix;
      const previous = String(Number(year) - 1).padStart(year.length, '0');
      // Simulate a series which issued 007 through 009 last year.
      await ctx.db.inShop(shop.id, (tx) =>
        tx.numberSeries.update({
          where: { id: saved.body.id },
          data: {
            year: { decrement: 1 },
            suffixValue: previous,
            suffixKey: previous,
            nextNumber: 10,
          },
        }),
      );
      const first = yearlyRestart ? 7 : 10;
      const receipt = (n: number) => `${prefix}-${String(n).padStart(3, '0')}-${year}`;
      const preview = await admin.get(path);
      expect(preview.body).toMatchObject({
        nextNumber: first,
        currentSuffix: year,
        nextReceiptNo: receipt(first),
      });
      const orders = await Promise.all([submitted(), submitted()]);
      expect(orders.map((o) => o.receiptNo).sort()).toEqual([receipt(first), receipt(first + 1)]);
      const after = await admin.get(path);
      expect(after.body).toMatchObject({ yearlyRestart, nextReceiptNo: receipt(first + 2) });
      const changed = await admin.put(path, {
        ...format,
        version: after.body.version,
        yearlyRestart: !yearlyRestart,
      });
      expect(changed.body).toMatchObject({
        yearlyRestart: !yearlyRestart,
        nextReceiptNo: receipt(first + 2),
      });
      expect((await submitted()).receiptNo).toBe(receipt(first + 2));
      expect((await admin.get('/api/v1/orders/' + orders[0].id)).body.receiptNo).toBe(
        orders[0].receiptNo,
      );
    },
  );
});

it('prices new pieces, copies and open drafts at the current rate without changing issued receipts', async () => {
  const issued = await submitted();
  const open = await draft();
  const shirt = (await admin.get('/api/v1/forms').query({ usable: true })).body.items.find(
    (f: { nameEn: string }) => f.nameEn === 'Shirt',
  );
  const path = '/api/v1/forms/' + shirt.id + '/charge';
  const input = { defaultCharge: '3600.25', version: shirt.version };
  const counter = await addUser('rateviewer', {
    allBranches: true,
    permissions: ['forms.view', 'orders.create', 'payments.view'],
  });
  expect((await counter.patch(path, input)).status).toBe(403);
  expect((await admin.patch(path, { ...input, defaultCharge: 3600 })).status).toBe(400);
  const saved = await admin.patch(path, input);
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect((await admin.patch(path, input)).status).toBe(409);
  const price = async (id: string) =>
    (await admin.get('/api/v1/orders/' + id)).body.lines[0].chargePerPiece;
  expect(await price(issued.id)).toBe('1500.00');
  expect(await price(open.id)).toBe('3600.25');
  expect(
    (await admin.post('/api/v1/orders/' + open.id + '/submit', { version: open.version }, newKey()))
      .status,
  ).toBe(409);
  expect(await price((await draft()).id)).toBe('3600.25');
  const copy = await admin.post(
    '/api/v1/orders/' + issued.id + '/copy',
    { branchId: mainBranch },
    newKey(),
  );
  expect(copy.body.lines[0].chargePerPiece).toBe('3600.25');
  expect((await counter.get('/api/v1/forms')).body.items).toContainEqual(
    expect.objectContaining({ id: shirt.id, defaultCharge: '3600.25' }),
  );
  const roles = await admin.get('/api/v1/roles');
  const role = roles.body.items.find((r: { name: string }) => r.name === 'Tailor');
  const tailor = await addUser('rateworker', {
    allBranches: true,
    roleIds: [role.id],
    permissions: ['forms.view'],
  });
  expect(JSON.stringify((await tailor.get('/api/v1/forms')).body)).not.toContain('defaultCharge');
  const editor = await addUser('rateeditor', {
    allBranches: true,
    permissions: ['forms.view', 'orders.edit.charges'],
  });
  expect(
    (await editor.patch(path, { version: saved.body.version, defaultCharge: null })).status,
  ).toBe(200);
});
