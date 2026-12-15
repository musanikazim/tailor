/**
 * One shop can never read or change another shop's data (SEC-1).
 *
 * Checked twice: through the API, the way a real user would try, and directly
 * in PostgreSQL, so a bug in the API code still cannot leak data.
 */
import pg from 'pg';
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
let shopA: TestShop;
let shopB: TestShop;
/** Records that belong to shop A. */
const a = { userId: '', roleId: '', branchId: '', fileId: '' };

// Smallest valid PNG, for an upload.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shopA = await createShop(ctx, platform, 'XA');
  shopB = await createShop(ctx, platform, 'XB');
  const adminA = as(ctx, shopA.superAdmin);

  a.userId = (
    await adminA.post('/api/v1/users', { username: 'secret', displayName: 'Secret user' }, newKey())
  ).body.user.id;
  a.roleId = (
    await adminA.post(
      '/api/v1/roles',
      { name: 'Secret role', permissions: ['customers.view'] },
      newKey(),
    )
  ).body.id;
  a.branchId = (
    await adminA.post(
      '/api/v1/branches',
      { name: 'Secret branch', address: 'Hidden road' },
      newKey(),
    )
  ).body.id;
  const upload = await ctx.http
    .post('/api/v1/files')
    .set('Authorization', `Bearer ${shopA.superAdmin.token}`)
    .set('Idempotency-Key', newKey())
    .field('purpose', 'logo')
    .attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' });
  expect(upload.status, JSON.stringify(upload.body)).toBe(201);
  a.fileId = upload.body.id;
});
afterAll(() => ctx.app.close());

describe('through the API', () => {
  it("shop B cannot read shop A's records by ID", async () => {
    const b = as(ctx, shopB.superAdmin);
    for (const url of [
      `/api/v1/users/${a.userId}`,
      `/api/v1/roles/${a.roleId}`,
      `/api/v1/branches/${a.branchId}`,
      `/api/v1/files/${a.fileId}/link`,
    ]) {
      const res = await b.get(url);
      // "Not found", exactly as for an ID that does not exist.
      expect(res.status, url).toBe(404);
    }
  });

  it("shop B cannot change shop A's records", async () => {
    const b = as(ctx, shopB.superAdmin);
    expect(
      (await b.patch(`/api/v1/users/${a.userId}`, { version: 1, status: 'blocked' })).status,
    ).toBe(404);
    expect((await b.post(`/api/v1/users/${a.userId}/password-reset`, {})).status).toBe(404);
    expect(
      (await b.patch(`/api/v1/roles/${a.roleId}`, { version: 1, name: 'Taken over' })).status,
    ).toBe(404);
    expect((await b.delete(`/api/v1/roles/${a.roleId}`)).status).toBe(404);
    expect(
      (await b.patch(`/api/v1/branches/${a.branchId}`, { version: 1, name: 'Taken over' })).status,
    ).toBe(404);

    // Shop A's records are untouched.
    const adminA = as(ctx, shopA.superAdmin);
    expect((await adminA.get(`/api/v1/users/${a.userId}`)).body.status).toBe('active');
    expect((await adminA.get(`/api/v1/roles/${a.roleId}`)).body.name).toBe('Secret role');
  });

  it("shop B cannot attach shop A's role, branch or logo", async () => {
    const b = as(ctx, shopB.superAdmin);
    const user = await b.post(
      '/api/v1/users',
      { username: 'sneaky', displayName: 'Sneaky', roleIds: [a.roleId], branchIds: [a.branchId] },
      newKey(),
    );
    expect(user.status).toBe(400);
    const settings = await b.get('/api/v1/settings/shop');
    const logo = await b.patch('/api/v1/settings/shop', {
      version: settings.body.version,
      logoFileId: a.fileId,
    });
    expect(logo.status).toBe(400);
  });

  it("lists never include another shop's rows", async () => {
    const b = as(ctx, shopB.superAdmin);
    const ids = async (url: string) =>
      (await b.get(url)).body.items.map((r: { id: string }) => r.id) as string[];
    expect(await ids('/api/v1/users')).not.toContain(a.userId);
    expect(await ids('/api/v1/roles')).not.toContain(a.roleId);
    expect(await ids('/api/v1/branches')).not.toContain(a.branchId);

    // The Super Admin cannot read the audit log, so sign in an Owner of shop B.
    const ownerRole = (await b.get('/api/v1/roles')).body.items.find(
      (r: { name: string }) => r.name === 'Owner',
    );
    const owner = await b.post(
      '/api/v1/users',
      { username: 'ownerb', displayName: 'Owner B', roleIds: [ownerRole.id], allBranches: true },
      newKey(),
    );
    const session = await signIn(ctx, {
      shopCode: shopB.code,
      username: 'ownerb',
      password: owner.body.temporaryPassword,
    });
    const audit = await as(ctx, session).get('/api/v1/audit');
    expect(audit.status).toBe(200);
    const recordIds = (audit.body.items as { recordId: string | null }[]).map((e) => e.recordId);
    expect(recordIds).toContain(owner.body.user.id);
    expect(recordIds).not.toContain(a.userId);
  });
});

