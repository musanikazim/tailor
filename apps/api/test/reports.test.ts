/**
 * Messages settings, dashboard and reports (build step 5): MSG-1 to MSG-5,
 * REP-1 to REP-7 and the rule that every dashboard figure matches its report.
 * Sending itself is done by the worker and is checked in the browser test.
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

type Client = ReturnType<typeof as>;

let ctx: TestContext;
let shop: TestShop;
let admin: Client;
let branch: string;
let otherBranch: string;
let shirtVersion: string;
let customerId: string;
let viewer: Client;

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'RP');
  admin = as(ctx, shop.superAdmin);
  const me = await admin.get(`/api/v1/users/${shop.superAdmin.userId}`);
  await admin.patch(`/api/v1/users/${shop.superAdmin.userId}`, {
    version: me.body.version,
    allBranches: true,
    permissions: [
      'customers.view',
      'customers.create',
      'orders.view',
      'orders.create',
      'orders.submit',
      'orders.cancel',
      'orders.edit.details',
      'work.view_all',
      'work.update_status',
      'payments.view',
      'payments.record',
      'payments.refund',
      'payments.reverse',
      'audit.view',
      'dashboard.view',
      'reports.view',
      'reports.export',
      'messages.manage',
    ],
  });
  const made = await admin.post(
    '/api/v1/branches',
    { name: 'Main', address: 'Main road' },
    newKey(),
  );
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  branch = made.body.id;
  otherBranch = (
    await admin.post('/api/v1/branches', { name: 'Other', address: 'Mall road' }, newKey())
  ).body.id;
  for (const [id, prefix] of [
    [branch, 'R'],
    [otherBranch, 'Q'],
  ] as const) {
    await admin.put(`/api/v1/branches/${id}/numbering`, {
      version: null,
      prefix,
      separator: '/',
      length: 3,
      start: 1,
      suffix: '',
      yearlyRestart: false,
    });
  }
  const forms = await admin.get('/api/v1/forms').query({ usable: true });
  shirtVersion = forms.body.items.find((f: { nameEn: string }) => f.nameEn === 'Shirt').published
    .id;
  customerId = (
    await admin.post(
      '/api/v1/customers',
      { name: 'Hamza Ali', phone: '0300 1112223', messageConsent: true },
      newKey(),
    )
  ).body.id;

  // A user with reports but no amounts, in the main branch only.
  const res = await admin.post(
    '/api/v1/users',
    {
      username: 'viewer',
      displayName: 'Viewer',
      branchIds: [branch],
      permissions: ['dashboard.view', 'reports.view'],
    },
    newKey(),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  viewer = as(
    ctx,
    await signIn(ctx, {
      shopCode: shop.code,
      username: 'viewer',
      password: res.body.temporaryPassword,
    }),
  );

  // Two orders in the main branch and one in the other.
  const a = await order(branch, 2, '1000');
  const b = await order(branch, 1, '0');
  await order(otherBranch, 1, '500');
  // Order a: one piece handed over after paying in full. Order b: cancelled.
  await pay(a.id, '2000');
  const [first, second] = a.lines[0]!.pieces.map((p: { id: string }) => p.id);
  await makeReady(first);
  await makeReady(second);
  const current = await admin.get(`/api/v1/orders/${a.id}`);
  const handed = await admin.post(`/api/v1/orders/${a.id}/deliveries`, {
    version: current.body.version,
    pieceIds: [first],
  });
  expect(handed.status, JSON.stringify(handed.body)).toBe(200);
  const bNow = await admin.get(`/api/v1/orders/${b.id}`);
  const cancelled = await admin.post(`/api/v1/orders/${b.id}/cancel`, {
    version: bNow.body.version,
    reason: 'Customer changed mind',
    fabricReturned: true,
  });
  expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
});
afterAll(() => ctx.app.close());

async function order(branchId: string, quantity: number, advance: string) {
  const draft = await admin.post(
    '/api/v1/orders',
    {
      branchId,
      customerId,
      deliveryDate: '2027-02-15',
      ...(advance !== '0' ? { advance: { amount: advance, method: 'cash' } } : {}),
      lines: [
        {
          formVersionId: shirtVersion,
          quantity,
          chargePerPiece: '1500',
          values: {
            shirt_length: { value: '29', unit: 'inch' },
            shirt_chest: { value: '42', unit: 'inch' },
          },
        },
      ],
    },
    newKey(),
  );
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  const res = await admin.post(
    `/api/v1/orders/${draft.body.id}/submit`,
    { version: draft.body.version },
    newKey(),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

async function pay(id: string, amount: string) {
  const res = await admin.post(
    `/api/v1/orders/${id}/payments`,
    { amount, method: 'cash' },
    newKey(),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

async function moveOk(id: string, action: string, extra: object = {}) {
  const current = await admin.get(`/api/v1/work-items/${id}`);
  const res = await admin.post(`/api/v1/work-items/${id}/transitions`, {
    action,
    version: current.body.version,
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

async function makeReady(id: string) {
  await moveOk(id, 'advance', { stitchedBy: 'Akram' });
  const stitched = await moveOk(id, 'advance');
  if (stitched.status === 'awaiting_trial' || stitched.status === 'stitched') {
    await moveOk(id, 'finalize');
  }
  return moveOk(id, 'ready');
}

async function report(client: Client, name: string, query: object = {}) {
  const res = await client.get(`/api/v1/reports/${name}`).query(query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

describe('dashboard figures match their reports', () => {
  it('counts and amounts equal the report totals', async () => {
    const dash = (await admin.get('/api/v1/dashboard')).body;
    const status = await report(admin, 'order-status');
    const payments = await report(admin, 'payments');
    const outstanding = await report(admin, 'outstanding');
    const delivery = await report(admin, 'delivery', { from: dash.from, to: '2027-03-31' });

    expect(dash.counts.totalOrders).toBe(3);
    expect(dash.counts.totalOrders).toBe(status.totals.orders);
    expect(dash.amounts.totalOrderValue).toBe(status.totals.value);
    expect(dash.amounts.totalPaymentsReceived).toBe(payments.totals.amount);
    expect(dash.collections).toEqual({
      today: dash.to,
      dayNet: '3500.00',
      monthNet: payments.totals.amount,
    });
    const past = await admin
      .get('/api/v1/dashboard')
      .query({ from: '2020-01-01', to: '2020-01-01' });
    expect(past.body.amounts.totalPaymentsReceived).toBe('0.00');
    expect(past.body.collections).toEqual(dash.collections);
    expect(dash.amounts.outstanding).toBe(outstanding.totals.balance);
    // Order a: 3000, paid 1000 + 2000. Order c (other branch): 1500, paid 500.
    expect(dash.amounts.totalPaymentsReceived).toBe('3500.00');
    expect(dash.amounts.outstanding).toBe('1000.00');
    // Advances are part of the payments, never added on top.
    expect(dash.amounts.advancePayments).toBe('3500.00');
    expect(dash.counts.pendingOrders).toBe(2);
    expect(dash.counts.readyForDelivery).toBe(1);
    expect(dash.counts.underStitching).toBe(1);
    expect(delivery.rows.length).toBeGreaterThanOrEqual(2);
  });

  it('a cancelled order counts at its kept value and shows in the cancellations report', async () => {
    const status = await report(admin, 'order-status');
    const row = status.rows.find((r: { status: string }) => r.status === 'cancelled');
    expect(row).toEqual({ status: 'cancelled', orders: 1, value: '0.00' });
    const cancelled = await report(admin, 'cancelled');
    expect(cancelled.rows).toHaveLength(1);
    expect(cancelled.rows[0]).toMatchObject({
      kind: 'cancelled',
      reason: 'Customer changed mind',
      fabricReturned: true,
      keptCharge: '0.00',
    });
  });

  it('activity and stitching reports add up', async () => {
    const activity = await report(admin, 'activity');
    expect(activity.totals.orders).toBe(3);
    expect(activity.totals.piecesDelivered).toBe(1);
    expect(activity.totals.payments).toBe('3500.00');
    const stitching = await report(admin, 'stitching');
    expect(stitching.rows).toEqual([
      { stitcher: 'Akram', garment: 'Shirt', pieces: 2, alterations: 0 },
    ]);
  });

  it('the branch filter narrows every figure', async () => {
    const dash = (await admin.get('/api/v1/dashboard').query({ branchId: otherBranch })).body;
    expect(dash.collections).toMatchObject({ dayNet: '500.00', monthNet: '500.00' });
    expect(dash.counts.totalOrders).toBe(1);
    expect(dash.amounts.outstanding).toBe('1000.00');
  });
});

describe('amounts and branches in reports', () => {
  it('a user without payments.view gets no amount columns and no amounts', async () => {
    const dash = (await viewer.get('/api/v1/dashboard')).body;
    expect(dash.amounts).toBeNull();
    expect(dash.collections).toBeNull();
    expect(dash.counts.totalOrders).toBe(2);
    const status = await report(viewer, 'order-status');
    expect(status.columns.map((c: { key: string }) => c.key)).toEqual(['status', 'orders']);
    expect(JSON.stringify(status)).not.toContain('value');
    expect((await viewer.get('/api/v1/reports/payments')).status).toBe(403);
  });

  it('another branch is refused as not found', async () => {
    const res = await viewer.get('/api/v1/dashboard').query({ branchId: otherBranch });
    expect(res.status).toBe(404);
  });

  it('files need reports.export', async () => {
    const res = await viewer
      .get('/api/v1/reports/order-status')
      .set('Accept', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(res.status).toBe(403);
  });

  it('Excel files are valid spreadsheets', async () => {
    const res = await admin
      .get('/api/v1/reports/order-status')
      .set('Accept', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    const bytes = res.body as Buffer;
    expect(bytes.subarray(0, 2).toString()).toBe('PK');
    expect(bytes.toString('latin1')).toContain('xl/worksheets/sheet1.xml');
  });

  it('a too long period is refused', async () => {
    const res = await admin
      .get('/api/v1/reports/activity')
      .query({ from: '2026-01-01', to: '2027-06-01' });
    expect(res.status).toBe(400);
  });
});

describe('message settings (MSG-1 to MSG-5)', () => {
  it('starts with every channel off and the built-in wording', async () => {
    const res = await admin.get('/api/v1/settings/messages');
    expect(res.status).toBe(200);
    expect(res.body.channels.every((c: { enabled: boolean }) => !c.enabled)).toBe(true);
    expect(res.body.templates).toHaveLength(36);
    expect(res.body.templates.every((t: { custom: boolean }) => !t.custom)).toBe(true);
  });

  it('saves channels and wording, and refuses unknown placeholders', async () => {
    const bad = await admin.put('/api/v1/settings/messages', {
      channels: [{ channel: 'sms', enabled: true, provider: 'test' }],
      trialReminderHour: 9,
      templates: [{ event: 'ready', channel: 'sms', language: 'en', body: 'Hi {name}' }],
    });
    expect(bad.status).toBe(400);
    const ok = await admin.put('/api/v1/settings/messages', {
      channels: [{ channel: 'sms', enabled: true, provider: 'test' }],
      trialReminderHour: 9,
      templates: [
        { event: 'ready', channel: 'sms', language: 'en', body: '{customer}, ready: {receipt}' },
      ],
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.trialReminderHour).toBe(9);
    expect(ok.body.channels.find((c: { channel: string }) => c.channel === 'sms').enabled).toBe(
      true,
    );
    const t = ok.body.templates.find(
      (x: { event: string; channel: string; language: string }) =>
        x.event === 'ready' && x.channel === 'sms' && x.language === 'en',
    );
    expect(t).toMatchObject({ custom: true, body: '{customer}, ready: {receipt}' });
    // Back to the built-in wording.
    const reset = await admin.put('/api/v1/settings/messages', {
      channels: [],
      trialReminderHour: 9,
      templates: [{ event: 'ready', channel: 'sms', language: 'en', body: null }],
    });
    expect(reset.status, JSON.stringify(reset.body)).toBe(200);
    expect(
      reset.body.templates.find(
        (x: { event: string; channel: string; language: string }) =>
          x.event === 'ready' && x.channel === 'sms' && x.language === 'en',
      ).custom,
    ).toBe(false);
  });

  it('queues a test message and lists it', async () => {
    const res = await admin.post('/api/v1/messages/test', {
      channel: 'sms',
      language: 'en',
      recipient: '+923001112223',
      body: 'Hello {customer} from {shop}',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const shopName = (await admin.get('/api/v1/settings/shop')).body.name;
    expect(res.body).toMatchObject({
      status: 'queued',
      event: 'test',
      body: `Hello Test from ${shopName}`,
    });
    const list = await admin.get('/api/v1/messages');
    expect(list.body.items.some((m: { id: string }) => m.id === res.body.id)).toBe(true);
    // A failed message can be sent again; it goes back in the queue.
    await ctx.db.inShop(shop.id, (tx) =>
      tx.message.update({ where: { id: res.body.id }, data: { status: 'failed', attempts: 3 } }),
    );
    const again = await admin.post(`/api/v1/messages/${res.body.id}/resend`);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toMatchObject({ status: 'queued', attempts: 0 });
  });

  it('order users only see messages of an order they may open', async () => {
    expect((await viewer.get('/api/v1/messages')).status).toBe(403);
  });

  it('writes the business events the worker sends from', async () => {
    const events = await ctx.db.inShop(shop.id, (tx) =>
      tx.outboxEvent.findMany({ orderBy: { sequence: 'asc' } }),
    );
    const types = events.map((e) => e.type);
    expect(types).toContain('order.submitted');
    expect(types).toContain('payment.received');
    const changes = events.filter((e) => e.type === 'order.status_changed').map((e) => e.payload);
    expect(changes).toContainEqual(expect.objectContaining({ to: 'ready' }));
    expect(changes).toContainEqual(expect.objectContaining({ to: 'cancelled' }));
  });
});

it('nets refunds and reversals exactly once in daily and monthly collections', async () => {
  const o = await order(branch, 1, '100.25');
  const refund = await admin.post(
    `/api/v1/orders/${o.id}/refunds`,
    { amount: '25.05', method: 'cash', reason: 'Returned fabric' },
    newKey(),
  );
  expect(refund.status).toBe(201);
  const audit = await admin.get('/api/v1/audit');
  expect(audit.body.items).toContainEqual(
    expect.objectContaining({
      action: 'payment.refunded',
      newValue: expect.objectContaining({
        receiptNo: o.receiptNo,
        amount: '25.05',
        balance: '1424.80',
      }),
    }),
  );
  const totals = async () => (await admin.get('/api/v1/dashboard')).body.collections;
  expect(await totals()).toMatchObject({ dayNet: '3575.20', monthNet: '3575.20' });
  const reversal = await admin.post(
    `/api/v1/payments/${refund.body.id}/reverse`,
    { reason: 'Incorrect refund' },
    newKey(),
  );
  expect(reversal.status).toBe(201);
  expect(await totals()).toMatchObject({ dayNet: '3600.25', monthNet: '3600.25' });
});
