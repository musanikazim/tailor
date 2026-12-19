/**
 * Work list, stages, alterations, cancellation, delivery and revisions
 * (build step 4): WRK-1 to WRK-8, CAN-1 to CAN-3, PAY-8, ORD-7, decisions C1,
 * C2 and C5, and acceptance tests 3, 4, 5 and 6.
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
let shirtVersion: string;
let customerId: string;
let tailorRole: string;
let tailor1: Client & { userId: string };
let tailor2: Client & { userId: string };
let counter: Client;

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'WK');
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
      'orders.edit.details',
      'orders.edit.measurements',
      'orders.edit.charges',
      'orders.cancel',
      'work.view_all',
      'work.update_status',
      'work.assign',
      'work.alter',
      'work.undo',
      'payments.view',
      'payments.record',
      'payments.deliver_with_balance',
    ],
  });
  const created = await admin.post(
    '/api/v1/branches',
    { name: 'Main', address: 'Main road' },
    newKey(),
  );
  branch = created.body.id;
  await admin.put(`/api/v1/branches/${branch}/numbering`, {
    version: null,
    prefix: 'W',
    separator: '/',
    length: 3,
    start: 1,
    suffix: '',
    yearlyRestart: false,
  });
  const forms = await admin.get('/api/v1/forms').query({ usable: true });
  shirtVersion = forms.body.items.find((f: { nameEn: string }) => f.nameEn === 'Shirt').published
    .id;
  const customer = await admin.post(
    '/api/v1/customers',
    { name: 'Bilal Khan', phone: '0300 7654321', messageConsent: false },
    newKey(),
  );
  customerId = customer.body.id;
  const roles = await admin.get('/api/v1/roles').query({ limit: 50 });
  tailorRole = roles.body.items.find((r: { name: string }) => r.name === 'Tailor').id;

  tailor1 = await addUser('tailor1', { roleIds: [tailorRole], branchIds: [branch] });
  tailor2 = await addUser('tailor2', { roleIds: [tailorRole], branchIds: [branch] });
  // Counter staff as in the starter role, plus alterations, without delivering on credit.
  counter = await addUser('counter1', {
    branchIds: [branch],
    permissions: [
      'orders.view',
      'work.view_assigned',
      'work.update_status',
      'work.alter',
      'payments.view',
      'payments.record',
    ],
  });
});
afterAll(() => ctx.app.close());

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
  return Object.assign(as(ctx, session), { userId: res.body.user.id as string });
}

/** Acceptance test 1's order, submitted. Trial optional. */
async function order(overrides: object = {}) {
  const draft = await admin.post(
    '/api/v1/orders',
    {
      branchId: branch,
      customerId,
      deliveryDate: '2027-02-15',
      discount: '500',
      advance: { amount: '1000', method: 'cash' },
      lines: [
        {
          formVersionId: shirtVersion,
          quantity: 3,
          chargePerPiece: '1500',
          values: {
            shirt_length: { value: '29', unit: 'inch' },
            shirt_chest: { value: '42', unit: 'inch' },
          },
        },
      ],
      ...overrides,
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
  return res.body as {
    id: string;
    version: number;
    status: string;
    lines: { pieces: { id: string; version: number; status: string }[] }[];
  };
}

const pieceIds = (o: Awaited<ReturnType<typeof order>>) => o.lines[0]!.pieces.map((p) => p.id);

async function item(client: Client, id: string) {
  const res = await client.get(`/api/v1/work-items/${id}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

async function move(client: Client, id: string, action: string, extra: object = {}) {
  const current = await item(admin, id);
  return client.post(`/api/v1/work-items/${id}/transitions`, {
    action,
    version: current.version,
    ...extra,
  });
}

async function moveOk(client: Client, id: string, action: string, extra: object = {}) {
  const res = await move(client, id, action, extra);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

async function alter(client: Client, id: string, body: object) {
  const current = await item(admin, id);
  const res = await client.post(`/api/v1/work-items/${id}/alterations`, {
    version: current.version,
    ...body,
  });
  return res;
}

/** Takes a piece from Assigned to Ready for delivery. */
async function makeReady(id: string) {
  await moveOk(admin, id, 'advance', { stitchedBy: 'Akram' });
  const stitched = await moveOk(admin, id, 'advance');
  if (stitched.status === 'awaiting_trial' || stitched.status === 'stitched') {
    await moveOk(admin, id, 'finalize');
  }
  return moveOk(admin, id, 'ready');
}

async function getOrder(id: string) {
  const res = await admin.get(`/api/v1/orders/${id}`);
  expect(res.status).toBe(200);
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

async function deliver(client: Client, orderId: string, pieces: string[], reason?: string) {
  const current = await getOrder(orderId);
  return client.post(`/api/v1/orders/${orderId}/deliveries`, {
    version: current.version,
    pieceIds: pieces,
    ...(reason ? { reason } : {}),
  });
}

describe('work list and queues (WRK-1, WRK-4)', () => {
  it('reserves manual work and counts only the right tailor’s active and completed pieces (WRK-2)', async () => {
    await addUser('elsewhere', { roleIds: [tailorRole], branchIds: [] });
    const lookup = await counter.get('/api/v1/stitchers').query({ branchId: branch });
    expect(lookup.status).toBe(200);
    expect(lookup.body.tailors).toEqual(['User tailor1', 'User tailor2']);
    expect(
      (
        await counter
          .get('/api/v1/stitchers')
          .query({ branchId: '00000000-0000-4000-8000-000000000001' })
      ).status,
    ).toBe(403);
    const [id] = pieceIds(await order());
    const result = await moveOk(counter, id!, 'advance', { stitchedBy: lookup.body.tailors[1] });
    expect(result).toMatchObject({
      stitchedBy: 'User tailor2',
      assigneeId: tailor2.userId,
      status: 'in_stitching',
    });
    expect(
      (
        await counter.post('/api/v1/work-items/' + id + '/assign', {
          version: result.version,
          assigneeId: tailor2.userId,
        })
      ).status,
    ).toBe(403);
    const queue = await tailor2.get('/api/v1/work-items').query({ queue: 'unassigned' });
    expect(queue.body.items.map((i: { id: string }) => i.id)).not.toContain(id);
    expect((await tailor1.get('/api/v1/work-items/' + id)).status).toBe(404);
    expect(
      (
        await tailor1.post('/api/v1/work-items/' + id + '/assign', {
          version: result.version,
          assigneeId: tailor1.userId,
        })
      ).status,
    ).toBe(404);
    const overview = async (who: Client, queue: string) => {
      const res = await who.get('/api/v1/work-items/overview').query({ branchId: branch, queue });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(JSON.stringify(res.body)).not.toMatch(/amount|charge|discount|balance/i);
      return res.body;
    };
    expect(await overview(tailor2, 'mine')).toMatchObject({
      mine: { orders: 1, pieces: 1 },
      unassigned: { orders: 1, pieces: 2 },
      items: [{ id }],
    });
    expect((await overview(tailor1, 'mine')).items).toEqual([]);
    await moveOk(tailor2, id!, 'finish');
    expect(await overview(tailor2, 'completed')).toMatchObject({
      mine: { orders: 0, pieces: 0 },
      completed: { orders: 1, pieces: 1 },
      items: [{ id, completedAt: expect.any(String) }],
    });
    expect((await overview(tailor1, 'completed')).items).toEqual([]);
    for (const period of ['month', 'last30', 'all', 'custom']) {
      const history = await tailor2.get('/api/v1/work-items/overview').query({
        branchId: branch,
        queue: 'completed',
        period,
        ...(period === 'custom' ? { from: '2000-01-01', to: '2000-01-31' } : {}),
      });
      expect(history.body.completed.pieces).toBe(period === 'custom' ? 0 : 1);
      expect(history.body.items).toHaveLength(period === 'custom' ? 0 : 1);
    }
    expect(
      (
        await tailor1
          .get('/api/v1/work-items/overview')
          .query({ branchId: '00000000-0000-4000-8000-000000000001' })
      ).status,
    ).toBe(403);
  });

  it('routes only unclaimed branch work and serializes competing tailor claims', async () => {
    const clerk = await addUser('dispatcher', {
      branchIds: [branch],
      permissions: ['orders.view', 'orders.submit', 'work.update_status'],
    });
    const [a, b] = pieceIds(await order());
    const assign = async (client: Client, id: string, assigneeId: string, version: number) =>
      client.post('/api/v1/work-items/' + id + '/assign', { version, assigneeId });
    const v = (await item(admin, a!)).version;
    expect((await assign(clerk, a!, clerk.userId, v)).status).toBe(403);
    const routed = await assign(clerk, a!, tailor2.userId, v);
    expect(routed.status).toBe(200);
    expect(routed.body.assigneeId).toBe(tailor2.userId);
    expect((await assign(clerk, a!, tailor1.userId, routed.body.version)).status).toBe(403);
    expect((await tailor1.get('/api/v1/work-items/' + a)).status).toBe(404);
    const version = (await item(admin, b!)).version;
    const claims = await Promise.all(
      [tailor1, tailor2].map((t) => assign(t, b!, t.userId, version)),
    );
    expect(claims.map((r) => r.status).sort()).toEqual([200, 404]);
    expect((await item(admin, b!)).assigneeId).toBe(
      claims.find((r) => r.status === 200)!.body.assigneeId,
    );
  });

  it('new pieces wait in the tailors’ Unassigned queue, and starting one takes it', async () => {
    const o = await order();
    const [first] = pieceIds(o);
    expect(o.status).toBe('in_progress');

    const queue = await tailor1.get('/api/v1/work-items').query({ queue: 'unassigned' });
    expect(queue.status).toBe(200);
    expect(queue.body.items.map((i: { id: string }) => i.id)).toContain(first);
    const mine = await tailor1.get('/api/v1/work-items').query({ queue: 'mine' });
    expect(mine.body.items.map((i: { id: string }) => i.id)).not.toContain(first);

    expect(queue.body.items.find((p: { id: string }) => p.id === first).line).toMatchObject({
      values: {},
      instructions: null,
    });
    // Starting stitching needs the stitcher's name (WRK-2).
    expect((await move(tailor1, first!, 'advance')).status).toBe(400);
    const started = await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    expect(started).toMatchObject({
      status: 'in_stitching',
      stitchedBy: 'Akram',
      assigneeId: tailor1.userId,
    });
    const after = await tailor1.get('/api/v1/work-items').query({ queue: 'mine' });
    expect(after.body.items.map((i: { id: string }) => i.id)).toContain(first);
    // The work list never carries amounts.
    expect(JSON.stringify(after.body)).not.toMatch(/charge|amount|total|balance|paid/i);
  });

  it('reassigning moves the piece from one tailor to the other at once', async () => {
    const o = await order();
    const [first] = pieceIds(o);
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    const current = await item(admin, first!);
    const res = await admin.post(`/api/v1/work-items/${first}/assign`, {
      version: current.version,
      assigneeId: tailor2.userId,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const one = await tailor1.get('/api/v1/work-items').query({ queue: 'mine' });
    const two = await tailor2.get('/api/v1/work-items').query({ queue: 'mine' });
    expect(one.body.items.map((i: { id: string }) => i.id)).not.toContain(first);
    expect(two.body.items.map((i: { id: string }) => i.id)).toContain(first);
    // A tailor cannot open someone else's piece, or reassign.
    expect((await tailor1.get(`/api/v1/work-items/${first}`)).status).toBe(404);
    expect(
      (
        await tailor2.post(`/api/v1/work-items/${first}/assign`, {
          version: res.body.version,
          assigneeId: null,
        })
      ).status,
    ).toBe(403);
  });

  it('two tailors sharing one login record two stitcher names (acceptance test 3)', async () => {
    const o = await order();
    const [a, b] = pieceIds(o);
    await moveOk(tailor1, a!, 'advance', { stitchedBy: 'Akram' });
    await moveOk(tailor1, b!, 'advance', { stitchedBy: 'Bashir' });
    const events = await admin.get(`/api/v1/orders/${o.id}/events`);
    const names = events.body.items.map((e: { stitchedBy: string | null }) => e.stitchedBy);
    expect(names).toEqual(expect.arrayContaining(['Akram', 'Bashir']));
    const suggestions = await tailor1.get('/api/v1/stitchers').query({ q: 'ak' });
    expect(suggestions.body.items).toContain('Akram');
  });
});

describe('Shared branch workflow', () => {
  it('lets two tailors take separate pieces and routes an approved trial back for finishing', async () => {
    const desk = await addUser('secondcounter', {
      branchIds: [branch],
      permissions: [
        'orders.view',
        'orders.submit',
        'work.update_status',
        'work.view_assigned',
        'work.alter',
      ],
    });
    const fitter = await addUser('fitter', {
      branchIds: [branch],
      permissions: ['work.view_assigned', 'work.update_status', 'work.alter'],
    });
    const o = await order({ trialDate: '2027-02-01' });
    const [a, b] = pieceIds(o) as [string, string];
    const assign = async (client: Client, id: string, assigneeId: string | null) =>
      client.post('/api/v1/work-items/' + id + '/assign', {
        version: (await item(admin, id)).version,
        assigneeId,
      });
    for (const person of [tailor1, tailor2]) {
      const list = await person.get('/api/v1/work-items').query({ queue: 'team', limit: 100 });
      expect(list.body.items.map((x: { id: string }) => x.id)).toEqual(
        expect.arrayContaining([a, b]),
      );
    }
    await moveOk(tailor1, a, 'advance', { stitchedBy: 'First' });
    await moveOk(tailor2, b, 'advance', { stitchedBy: 'Second' });
    expect((await move(tailor1, a, 'finish')).status).toBe(409);
    await moveOk(tailor1, a, 'advance');
    for (const person of [desk, counter])
      expect((await item(person, a)).status).toBe('awaiting_trial');
    expect((await assign(desk, a, tailor2.userId)).status).toBe(403);
    expect((await assign(desk, a, fitter.userId)).status).toBe(200);
    const approved = await moveOk(fitter, a, 'finalize');
    expect(approved.assigneeId).toBe(tailor1.userId);
    expect(approved.returnPending).toBe(true);
    expect((await assign(tailor1, a, tailor2.userId)).status).toBe(200);
    expect((await assign(tailor2, a, null)).status).toBe(200);
    const accepted = await assign(tailor1, a, tailor1.userId);
    expect(accepted.body.returnPending).toBe(false);
    expect((await moveOk(tailor1, a, 'ready')).status).toBe('ready_for_delivery');
  });
  it('finishes without a trial and makes the result available to delivery and counter staff', async () => {
    const roles = await admin.get('/api/v1/roles').query({ limit: 50 });
    const delivery = await addUser('deliverydesk', {
      branchIds: [branch],
      roleIds: [roles.body.items.find((r: { name: string }) => r.name === 'Delivery staff').id],
    });
    const o = await order();
    const a = pieceIds(o)[0]!;
    await moveOk(tailor2, a, 'advance', { stitchedBy: 'Second' });
    expect((await move(counter, a, 'finish')).status).toBe(403);
    const result = await moveOk(tailor2, a, 'finish');
    expect(result.status).toBe('ready_for_delivery');
    expect(result.assigneeId).toBeNull();
    for (const person of [counter, delivery])
      expect((await item(person, a)).status).toBe('ready_for_delivery');
  });
});
describe('status changes (BRD table, decision C1)', () => {
  it('goes to Awaiting trial by itself when a trial date is set', async () => {
    const o = await order({ trialDate: '2027-02-01' });
    const [first] = pieceIds(o);
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    const stitched = await moveOk(tailor1, first!, 'advance');
    expect(stitched.status).toBe('awaiting_trial');
    expect(stitched.dueDate).toBe('2027-02-01');
    // Tailors cannot finalize what is not in their queue any more.
    expect((await move(tailor1, first!, 'finalize')).status).toBe(404);
    expect((await moveOk(counter, first!, 'finalize')).status).toBe('finalized');
  });

  it('refuses a move the table does not allow', async () => {
    const o = await order();
    const res = await move(admin, pieceIds(o)[0]!, 'ready');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STATUS_NOT_ALLOWED');
  });

  it('undo puts a wrong tap right, with a reason and its own permission', async () => {
    const o = await order();
    const [first] = pieceIds(o);
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    await moveOk(tailor1, first!, 'advance');
    // The tailor has no undo permission.
    expect((await move(counter, first!, 'undo', { reason: 'Tapped by mistake' })).status).toBe(403);
    expect((await move(admin, first!, 'undo')).status).toBe(400);
    const undone = await moveOk(admin, first!, 'undo', { reason: 'Tapped by mistake' });
    expect(undone).toMatchObject({ status: 'in_stitching', assigneeId: tailor1.userId });
    // Only one step back.
    expect((await move(admin, first!, 'undo', { reason: 'Again' })).status).toBe(409);
  });

  it('hold keeps the place and resume returns to it', async () => {
    const o = await order();
    const [first] = pieceIds(o);
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    expect((await move(admin, first!, 'hold')).status).toBe(400);
    const held = await moveOk(admin, first!, 'hold', { reason: 'Customer will confirm design' });
    expect(held).toMatchObject({ status: 'on_hold', heldFromStatus: 'in_stitching' });
    expect((await moveOk(admin, first!, 'resume')).status).toBe('in_stitching');
  });

  it('a fitting that fails at pickup goes back from Ready to alteration', async () => {
    const o = await order();
    const [first] = pieceIds(o);
    await makeReady(first!);
    const res = await alter(counter, first!, {
      requestText: 'Sleeves too long',
      dueDate: '2027-02-20',
      changes: { shirt_length: { value: '28', unit: 'inch' } },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.status).toBe('alteration_required');
  });
});

describe('alterations (WRK-5 to WRK-7, acceptance tests 4 and 5)', () => {
  it('a piece altered twice at the trial keeps both requests and the original values', async () => {
    const o = await order({ trialDate: '2027-02-01' });
    const [first] = pieceIds(o);
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    await moveOk(tailor1, first!, 'advance');

    const one = await alter(counter, first!, {
      requestText: 'Chest too tight',
      dueDate: '2027-02-10',
      trialDate: '2027-02-05',
      changes: { shirt_chest: { value: '43', unit: 'inch' } },
    });
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(one.body.line.changedKeys).toEqual(['shirt_chest']);
    expect(one.body.line.values.shirt_chest.value).toBe('43');
    expect(one.body.dueDate).toBe('2027-02-05');

    // Back to the tailor, then the alteration's own trial (decision C1).
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    expect((await moveOk(tailor1, first!, 'advance')).status).toBe('awaiting_trial');

    const two = await alter(counter, first!, {
      requestText: 'Still tight',
      dueDate: '2027-02-12',
      changes: { shirt_chest: { value: '44', unit: 'inch' } },
    });
    expect(two.status).toBe(200);
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    // No trial asked for this time, so straight to Stitched, then finalized.
    expect((await moveOk(tailor1, first!, 'advance')).status).toBe('stitched');
    const done = await moveOk(counter, first!, 'finalize');
    expect(done.alterations).toHaveLength(2);
    expect(done.alterations.map((a: { requestText: string }) => a.requestText)).toEqual([
      'Chest too tight',
      'Still tight',
    ]);
    expect(done.alterations.every((a: { completedAt: string | null }) => a.completedAt)).toBe(true);
    expect(done.line.values.shirt_chest.value).toBe('44');
    // The line itself still holds the original measurement.
    const full = await getOrder(o.id);
    expect(full.lines[0].values.shirt_chest.value).toBe('42');
  });

  it('a delivered piece altered for 300 reopens the order, which closes once paid', async () => {
    const o = await order({
      lines: [
        {
          formVersionId: shirtVersion,
          quantity: 1,
          chargePerPiece: '1500',
          values: {
            shirt_length: { value: '29', unit: 'inch' },
            shirt_chest: { value: '42', unit: 'inch' },
          },
        },
      ],
      discount: '0',
      advance: { amount: '1500', method: 'cash' },
    });
    const [only] = pieceIds(o);
    await makeReady(only!);
    expect((await deliver(counter, o.id, [only!])).status).toBe(200);
    expect((await getOrder(o.id)).status).toBe('closed');

    const res = await alter(admin, only!, {
      requestText: 'Shorten by one inch',
      dueDate: '2027-03-01',
      charge: '300',
      changes: { shirt_length: { value: '28', unit: 'inch' } },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    let full = await getOrder(o.id);
    expect(full.status).toBe('in_progress');
    expect(full.totals).toMatchObject({ total: '1800.00', balance: '300.00' });

    await makeReady(only!);
    const refused = await deliver(counter, o.id, [only!]);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'BALANCE_DUE', balance: '300.00' });
    await pay(o.id, '300');
    expect((await deliver(counter, o.id, [only!])).status).toBe(200);
    full = await getOrder(o.id);
    expect(full.status).toBe('closed');
    expect(full.totals.balance).toBe('0.00');
  });

  it('a charge needs a user who can see amounts', async () => {
    const o = await order();
    const [first] = pieceIds(o);
    await makeReady(first!);
    const tailorAlter = await addUser('alterer', {
      branchIds: [branch],
      permissions: ['orders.view', 'work.view_assigned', 'work.alter'],
    });
    const res = await alter(tailorAlter, first!, {
      requestText: 'Shorten',
      dueDate: '2027-03-01',
      charge: '100',
    });
    expect(res.status).toBe(403);
  });
});

describe('cancellation (CAN-1 to CAN-3, acceptance test 6)', () => {
  it('one of three shirts cancelled before stitching: 2,500 total, 1,500 outstanding', async () => {
    const o = await order();
    const [, , third] = pieceIds(o);
    const current = await item(admin, third!);
    const res = await admin.post(`/api/v1/work-items/${third}/cancel`, {
      version: current.version,
      reason: 'Customer changed mind',
      fabricReturned: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'cancelled', fabricReturned: true });
    const full = await getOrder(o.id);
    expect(full.totals).toMatchObject({ total: '2500.00', balance: '1500.00' });
    const queue = await tailor1.get('/api/v1/work-items').query({ queue: 'unassigned' });
    expect(queue.body.items.map((i: { id: string }) => i.id)).not.toContain(third);
  });

  it('after stitching starts the shop says what it keeps, never more than the charge', async () => {
    const o = await order();
    const [first] = pieceIds(o);
    await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    const v = (await item(admin, first!)).version;
    const body = { version: v, reason: 'Customer left town', fabricReturned: false };
    expect((await admin.post(`/api/v1/work-items/${first}/cancel`, body)).status).toBe(400);
    const tooHigh = await admin.post(`/api/v1/work-items/${first}/cancel`, {
      ...body,
      keptCharge: '1600',
    });
    expect(tooHigh.status).toBe(422);
    const ok = await admin.post(`/api/v1/work-items/${first}/cancel`, {
      ...body,
      keptCharge: '500',
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const full = await getOrder(o.id);
    // 2 × 1,500 + 500 kept − 500 discount.
    expect(full.totals.total).toBe('3000.00');
    expect(full.keptCharges).toEqual([{ pieceId: first, amount: '500.00' }]);
  });

  it('cancelling the whole order makes it Cancelled, with a refund due', async () => {
    const o = await order();
    const current = await getOrder(o.id);
    const res = await admin.post(`/api/v1/orders/${o.id}/cancel`, {
      version: current.version,
      reason: 'Wedding called off',
      fabricReturned: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(res.body.totals).toMatchObject({ total: '0.00', balance: '-1000.00' });
  });
});

describe('hand-over (WRK-8, PAY-8, decision C5)', () => {
  it('the whole balance is due at the first pickup, even for one piece', async () => {
    const o = await order();
    const [a, b] = pieceIds(o);
    await makeReady(a!);
    const handover = await counter.get(`/api/v1/orders/${o.id}/handover`);
    expect(handover.status).toBe(200);
    expect(handover.body).toMatchObject({ mayDeliverWithBalance: false });
    expect(handover.body.totals.balance).toBe('3000.00');

    const refused = await deliver(counter, o.id, [a!]);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('BALANCE_DUE');
    // Only Ready pieces can be handed over.
    await pay(o.id, '3000');
    expect((await deliver(counter, o.id, [b!])).status).toBe(409);
    expect((await deliver(counter, o.id, [a!])).status).toBe(200);
    expect((await getOrder(o.id)).status).toBe('partly_delivered');
  });

  it('a permitted user hands over with a balance and a reason, which is audited', async () => {
    const o = await order();
    const [a] = pieceIds(o);
    await makeReady(a!);
    const noReason = await deliver(admin, o.id, [a!]);
    expect(noReason.status).toBe(400);
    expect((await deliver(admin, o.id, [a!], 'Regular customer, pays Friday')).status).toBe(200);
    const full = await getOrder(o.id);
    expect(full.status).toBe('partly_delivered');
    expect(full.totals.balance).toBe('3000.00');
  });

  it.each(['Counter staff', 'Delivery staff'])(
    '%s can deliver on credit by default, then collect the balance',
    async (name) => {
      const roles = await admin.get('/api/v1/roles').query({ limit: 50 });
      const staff = await addUser(name.startsWith('Counter') ? 'creditdesk' : 'creditdelivery', {
        branchIds: [branch],
        roleIds: [roles.body.items.find((r: { name: string }) => r.name === name).id],
      });
      const o = await order({ discount: '2500' });
      const ids = pieceIds(o);
      for (const id of ids) await makeReady(id);
      expect((await deliver(staff, o.id, ids)).status).toBe(400);
      const res = await deliver(staff, o.id, ids, 'Pay next Friday');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({
        status: 'delivered_part_paid',
        totals: { total: '2000.00', paid: '1000.00', balance: '1000.00' },
      });
      await pay(o.id, '1000');
      expect((await getOrder(o.id)).status).toBe('closed');
    },
  );

  it('discounts only the outstanding balance at delivery, preserving actual collections and the original discount', async () => {
    const o = await order({ discount: '2500' });
    const ids = pieceIds(o);
    for (const id of ids) await makeReady(id);
    const before = await getOrder(o.id);
    const send = (person: Client, discount: string, reason?: string) =>
      person.post('/api/v1/orders/' + o.id + '/deliveries', {
        pieceIds: ids,
        version: before.version,
        discount,
        reason,
      });
    expect((await send(counter, '1000', 'Agreed discount')).status).toBe(403);
    expect((await send(admin, '1000')).status).toBe(400);
    expect((await send(admin, '1000.01', 'Too much')).status).toBe(400);
    expect((await send(admin, '0', 'No discount')).status).toBe(400);
    const restricted = await addUser('discountdesk', {
      branchIds: [branch],
      permissions: ['payments.view', 'work.update_status', 'orders.edit.charges'],
    });
    expect((await send(restricted, '999.99', 'Part discount')).status).toBe(409);
    expect((await getOrder(o.id)).version).toBe(before.version);
    const res = await send(restricted, '1000', 'Agreed discount');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      status: 'closed',
      totals: { discountUsed: '3500.00', total: '1000.00', paid: '1000.00', balance: '0.00' },
    });
    expect((await getOrder(o.id)).revision).toBe(2);
    expect((await send(restricted, '1000', 'Repeated')).status).toBe(409);
  });

  it('keeps the remainder on credit when a delivery discount only covers part of the balance', async () => {
    const o = await order();
    const ids = pieceIds(o);
    for (const id of ids) await makeReady(id);
    const res = await admin.post('/api/v1/orders/' + o.id + '/deliveries', {
      version: (await getOrder(o.id)).version,
      pieceIds: ids,
      discount: '250.50',
      reason: 'Discount and credit',
    });
    expect(res.body).toMatchObject({
      status: 'delivered_part_paid',
      totals: { discountUsed: '750.50', paid: '1000.00', balance: '2749.50' },
    });
  });

  it('an order is Ready when every piece in work is ready', async () => {
    const o = await order();
    for (const id of pieceIds(o)) await makeReady(id);
    expect((await getOrder(o.id)).status).toBe('ready');
  });
});

describe('editing a submitted order (ORD-7)', () => {
  it('needs a reason and the permission for each part, and saves a new revision', async () => {
    const o = await order();
    let current = await getOrder(o.id);
    const lineId = current.lines[0].id;

    // Counter staff cannot edit charges.
    const denied = await counter.patch(`/api/v1/orders/${o.id}`, {
      version: current.version,
      reason: 'Price agreed',
      lines: [{ id: lineId, chargePerPiece: '1400' }],
    });
    expect(denied.status).toBe(403);

    const res = await admin.patch(`/api/v1/orders/${o.id}`, {
      version: current.version,
      reason: 'Customer wants four',
      deliveryDate: '2027-02-20',
      lines: [{ id: lineId, quantity: 4 }],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.revision).toBe(2);
    expect(res.body.lines[0].pieces).toHaveLength(4);
    expect(res.body.totals.total).toBe('5500.00');

    const revisions = await admin.get(`/api/v1/orders/${o.id}/revisions`);
    expect(revisions.body.items).toHaveLength(2);
    expect(revisions.body.items[1]).toMatchObject({
      revision: 2,
      reason: 'Customer wants four',
      parts: ['details', 'charges'],
    });

    // Lowering the quantity means cancelling pieces.
    current = await getOrder(o.id);
    const lower = await admin.patch(`/api/v1/orders/${o.id}`, {
      version: current.version,
      reason: 'Back to three',
      lines: [{ id: lineId, quantity: 3 }],
    });
    expect(lower.status).toBe(400);
  });

  it('a line with a piece handed over keeps its measurements: use an alteration', async () => {
    const o = await order({ discount: '0', advance: { amount: '4500', method: 'cash' } });
    const [a] = pieceIds(o);
    await makeReady(a!);
    expect((await deliver(admin, o.id, [a!])).status).toBe(200);
    const current = await getOrder(o.id);
    const res = await admin.patch(`/api/v1/orders/${o.id}`, {
      version: current.version,
      reason: 'Chest change',
      lines: [
        {
          id: current.lines[0].id,
          values: {
            shirt_length: { value: '29', unit: 'inch' },
            shirt_chest: { value: '44', unit: 'inch' },
          },
        },
      ],
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STATUS_NOT_ALLOWED');
  });
});

describe('stages (Proposal "Optional stages", decision C1)', () => {
  it('an added stage before stitching comes first, and a switched-off trial is skipped', async () => {
    const stages = await admin.get('/api/v1/workflow-stages');
    expect(stages.status).toBe(200);
    expect(stages.body.items.map((s: { key: string }) => s.key)).toEqual([
      'stitching',
      'trial',
      'finishing',
      'delivery',
    ]);
    const send = stages.body.items.map((s: Record<string, unknown>) => ({
      id: s.id,
      version: s.version,
      enabled: s.key === 'trial' ? false : s.enabled,
      defaultUserId: s.defaultUserId,
      defaultRoleId: s.defaultRoleId,
    }));
    // Built-in stages other than the trial cannot be switched off.
    const bad = await admin.put('/api/v1/workflow-stages', {
      stages: send.map((s: { enabled: boolean }, i: number) =>
        i === 0 ? { ...s, enabled: false } : s,
      ),
    });
    expect(bad.status).toBe(400);
    const saved = await admin.put('/api/v1/workflow-stages', {
      stages: [
        {
          nameEn: 'Cutting',
          nameUr: 'کٹائی',
          position: 'before_stitching',
          enabled: true,
          defaultUserId: null,
          defaultRoleId: tailorRole,
        },
        ...send,
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.items[0]).toMatchObject({ nameEn: 'Cutting', position: 'before_stitching' });

    const o = await order({ trialDate: '2027-02-01' });
    const [first] = pieceIds(o);
    const cut = await moveOk(tailor1, first!, 'advance');
    expect(cut).toMatchObject({ status: 'in_stage', stage: { nameEn: 'Cutting' } });
    const stitching = await moveOk(tailor1, first!, 'advance', { stitchedBy: 'Akram' });
    expect(stitching.status).toBe('in_stitching');
    // Trial switched off: straight to Stitched although a trial date is set.
    expect((await moveOk(tailor1, first!, 'advance')).status).toBe('stitched');

    // Put the stages back for the other tests.
    const back = await admin.get('/api/v1/workflow-stages');
    await admin.put('/api/v1/workflow-stages', {
      stages: back.body.items.map((s: Record<string, unknown>) => ({
        id: s.id,
        version: s.version,
        ...(s.builtIn ? {} : { nameEn: s.nameEn, nameUr: s.nameUr, position: s.position }),
        enabled: s.builtIn ? true : false,
        defaultUserId: s.defaultUserId,
        defaultRoleId: s.defaultRoleId,
      })),
    });
  });
});

describe('staff wages and assigned slips', () => {
  const url = '/api/v1/wages';
  it('marks a day once, carries the balance, and restricts personal statements', async () => {
    const employee = await addUser('dailyworker', {
      branchIds: [branch],
      permissions: ['wages.view_own'],
    });
    const employeeId = employee.userId;
    const post = (kind: string, date: string, amount?: string, key = newKey()) =>
      admin.post(url, { kind, employeeId, date, ...(amount ? { amount } : {}) }, key);
    expect((await post('daily', '2024-01-01', '800.25')).status).toBe(201);
    expect((await post('day', '2024-01-31')).status).toBe(201);
    expect((await post('day', '2024-01-31')).status).toBe(409);
    expect((await post('daily', '2024-02-01', '950')).status).toBe(201);
    expect((await post('day', '2024-02-01')).status).toBe(201);
    const key = newKey();
    const payment = await post('payment', '2024-02-02', '500.10', key);
    expect(payment.status).toBe(201);
    expect((await post('payment', '2024-02-02', '500.10', key)).body).toEqual(payment.body);
    expect((await post('payment', '2024-02-03', '1250.16')).status).toBe(422);
    const statement = await employee.get(url).query({ month: '2024-02' });
    expect(statement.status, JSON.stringify(statement.body)).toBe(200);
    expect(statement.body.employees).toMatchObject([
      { id: employeeId, opening: '800.25', earned: '950.00', paid: '500.10', closing: '1250.15' },
    ]);
    expect(statement.body.entries).toMatchObject([{ balance: '1750.25' }, { balance: '1250.15' }]);
    expect((await employee.get(url).query({ employeeId: tailor1.userId })).status).toBe(403);
    expect(
      (await employee.post(url, { employeeId, kind: 'day', date: '2024-02-04' }, newKey())).status,
    ).toBe(403);
    expect((await tailor2.get(url)).status).toBe(403);
    const other = await createShop(ctx, await signIn(ctx, await createPlatformAdmin(ctx)), 'WX');
    const outsider = as(ctx, other.superAdmin);
    expect((await outsider.get(url).query({ employeeId })).status).toBe(404);
    expect(
      (await outsider.post(url, { employeeId, kind: 'day', date: '2024-01-03' }, newKey())).status,
    ).toBe(404);
  });

  it('serializes concurrent payouts and requires a reason for adjustments', async () => {
    const { userId: employeeId } = await addUser('payoutworker', {
      branchIds: [branch],
      permissions: ['wages.view_own'],
    });
    const entry = (kind: string, amount: string, note?: string) =>
      admin.post(url, { employeeId, date: '2025-03-02', kind, amount, note }, newKey());
    expect((await entry('credit', '600')).status).toBe(400);
    expect((await entry('credit', '600', 'Prior unpaid work')).status).toBe(201);
    expect((await entry('deduction', '100', 'Corrected duplicate piece')).status).toBe(201);
    const payments = await Promise.all([entry('payment', '400'), entry('payment', '400')]);
    expect(payments.map((r) => r.status).sort()).toEqual([201, 422]);
    const statement = await admin.get(url).query({ employeeId, month: '2025-03' });
    expect(statement.body.entries).toHaveLength(3);
    expect(statement.body.entries[2].balance).toBe('100.00');
  });

  it('credits the agreed garment rate on readiness and keeps slips and photos piece-specific', async () => {
    const worker = await addUser('pieceworker', {
      roleIds: [tailorRole],
      branchIds: [branch],
      permissions: ['wages.view_own'],
    });
    const forms = (await admin.get('/api/v1/forms').query({ usable: true })).body.items;
    const rate = (name: string, amount: string) => ({
      formId: forms.find((f: { nameEn: string }) => f.nameEn === name).id,
      amount,
    });
    const plan = await admin.post(
      url,
      {
        employeeId: worker.userId,
        date: '2024-01-01',
        kind: 'piece',
        rates: [rate('Shirt', '200.25'), rate('Shalwar Kameez', '100')],
      },
      newKey(),
    );
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const [a, b] = pieceIds(await order());
    const file = await ctx.http
      .post('/api/v1/files')
      .set('Authorization', 'Bearer ' + shop.superAdmin.token)
      .set('Idempotency-Key', newKey())
      .field('purpose', 'fabric')
      .attach(
        'file',
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64',
        ),
        'cloth.png',
      );
    expect(file.status).toBe(201);
    const attach = await admin.put('/api/v1/work-items/' + a + '/fabric', {
      version: (await item(admin, a!)).version,
      fileId: file.body.id,
      note: 'Maroon stripe',
    });
    expect(attach.status).toBe(200);
    const slip = (id: string) => '/api/v1/work-items/' + id + '/slip';
    expect((await worker.get(slip(a!))).status).toBe(404);
    await moveOk(worker, a!, 'advance', { stitchedBy: 'User pieceworker' });
    await moveOk(tailor2, b!, 'advance', { stitchedBy: 'User tailor2' });
    expect((await tailor2.get(slip(a!))).status).toBe(404);
    expect((await tailor2.get(slip(b!))).body.fabricFileId).toBeNull();
    const own = await worker.get(slip(a!)).query({ lang: 'ur' });
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body).toMatchObject({
      language: 'ur',
      fabricFileId: file.body.id,
      fabricNote: 'Maroon stripe',
      garments: [{ quantity: 1 }],
    });
    expect(own.body.garments[0].pieces).toHaveLength(1);
    expect(JSON.stringify(own.body)).not.toMatch(
      /amount|balance|charge|paid|discount|1500|200.25/i,
    );
    expect((await worker.get(url)).body.entries).toHaveLength(0);
    await moveOk(worker, a!, 'finish');
    expect((await worker.get(slip(a!))).status).toBe(404);
    expect((await worker.get(url)).body.entries).toMatchObject([
      { kind: 'piece', amount: '200.25', balance: '200.25' },
    ]);
  });
});