describe('in the database', () => {
  let appDb: pg.Client;
  let platformDb: pg.Client;

  beforeAll(async () => {
    appDb = new pg.Client({ connectionString: process.env.DATABASE_URL });
    platformDb = new pg.Client({ connectionString: process.env.PLATFORM_DATABASE_URL });
    await Promise.all([appDb.connect(), platformDb.connect()]);
  });
  afterAll(() => Promise.all([appDb.end(), platformDb.end()]));

  /** Runs statements as the application role with a shop chosen, then rolls back. */
  async function asShop<T>(shopId: string | null, work: () => Promise<T>): Promise<T> {
    await appDb.query('BEGIN');
    try {
      if (shopId) await appDb.query(`SELECT set_config('app.shop_id', $1, true)`, [shopId]);
      return await work();
    } finally {
      await appDb.query('ROLLBACK');
    }
  }

  it('every table with a shop_id column has forced row security and a policy', async () => {
    const { rows } = await appDb.query<{
      table: string;
      enabled: boolean;
      forced: boolean;
      policies: number;
    }>(`
      SELECT c.relname AS table, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             (SELECT count(*)::int FROM pg_policies p WHERE p.tablename = c.relname) AS policies
      FROM information_schema.columns col
      JOIN pg_class c ON c.relname = col.table_name
      WHERE col.table_schema = 'public' AND col.column_name = 'shop_id' AND c.relkind = 'r'`);
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const row of rows) {
      expect(row, row.table).toMatchObject({ enabled: true, forced: true });
      expect(row.policies, row.table).toBeGreaterThan(0);
    }
  });

  it('with no shop chosen, the application role sees nothing', async () => {
    await asShop(null, async () => {
      for (const table of [
        'users',
        'roles',
        'branches',
        'audit_log',
        'files',
        'shops',
        'orders',
        'payments',
        'number_series',
        'workflow_stages',
        'alterations',
        'piece_events',
        'messages',
        'message_templates',
        'message_channels',
        'api_clients',
        'webhook_subscriptions',
        'webhook_deliveries',
      ]) {
        const { rows } = await appDb.query(`SELECT count(*)::int AS n FROM ${table}`);
        expect(rows[0].n, table).toBe(0);
      }
    });
  });

  it("with shop B chosen, shop A's rows are invisible and cannot be changed", async () => {
    await asShop(shopB.id, async () => {
      const read = await appDb.query('SELECT id FROM users WHERE id = $1', [a.userId]);
      expect(read.rowCount).toBe(0);
      const update = await appDb.query(`UPDATE users SET display_name = 'Taken' WHERE id = $1`, [
        a.userId,
      ]);
      expect(update.rowCount).toBe(0);
      const del = await appDb.query('DELETE FROM roles WHERE id = $1', [a.roleId]);
      expect(del.rowCount).toBe(0);
    });
  });

  it('with shop B chosen, rows cannot be written into shop A', async () => {
    await expect(
      asShop(shopB.id, () =>
        appDb.query(
          `INSERT INTO roles (id, shop_id, name, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'Planted', now(), now())`,
          [shopA.id],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('the audit log cannot be changed or deleted by the application', async () => {
    await expect(
      asShop(shopA.id, () => appDb.query(`UPDATE audit_log SET action = 'x'`)),
    ).rejects.toThrow(/permission denied/);
    await expect(asShop(shopA.id, () => appDb.query('DELETE FROM audit_log'))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('the Platform role cannot read shop users', async () => {
    await expect(platformDb.query('SELECT id FROM users LIMIT 1')).rejects.toThrow(
      /permission denied/,
    );
  });
});
