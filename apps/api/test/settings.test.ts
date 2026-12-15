/**
 * Shop and branch settings (SHP-1 to SHP-6) and safe retries with
 * Idempotency-Key.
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

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'ST');
  admin = as(ctx, shop.superAdmin);
});
afterAll(() => ctx.app.close());

describe('shop settings', () => {
  it('starts with safe defaults and saves changes on screen', async () => {
    const settings = await admin.get('/api/v1/settings/shop');
    expect(settings.status).toBe(200);
    expect(settings.body).toMatchObject({ currency: 'PKR', twoStepRequired: false });
    expect(settings.body.lockout).toEqual({ maxFailedAttempts: 5, lockMinutes: 15 });

    const saved = await admin.patch('/api/v1/settings/shop', {
      version: settings.body.version,
      receiptFooter: 'Thank you for your order',
      customerReceiptLanguage: 'ur',
    });
    expect(saved.status).toBe(200);
    expect(saved.body.receiptFooter).toBe('Thank you for your order');
    expect(saved.body.version).toBe(settings.body.version + 1);
  });

  it('refuses a change based on an old version', async () => {
    const settings = await admin.get('/api/v1/settings/shop');
    await admin.patch('/api/v1/settings/shop', {
      version: settings.body.version,
      receiptFooter: 'One',
    });
    const stale = await admin.patch('/api/v1/settings/shop', {
      version: settings.body.version,
      receiptFooter: 'Two',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
  });

  it('rejects bad values through the contract', async () => {
    const settings = await admin.get('/api/v1/settings/shop');
    const res = await admin.patch('/api/v1/settings/shop', {
      version: settings.body.version,
      lockout: { maxFailedAttempts: 1, lockMinutes: 15 },
    });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toContain('lockout');
  });
});

describe('branches', () => {
  it('bank details are not printed unless switched on', async () => {
    const res = await admin.post(
      '/api/v1/branches',
      { name: 'Clifton', address: 'Block 5, Clifton', bankDetails: 'Account 0001' },
      newKey(),
    );
    expect(res.status).toBe(201);
    expect(res.body.printBankDetails).toBe(false);
  });

  it('branch names are unique within a shop', async () => {
    await admin.post('/api/v1/branches', { name: 'Gulshan', address: 'Block 13' }, newKey());
    const again = await admin.post(
      '/api/v1/branches',
      { name: 'Gulshan', address: 'Block 14' },
      newKey(),
    );
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_EXISTS');
  });
});

describe('language per user (SHP-5)', () => {
  it('is saved on the user and returned by /me', async () => {
    const me = await admin.get('/api/v1/me');
    const res = await admin.patch('/api/v1/me', { language: 'ur' });
    expect(res.status).toBe(200);
    expect((await admin.get('/api/v1/me')).body.language).toBe('ur');
    await admin.patch('/api/v1/me', { language: me.body.language });
  });
});

describe('Idempotency-Key', () => {
  it('a repeated request returns the first answer and creates nothing new', async () => {
    const key = newKey();
    const body = { name: 'Retry role', permissions: ['customers.view'] };
    const first = await admin.post('/api/v1/roles', body, key);
    const second = await admin.post('/api/v1/roles', body, key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    const roles = await admin.get('/api/v1/roles');
    expect(roles.body.items.filter((r: { name: string }) => r.name === 'Retry role')).toHaveLength(
      1,
    );
  });

  it('the same key with a different body is refused', async () => {
    const key = newKey();
    await admin.post('/api/v1/roles', { name: 'Key role A', permissions: [] }, key);
    const reused = await admin.post('/api/v1/roles', { name: 'Key role B', permissions: [] }, key);
    expect(reused.status).toBe(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('is required where the contract asks for it', async () => {
    const res = await admin.post('/api/v1/roles', { name: 'No key', permissions: [] });
    expect(res.status).toBe(400);
  });
});
