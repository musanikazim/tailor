/**
 * Outside systems (build step 6): API clients and keys, scopes, the
 * measurement and amount filters, rate limits and webhook set-up (API-1 to
 * API-6). Webhook sending is done by the worker and is checked in the browser
 * test.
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

/** Low, so the rate limit test is quick. Each client has its own count. */
const RATE_LIMIT = 25;

let ctx: TestContext;
let shop: TestShop;
let admin: ReturnType<typeof as>;
let branch: string;
let shirtVersion: string;

beforeAll(async () => {
  process.env.API_CLIENT_RATE_LIMIT = String(RATE_LIMIT);
  // The address checks are tested, whatever a test machine's .env.custom says.
  process.env.WEBHOOK_ALLOW_PRIVATE = 'false';
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'IN');
  admin = as(ctx, shop.superAdmin);
  branch = (await admin.post('/api/v1/branches', { name: 'Main', address: 'Main road' }, newKey()))
    .body.id;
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
});
afterAll(() => ctx.app.close());

/** Creates an API client on behalf of the Super Admin and returns its secrets. */
async function makeClient(kind: 'oauth' | 'api_key', scopes: string[], extra: object = {}) {
  const res = await admin.post('/api/v1/api-clients', {
    name: `Test ${kind} ${scopes.length}`,
    kind,
    scopes,
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as {
    client: { id: string; version: number };
    clientId: string | null;
    clientSecret: string | null;
    apiKey: string | null;
  };
}

/** Requests sent with an X-Api-Key header. */
function withKey(apiKey: string) {
  return {
    get: (url: string) => ctx.http.get(url).set('X-Api-Key', apiKey),
    post: (url: string, body: object, idempotencyKey?: string) => {
      const r = ctx.http.post(url).set('X-Api-Key', apiKey);
      if (idempotencyKey) r.set('Idempotency-Key', idempotencyKey);
      return r.send(body);
    },
  };
}

/** A submitted order made through the API with the given key. */
async function orderWith(apiKey: string) {
  const app = withKey(apiKey);
  const customer = await app.post(
    '/api/v1/customers',
    { name: 'Website Buyer', phone: '0301 5556667', messageConsent: false },
    newKey(),
  );
  expect(customer.status, JSON.stringify(customer.body)).toBe(201);
  const draft = await app.post(
    '/api/v1/orders',
    {
      branchId: branch,
      customerId: customer.body.id,
      deliveryDate: '2027-03-01',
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
    },
    newKey(),
  );
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  const submitted = await app.post(
    `/api/v1/orders/${draft.body.id}/submit`,
    { version: draft.body.version },
    newKey(),
  );
  expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
  for (const response of [draft, submitted]) {
    expect(response.body.view).toBe('work');
    expect(JSON.stringify(response.body)).not.toMatch(
      /"(totals|balance|paid|advance|discount|chargePerPiece|amount)"/,
    );
  }
  return submitted.body;
}

describe('API keys (API-1, API-3)', () => {
  it('an outside app with an API key creates and submits an order, without amounts', async () => {
    const { apiKey, clientSecret } = await makeClient('api_key', [
      'customers:write',
      'orders:write',
      'measurements:read',
    ]);
    expect(apiKey).toMatch(/^key_[0-9a-f]{16}\./);
    expect(clientSecret).toBeNull();
    const order = await orderWith(apiKey!);
    expect(order.receiptNo).toBe('W/001');
    // Reading it back without payments:read gives the work view, with no amount field.
    const read = await withKey(apiKey!).get(`/api/v1/orders/${order.id}`);
    expect(read.status).toBe(200);
    expect(read.body.view).toBe('work');
    expect(JSON.stringify(read.body)).not.toMatch(/"(total|balance|chargePerPiece|paid)"/);
    expect(read.body.lines[0].values.shirt_length.value).toBe('29');
  });

  it('without measurements:read, measurement values come back empty', async () => {
    const full = await makeClient('api_key', [
      'customers:write',
      'orders:write',
      'measurements:read',
    ]);
    const order = await orderWith(full.apiKey!);
    const { apiKey } = await makeClient('api_key', ['orders:read']);
    const res = await withKey(apiKey!).get(`/api/v1/orders/${order.id}`);
    expect(res.status).toBe(200);
    expect(res.body.lines[0].values).toEqual({});
  });

  it('a scope that is missing is refused', async () => {
    const { apiKey } = await makeClient('api_key', ['orders:read']);
    const res = await withKey(apiKey!).post(
      '/api/v1/customers',
      { name: 'Nobody', phone: '0301 0000001', messageConsent: false },
      newKey(),
    );
    expect(res.status).toBe(403);
  });

  it('API clients cannot use staff-only routes, whatever their scopes', async () => {
    const { apiKey } = await makeClient('api_key', ['webhooks:manage']);
    expect((await withKey(apiKey!).get('/api/v1/me')).status).toBe(403);
    expect((await withKey(apiKey!).get('/api/v1/api-clients')).status).toBe(403);
    // webhooks:manage does open the webhook routes.
    expect((await withKey(apiKey!).get('/api/v1/webhook-subscriptions')).status).toBe(200);
  });

  it('a wrong, revoked or expired key is refused', async () => {
    const made = await makeClient('api_key', ['orders:read']);
    const key = made.apiKey!;
    expect((await withKey(key).get('/api/v1/orders')).status).toBe(200);
    const wrong = `${key.split('.')[0]}.${'x'.repeat(43)}`;
    expect((await withKey(wrong).get('/api/v1/orders')).status).toBe(401);
    const revoked = await admin.post(`/api/v1/api-clients/${made.client.id}/revoke`, {
      reason: 'Website replaced',
    });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    expect((await withKey(key).get('/api/v1/orders')).status).toBe(401);

    const old = await makeClient('api_key', ['orders:read'], {
      expiresAt: new Date(Date.now() + 1000).toISOString(),
    });
    await new Promise((r) => setTimeout(r, 1100));
    expect((await withKey(old.apiKey!).get('/api/v1/orders')).status).toBe(401);
  });

  it('a rotated key stops the old secret at once', async () => {
    const made = await makeClient('api_key', ['orders:read']);
    const rotated = await admin.post(`/api/v1/api-clients/${made.client.id}/rotate`, {
      version: made.client.version,
    });
    expect(rotated.status, JSON.stringify(rotated.body)).toBe(200);
    expect((await withKey(made.apiKey!).get('/api/v1/orders')).status).toBe(401);
    expect((await withKey(rotated.body.apiKey).get('/api/v1/orders')).status).toBe(200);
  });

  it('an address list limits where a key may be used from', async () => {
    const { apiKey } = await makeClient('api_key', ['orders:read'], {
      allowedIps: ['203.0.113.9'],
    });
    // Answered like a wrong key, so a caller elsewhere learns nothing about it.
    expect((await withKey(apiKey!).get('/api/v1/orders')).status).toBe(401);
  });

  it('each client is held to its requests per minute', async () => {
    const { apiKey } = await makeClient('api_key', ['orders:read']);
    const statuses: number[] = [];
    for (let i = 0; i <= RATE_LIMIT; i++) {
      statuses.push((await withKey(apiKey!).get('/api/v1/orders?limit=1')).status);
    }
    // The window is per minute, so a test near a minute boundary may see a fresh count.
    expect(statuses.filter((s) => s === 429).length).toBeLessThanOrEqual(1);
    expect(statuses.slice(0, RATE_LIMIT - 1).every((s) => s === 200)).toBe(true);
  });

  it('bad scopes and addresses are refused when the client is made', async () => {
    const res = await admin.post('/api/v1/api-clients', {
      name: 'Bad',
      kind: 'api_key',
      scopes: ['orders:read'],
      allowedIps: ['not-an-ip'],
    });
    expect(res.status).toBe(400);
  });
});

describe('client credentials (API-1)', () => {
  it('exchanges the client ID and secret for a token limited to the asked scopes', async () => {
    const made = await makeClient('oauth', ['orders:read', 'customers:write']);
    expect(made.clientId).toMatch(/^cli_[0-9a-f]{16}$/);
    const token = await ctx.http
      .post('/oidc/token')
      .auth(made.clientId!, made.clientSecret!)
      .type('form')
      .send({ grant_type: 'client_credentials', scope: 'orders:read' });
    expect(token.status, JSON.stringify(token.body)).toBe(200);
    const bearer = (r: ReturnType<typeof ctx.http.get>) =>
      r.set('Authorization', `Bearer ${token.body.access_token}`);
    expect((await bearer(ctx.http.get('/api/v1/orders'))).status).toBe(200);
    // customers:write was not asked for, so this token does not carry it.
    expect((await bearer(ctx.http.get('/api/v1/customers'))).status).toBe(403);
  });

  it('a wrong secret gets no token', async () => {
    const made = await makeClient('oauth', ['orders:read']);
    const token = await ctx.http
      .post('/oidc/token')
      .auth(made.clientId!, 'wrong-secret')
      .type('form')
      .send({ grant_type: 'client_credentials', scope: 'orders:read' });
    expect(token.status).toBe(401);
  });
});

describe('webhooks (API-5)', () => {
  it('refuses addresses that are not public https', async () => {
    for (const [url, message] of [
      ['http://203.0.113.10/hook', 'HTTPS_REQUIRED'],
      ['https://127.0.0.1/hook', 'PRIVATE_ADDRESS'],
      ['https://10.1.2.3/hook', 'PRIVATE_ADDRESS'],
      ['https://user:pass@203.0.113.10/hook', 'NO_CREDENTIALS_IN_URL'],
      ['https://no-such-host.invalid/hook', 'HOST_NOT_FOUND'],
    ]) {
      const res = await admin.post('/api/v1/webhook-subscriptions', {
        url,
        events: ['order.submitted'],
      });
      expect(res.status, url).toBe(400);
      expect(JSON.stringify(res.body.errors), url).toContain(message);
    }
  });

  it('shows the secret once and replays a finished delivery', async () => {
    const made = await admin.post('/api/v1/webhook-subscriptions', {
      url: 'https://203.0.113.10/hook',
      events: ['order.submitted', 'piece.ready'],
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.secret).toMatch(/^whsec_/);
    const listed = await admin.get('/api/v1/webhook-subscriptions');
    expect(JSON.stringify(listed.body)).not.toContain(made.body.secret);

    // The worker creates deliveries; here one is written directly.
    const subscriptionId = made.body.subscription.id;
    const delivery = await ctx.db.inShop(shop.id, (tx) =>
      tx.webhookDelivery.create({
        data: {
          shopId: shop.id,
          subscriptionId,
          eventId: '01900000-0000-7000-8000-0000000000aa',
          event: 'order.submitted',
          body: '{}',
          status: 'failed',
          attempts: 7,
          lastError: 'HTTP 500',
        },
      }),
    );
    const replay = await admin.post(`/api/v1/webhook-deliveries/${delivery.id}/replay`, {});
    expect(replay.status, JSON.stringify(replay.body)).toBe(200);
    expect(replay.body).toMatchObject({ status: 'pending', attempts: 0 });
    // A delivery still waiting cannot be replayed again.
    const again = await admin.post(`/api/v1/webhook-deliveries/${delivery.id}/replay`, {});
    expect(again.status).toBe(409);
  });
});
