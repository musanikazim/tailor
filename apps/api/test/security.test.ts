/**
 * Security self-check (step 7). Complements shop-separation, sign-in and
 * access tests with checks that sweep the whole contract, so a route added
 * later is covered without anyone remembering to add it:
 * - SEC-1: every read route that takes an ID answers "not found" for an ID of
 *   another shop, even to a Super Admin holding every permission;
 * - uploads: only real JPEG, PNG and WebP images, at most 10 MB;
 * - sign-in tokens: a made-up or changed token is refused everywhere.
 * The full list, with the checks done by hand, is in docs/security-self-check.md.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@tailor/rules';
import { loadContract } from '../src/contract.js';
import {
  as,
  createPlatformAdmin,
  createShop,
  newKey,
  PUBLIC_URL,
  signIn,
  startApp,
  type TestContext,
  type TestShop,
} from './helpers.js';

let ctx: TestContext;
let shopA: TestShop;
let shopB: TestShop;
/** One record of each kind in shop A, by the first part of its address. */
const idsOfA = new Map<string, string>();

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shopA = await createShop(ctx, platform, 'SA');
  shopB = await createShop(ctx, platform, 'SB');
  const adminA = as(ctx, shopA.superAdmin);

  // Shop B's Super Admin gets every permission, so only shop separation can refuse.
  const adminB = as(ctx, shopB.superAdmin);
  const meB = await adminB.get(`/api/v1/users/${shopB.superAdmin.userId}`);
  const grant = await adminB.patch(`/api/v1/users/${shopB.superAdmin.userId}`, {
    version: meB.body.version,
    allBranches: true,
    permissions: PERMISSIONS.map((p) => p.key),
  });
  expect(grant.status, JSON.stringify(grant.body)).toBe(200);

  // Shop A: give its Super Admin what it needs to make an order.
  const meA = await adminA.get(`/api/v1/users/${shopA.superAdmin.userId}`);
  await adminA.patch(`/api/v1/users/${shopA.superAdmin.userId}`, {
    version: meA.body.version,
    allBranches: true,
    permissions: PERMISSIONS.map((p) => p.key),
  });
  const branch = (
    await adminA.post('/api/v1/branches', { name: 'Hidden', address: 'Hidden road' }, newKey())
  ).body.id;
  await adminA.put(`/api/v1/branches/${branch}/numbering`, {
    version: null,
    prefix: 'H',
    separator: '/',
    length: 3,
    start: 1,
    suffix: '',
    yearlyRestart: false,
  });
  const forms = await adminA.get('/api/v1/forms').query({ usable: true });
  const shirt = forms.body.items.find((f: { nameEn: string }) => f.nameEn === 'Shirt');
  const customer = (
    await adminA.post(
      '/api/v1/customers',
      { name: 'Hidden Customer', phone: '0300 9990001', messageConsent: false },
      newKey(),
    )
  ).body.id;
  const draft = await adminA.post(
    '/api/v1/orders',
    {
      branchId: branch,
      customerId: customer,
      deliveryDate: '2027-05-01',
      lines: [
        {
          formVersionId: shirt.published.id,
          quantity: 1,
          chargePerPiece: '100',
          values: {
            shirt_length: { value: '29', unit: 'inch' },
            shirt_chest: { value: '42', unit: 'inch' },
          },
        },
      ],
    },
    newKey(),
  );
  const order = await adminA.post(
    `/api/v1/orders/${draft.body.id}/submit`,
    { version: draft.body.version },
    newKey(),
  );
  expect(order.status, JSON.stringify(order.body)).toBe(200);
  const role = (await adminA.post('/api/v1/roles', { name: 'Hidden', permissions: [] }, newKey()))
    .body.id;
  const file = await ctx.http
    .post('/api/v1/files')
    .set('Authorization', `Bearer ${shopA.superAdmin.token}`)
    .set('Idempotency-Key', newKey())
    .field('purpose', 'logo')
    .attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' });

  idsOfA.set('users', shopA.superAdmin.userId);
  idsOfA.set('roles', role);
  idsOfA.set('customers', customer);
  idsOfA.set('forms', shirt.id);
  idsOfA.set('form-versions', shirt.published.id);
  idsOfA.set('orders', order.body.id);
  idsOfA.set('branches', branch);
  idsOfA.set('files', file.body.id);
  idsOfA.set('work-items', order.body.lines[0].pieces[0].id);
});
afterAll(() => ctx.app.close());

describe('SEC-1: another shop’s IDs are never found', () => {
  it('every read route with an ID answers 404 to shop B', async () => {
    const contract = loadContract(PUBLIC_URL) as {
      paths: Record<string, Record<string, { 'x-permissions'?: string[]; security?: unknown[] }>>;
    };
    const results: string[] = [];
    const unmapped: string[] = [];
    for (const [path, item] of Object.entries(contract.paths)) {
      const op = item.get;
      if (!op || !path.includes('{id}')) continue;
      if (op['x-permissions']?.includes('platform') || op.security?.length === 0) continue;
      const kind = path.split('/')[1]!;
      const id = idsOfA.get(kind);
      if (!id) {
        unmapped.push(path);
        continue;
      }
      const res = await ctx.http
        .get(`/api/v1${path.replace('{id}', id)}`)
        .set('Authorization', `Bearer ${shopB.superAdmin.token}`);
      if (res.status !== 404) results.push(`${path}: ${res.status}`);
    }
    // A new kind of record must be added to idsOfA above.
    expect(unmapped).toEqual([]);
    expect(results).toEqual([]);
  });
});

describe('uploads', () => {
  const upload = (bytes: Buffer, name: string, type: string) =>
    ctx.http
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${shopA.superAdmin.token}`)
      .set('Idempotency-Key', newKey())
      .field('purpose', 'logo')
      .attach('file', bytes, { filename: name, contentType: type });

  it('refuses files that are not JPEG, PNG or WebP, whatever their name says', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>');
    expect((await upload(svg, 'logo.svg', 'image/svg+xml')).status).toBe(422);
    expect((await upload(svg, 'logo.png', 'image/png')).status).toBe(422);
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    expect((await upload(html, 'logo.jpg', 'image/jpeg')).status).toBe(422);
  });

  it('refuses files over 10 MB', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024 + 1)]);
    expect((await upload(big, 'big.png', 'image/png')).status).toBe(413);
  });
});

describe('sign-in tokens', () => {
  it('refuses made-up and altered tokens', async () => {
    for (const token of [
      'not-a-token',
      `${shopA.superAdmin.token}x`,
      shopA.superAdmin.token.slice(0, -2),
    ]) {
      const res = await ctx.http.get('/api/v1/me').set('Authorization', `Bearer ${token}`);
      expect(res.status, token).toBe(401);
    }
  });
});
