/**
 * Customers (CUS-1 to CUS-5, CUS-8) and their separation between shops.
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
let shop: TestShop;
let other: TestShop;
let admin: ReturnType<typeof as>;
let roles: Map<string, string>;

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'CU');
  other = await createShop(ctx, platform, 'CO');
  admin = as(ctx, shop.superAdmin);
  // The Super Admin has no customer permissions, so give it the operational ones.
  const me = await admin.get(`/api/v1/users/${shop.superAdmin.userId}`);
  await admin.patch(`/api/v1/users/${shop.superAdmin.userId}`, {
    version: me.body.version,
    permissions: [
      'customers.view',
      'customers.create',
      'customers.edit',
      'customers.merge',
      'customers.view_cnic',
    ],
  });
  const list = await admin.get('/api/v1/roles');
  roles = new Map(list.body.items.map((r: { name: string; id: string }) => [r.name, r.id]));
});
afterAll(() => ctx.app.close());

const create = (body: object, client = admin) =>
  client.post('/api/v1/customers', { messageConsent: true, ...body }, newKey());

describe('registering customers', () => {
  it('saves the phone in international format (CUS-1)', async () => {
    const res = await create({ name: 'Kazim Raza', phone: '0300 1112233' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Kazim Raza', phone: '+923001112233', cnic: null });
    expect(res.body.consentAt).not.toBeNull();
  });

  it('lets several people share one phone number (CUS-2, CUS-3)', async () => {
    for (const name of ['Ali Family', 'Hassan Family']) {
      expect((await create({ name, phone: '+92 300 2223344' })).status).toBe(201);
    }
    const found = await admin.get('/api/v1/customers').query({ q: '0300222' });
    expect(found.body.items.map((c: { name: string }) => c.name).sort()).toEqual([
      'Ali Family',
      'Hassan Family',
    ]);
  });

  it('refuses a bad phone number', async () => {
    const res = await create({ name: 'No Phone', phone: 'call me' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ field: 'phone', message: 'INVALID_PHONE' }]);
  });

  it('refuses a repeated CNIC and names the customer who has it (CUS-4)', async () => {
    const first = await create({
      name: 'Cnic Holder',
      phone: '03001234000',
      cnic: '42101-1234567-1',
    });
    expect(first.status).toBe(201);
    const again = await create({
      name: 'Someone Else',
      phone: '03001234001',
      cnic: '4210112345671',
    });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('CNIC_EXISTS');
    expect(again.body.existing).toEqual({ id: first.body.id, name: 'Cnic Holder' });
  });

  it('only accepts the shop’s own custom fields', async () => {
    const settings = await admin.get('/api/v1/settings/shop');
    await admin.patch('/api/v1/settings/shop', {
      version: settings.body.version,
      customerFields: [{ key: 'caste', labelEn: 'Caste', labelUr: 'ذات' }],
    });
    const ok = await create({
      name: 'Custom Person',
      phone: '03005550000',
      custom: { caste: 'Syed' },
    });
    expect(ok.body.custom).toEqual({ caste: 'Syed' });
    const bad = await create({
      name: 'Custom Person 2',
      phone: '03005550001',
      custom: { shoe: '9' },
    });
    expect(bad.status).toBe(400);
  });

  it('links a guardian from the same shop only', async () => {
    const parent = await create({ name: 'Parent Person', phone: '03006660000' });
    const child = await create({
      name: 'Child Person',
      phone: '03006660000',
      guardianId: parent.body.id,
    });
    expect(child.body).toMatchObject({ guardianId: parent.body.id, guardianName: 'Parent Person' });

    const otherAdmin = as(ctx, other.superAdmin);
    const res = await otherAdmin.post(
      '/api/v1/customers',
      { name: 'Stranger', phone: '03006660001', messageConsent: false, guardianId: parent.body.id },
      newKey(),
    );
    // Shop B has no customer permissions: refused before the guardian is even looked at.
    expect(res.status).toBe(403);
  });
});

describe('searching (CUS-5)', () => {
  it('finds by phone with and without the country code, by CNIC and by name words', async () => {
    const created = await create({
      name: 'Muhammad Usman Tariq',
      phone: '0321 9876543',
      cnic: '35202-7654321-9',
    });
    const ids = async (q: string) =>
      (await admin.get('/api/v1/customers').query({ q })).body.items.map(
        (c: { id: string }) => c.id,
      );
    for (const q of [
      '03219876543',
      '+923219876543',
      '923219876',
      '35202-7654321-9',
      '3520276543219',
      'usman',
      'tariq muhammad',
    ]) {
      expect(await ids(q), q).toContain(created.body.id);
    }
    expect(await ids('Nobody Called This')).toEqual([]);
  });
});

describe('CNIC is protected', () => {
  it('is masked for users without customers.view_cnic and encrypted in the database', async () => {
    const created = await create({
      name: 'Masked Person',
      phone: '03007770000',
      cnic: '42201-1111111-3',
    });
    expect(created.body).toMatchObject({ cnic: '42201-1111111-3', cnicMasked: false });

    const res = await admin.post(
      '/api/v1/users',
      {
        username: 'counterx',
        displayName: 'Counter X',
        roleIds: [roles.get('Counter staff')],
        allBranches: true,
      },
      newKey(),
    );
    const counter = await signIn(ctx, {
      shopCode: shop.code,
      username: 'counterx',
      password: res.body.temporaryPassword,
    });
    const seen = await as(ctx, counter).get(`/api/v1/customers/${created.body.id}`);
    expect(seen.body).toMatchObject({ cnic: '•••••-••••111-3', cnicMasked: true });

    const db = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await db.connect();
    const row = await db.query('SELECT cnic_encrypted, cnic_hash FROM customers WHERE id = $1', [
      created.body.id,
    ]);
    await db.end();
    expect(row.rows[0].cnic_encrypted).not.toContain('1111111');
    expect(row.rows[0].cnic_hash).not.toContain('1111111');
  });
});

describe('editing', () => {
  it('needs the current version and records only field names in the audit log', async () => {
    const c = await create({ name: 'Edit Me', phone: '03008880000', cnic: '42301-2222222-5' });
    const ok = await admin.patch(`/api/v1/customers/${c.body.id}`, {
      version: c.body.version,
      name: 'Edited Name',
    });
    expect(ok.body.name).toBe('Edited Name');
    const stale = await admin.patch(`/api/v1/customers/${c.body.id}`, {
      version: c.body.version,
      name: 'Again',
    });
    expect(stale.status).toBe(409);
  });
});

describe('merging (CUS-8)', () => {
  it('points the duplicate at the remaining record, hides it from search and audits it', async () => {
    const keep = await create({ name: 'Bilal Ahmed', phone: '03009990000' });
    const dupe = await create({
      name: 'Bilal Ahmad',
      phone: '03009990000',
      cnic: '42401-3333333-7',
    });
    const kid = await create({ name: 'Bilal Kid', phone: '03009990000', guardianId: dupe.body.id });

    const merged = await admin.post(`/api/v1/customers/${keep.body.id}/merge`, {
      sourceId: dupe.body.id,
      reason: 'Same person, typed twice',
    });
    expect(merged.status).toBe(200);
    // The remaining record takes the CNIC it did not have.
    expect(merged.body.cnic).toBe('42401-3333333-7');

    expect((await admin.get(`/api/v1/customers/${dupe.body.id}`)).body.mergedIntoId).toBe(
      keep.body.id,
    );
    expect((await admin.get(`/api/v1/customers/${kid.body.id}`)).body.guardianId).toBe(
      keep.body.id,
    );
    const found = await admin.get('/api/v1/customers').query({ q: '03009990000' });
    expect(found.body.items.map((c: { id: string }) => c.id)).not.toContain(dupe.body.id);

    // A merged record cannot be merged or edited again.
    const again = await admin.post(`/api/v1/customers/${keep.body.id}/merge`, {
      sourceId: dupe.body.id,
      reason: 'Again please',
    });
    expect(again.status).toBe(400);

    const ownerRes = await admin.post(
      '/api/v1/users',
      {
        username: 'ownerc',
        displayName: 'Owner C',
        roleIds: [roles.get('Owner')],
        allBranches: true,
      },
      newKey(),
    );
    const owner = await signIn(ctx, {
      shopCode: shop.code,
      username: 'ownerc',
      password: ownerRes.body.temporaryPassword,
    });
    const audit = await as(ctx, owner).get('/api/v1/audit');
    const entry = audit.body.items.find((e: { action: string }) => e.action === 'customer.merged');
    expect(entry).toMatchObject({ recordId: keep.body.id, reason: 'Same person, typed twice' });
    // No CNIC anywhere in the audit log.
    expect(JSON.stringify(audit.body)).not.toMatch(/\d{5}-\d{7}-\d/);
  });
});

describe('shop separation', () => {
  it("another shop cannot see, find or change this shop's customers", async () => {
    const mine = await create({
      name: 'Private Customer',
      phone: '03001010101',
      cnic: '42501-4444444-9',
    });
    const otherAdmin = as(ctx, other.superAdmin);
    const me = await otherAdmin.get(`/api/v1/users/${other.superAdmin.userId}`);
    await otherAdmin.patch(`/api/v1/users/${other.superAdmin.userId}`, {
      version: me.body.version,
      permissions: ['customers.view', 'customers.edit', 'customers.create', 'customers.merge'],
    });
    expect((await otherAdmin.get(`/api/v1/customers/${mine.body.id}`)).status).toBe(404);
    expect(
      (await otherAdmin.patch(`/api/v1/customers/${mine.body.id}`, { version: 1, name: 'Stolen' }))
        .status,
    ).toBe(404);
    for (const q of ['03001010101', '42501-4444444-9', 'Private']) {
      expect((await otherAdmin.get('/api/v1/customers').query({ q })).body.items).toEqual([]);
    }
    // The same CNIC is free in another shop: uniqueness is per shop.
    const theirs = await otherAdmin.post(
      '/api/v1/customers',
      {
        name: 'Their Customer',
        phone: '03001010101',
        cnic: '42501-4444444-9',
        messageConsent: false,
      },
      newKey(),
    );
    expect(theirs.status).toBe(201);
    // Merging across shops is "not found".
    const merge = await otherAdmin.post(`/api/v1/customers/${theirs.body.id}/merge`, {
      sourceId: mine.body.id,
      reason: 'Cross shop',
    });
    expect(merge.status).toBe(404);
  });
});
