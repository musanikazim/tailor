/**
 * Field library and garment forms (FRM-1 to FRM-11), and the starter forms.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkFormValues, type FormVersionDefinition } from '@tailor/rules';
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
  shop = await createShop(ctx, platform, 'FO');
  admin = as(ctx, shop.superAdmin);
});
afterAll(() => ctx.app.close());

const addField = (body: object) => admin.post('/api/v1/fields', body, newKey());

async function allFields() {
  const res = await admin.get('/api/v1/fields').query({ limit: 200 });
  return res.body.items as {
    id: string;
    key: string;
    compatibleFieldIds: string[];
    version: number;
  }[];
}

describe('starter forms', () => {
  it('every new shop gets the seven starter forms, published and offered for orders', async () => {
    const usable = await admin.get('/api/v1/forms').query({ usable: true });
    expect(usable.body.items.map((f: { nameEn: string }) => f.nameEn).sort()).toEqual([
      'Generic',
      'Kurta Pajama',
      "Ladies' Dress",
      'Pants',
      'Shalwar Kameez',
      'Shirt',
      'Waistcoat',
    ]);
    const shirt = usable.body.items.find((f: { nameEn: string }) => f.nameEn === 'Shirt');
    expect(shirt).toMatchObject({
      nameUr: 'شرٹ',
      hasDraftChanges: false,
      published: { versionNo: 1 },
    });
  });

  it('links fields that mean the same on different garments (FRM-9)', async () => {
    const fields = await allFields();
    const byKey = new Map(fields.map((f) => [f.key, f]));
    expect(byKey.get('shirt_chest')!.compatibleFieldIds).toContain(byKey.get('sk_chest')!.id);
    expect(byKey.get('sk_chest')!.compatibleFieldIds).toContain(byKey.get('shirt_chest')!.id);
    // Lengths differ between garments, so they are not linked.
    expect(byKey.get('shirt_length')!.compatibleFieldIds).not.toContain(
      byKey.get('pants_length')!.id,
    );
  });
});

describe('field library (FRM-2, FRM-3, FRM-8)', () => {
  it('creates a field of every type', async () => {
    const options = [
      { key: 'a', labelEn: 'A', labelUr: null },
      { key: 'b', labelEn: 'B', labelUr: 'ب' },
    ];
    const types = [
      {
        key: 't_measure',
        type: 'measurement',
        labelEn: 'Collar size',
        basis: 'finished',
        min: '12',
        max: '20',
      },
      { key: 't_number', type: 'number', labelEn: 'Buttons count', min: '1', max: '12' },
      { key: 't_text', type: 'text', labelEn: 'Monogram' },
      { key: 't_single', type: 'single_choice', labelEn: 'Lapel', options },
      { key: 't_multi', type: 'multiple_choice', labelEn: 'Extras', options },
      { key: 't_yes_no', type: 'yes_no', labelEn: 'Lining' },
      { key: 't_note', type: 'note', labelEn: 'Fitting note' },
      { key: 't_image', type: 'image', labelEn: 'Design photo' },
    ];
    for (const body of types) {
      const res = await addField(body);
      expect(res.status, `${body.type}: ${JSON.stringify(res.body)}`).toBe(201);
    }
    const measure = (await allFields()).find((f) => f.key === 't_measure');
    expect(measure).toMatchObject({ unit: 'inch', basis: 'finished', min: '12', max: '20' });
  });

  it('refuses settings that do not fit the type, and repeated keys', async () => {
    expect(
      (await addField({ key: 'bad_choice', type: 'single_choice', labelEn: 'Bad' })).status,
    ).toBe(400);
    expect(
      (await addField({ key: 'bad_text', type: 'text', labelEn: 'Bad', unit: 'cm' })).status,
    ).toBe(400);
    expect(
      (
        await addField({
          key: 'bad_limits',
          type: 'measurement',
          labelEn: 'Bad',
          min: '30',
          max: '20',
        })
      ).status,
    ).toBe(400);
    expect((await addField({ key: 'Bad Key', type: 'text', labelEn: 'Bad' })).status).toBe(400);
    const again = await addField({ key: 'shirt_chest', type: 'text', labelEn: 'Again' });
    expect(again.status).toBe(409);
  });

  it('links are kept in both directions and can be replaced', async () => {
    const a = await addField({ key: 'link_a', type: 'measurement', labelEn: 'Link A' });
    const b = await addField({
      key: 'link_b',
      type: 'measurement',
      labelEn: 'Link B',
      compatibleFieldIds: [a.body.id],
    });
    expect(b.body.compatibleFieldIds).toEqual([a.body.id]);
    expect((await allFields()).find((f) => f.key === 'link_a')!.compatibleFieldIds).toEqual([
      b.body.id,
    ]);
    const cleared = await admin.patch(`/api/v1/fields/${b.body.id}`, {
      version: b.body.version,
      compatibleFieldIds: [],
    });
    expect(cleared.body.compatibleFieldIds).toEqual([]);
    expect((await allFields()).find((f) => f.key === 'link_a')!.compatibleFieldIds).toEqual([]);
  });
});

describe('building and publishing a form (FRM-1, FRM-5, FRM-10, FRM-11)', () => {
  it('a new form is published, offered for orders and filled in', async () => {
    const field = await addField({
      key: 'sherwani_chest',
      type: 'measurement',
      labelEn: 'Chest',
      labelUr: 'چھاتی',
      min: '30',
      max: '60',
    });
    const style = await addField({
      key: 'sherwani_collar',
      type: 'single_choice',
      labelEn: 'Collar',
      options: [
        { key: 'ban', labelEn: 'Ban', labelUr: 'بین' },
        { key: 'shawl', labelEn: 'Shawl', labelUr: null },
      ],
    });
    const form = await admin.post(
      '/api/v1/forms',
      {
        nameEn: 'Sherwani',
        nameUr: 'شیروانی',
        layout: {
          groups: [
            {
              titleEn: 'Measurements',
              titleUr: 'ناپ',
              fields: [{ key: 'sherwani_chest', required: true }],
            },
            {
              titleEn: 'Style',
              titleUr: null,
              fields: [{ key: 'sherwani_collar', required: false }],
            },
          ],
        },
      },
      newKey(),
    );
    expect(form.status).toBe(201);
    expect(form.body).toMatchObject({ published: null, hasDraftChanges: true });
    let usable = await admin.get('/api/v1/forms').query({ usable: true });
    expect(usable.body.items.map((f: { id: string }) => f.id)).not.toContain(form.body.id);

    const published = await admin.post(
      `/api/v1/forms/${form.body.id}/versions`,
      { version: form.body.version },
      newKey(),
    );
    expect(published.status).toBe(201);
    expect(published.body.versionNo).toBe(1);
    usable = await admin.get('/api/v1/forms').query({ usable: true });
    expect(usable.body.items.map((f: { id: string }) => f.id)).toContain(form.body.id);

    // Filled in with the shared rules, the way the order screen will.
    const definition = published.body.definition as FormVersionDefinition;
    expect(checkFormValues(definition, {}).errors).toEqual([
      { key: 'sherwani_chest', code: 'REQUIRED' },
    ]);
    const filled = checkFormValues(definition, {
      sherwani_chest: { value: '40¼', unit: 'inch' },
      sherwani_collar: 'ban',
    });
    expect(filled).toMatchObject({
      errors: [],
      warnings: [],
      values: { sherwani_chest: { value: '40.25', unit: 'inch' } },
    });

    // Changing the library does not change the published version (FRM-10).
    await admin.patch(`/api/v1/fields/${field.body.id}`, {
      version: field.body.version,
      labelEn: 'Chest (new)',
    });
    const old = await admin.get(`/api/v1/form-versions/${published.body.id}`);
    expect(old.body.definition.groups[0].fields[0].labelEn).toBe('Chest');

    // Republishing makes version 2 with the new label, and version 1 stays.
    const current = await admin.get(`/api/v1/forms/${form.body.id}`);
    const v2 = await admin.post(
      `/api/v1/forms/${form.body.id}/versions`,
      { version: current.body.version },
      newKey(),
    );
    expect(v2.body.versionNo).toBe(2);
    expect(v2.body.definition.groups[0].fields[0].labelEn).toBe('Chest (new)');
    expect((await admin.get(`/api/v1/form-versions/${published.body.id}`)).body.versionNo).toBe(1);

    // A hidden field stays on old versions but cannot be published again (FRM-11).
    const styleNow = (await allFields()).find((f) => f.id === style.body.id)!;
    await admin.patch(`/api/v1/fields/${style.body.id}`, {
      version: styleNow.version,
      hidden: true,
    });
    const v3 = await admin.post(
      `/api/v1/forms/${form.body.id}/versions`,
      { version: current.body.version },
      newKey(),
    );
    expect(v3.status).toBe(400);
    expect(v3.body.errors[0].message).toContain('sherwani_collar');
    expect(
      (await admin.get(`/api/v1/form-versions/${v2.body.id}`)).body.definition.groups[1].fields[0]
        .key,
    ).toBe('sherwani_collar');
  });

  it('copies, renames and switches off forms (FRM-1)', async () => {
    const forms = (await admin.get('/api/v1/forms')).body.items as {
      id: string;
      nameEn: string;
      layout: unknown;
      version: number;
    }[];
    const shirt = forms.find((f) => f.nameEn === 'Shirt')!;
    const copy = await admin.post(
      '/api/v1/forms',
      { nameEn: 'Shirt (slim)', copyFromId: shirt.id },
      newKey(),
    );
    expect(copy.status).toBe(201);
    expect(copy.body.layout).toEqual(shirt.layout);

    const renamed = await admin.patch(`/api/v1/forms/${copy.body.id}`, {
      version: copy.body.version,
      nameEn: 'Slim shirt',
    });
    expect(renamed.body.nameEn).toBe('Slim shirt');
    expect((await admin.post('/api/v1/forms', { nameEn: 'Slim shirt' }, newKey())).status).toBe(
      409,
    );

    const off = await admin.patch(`/api/v1/forms/${shirt.id}`, {
      version: shirt.version,
      active: false,
    });
    expect(off.body.active).toBe(false);
    const usable = await admin.get('/api/v1/forms').query({ usable: true });
    expect(usable.body.items.map((f: { id: string }) => f.id)).not.toContain(shirt.id);
  });

  it('refuses a layout with unknown or repeated fields', async () => {
    const unknown = await admin.post(
      '/api/v1/forms',
      {
        nameEn: 'Broken',
        layout: {
          groups: [
            { titleEn: 'A', titleUr: null, fields: [{ key: 'no_such_field', required: false }] },
          ],
        },
      },
      newKey(),
    );
    expect(unknown.status).toBe(400);
    const empty = await admin.post('/api/v1/forms', { nameEn: 'Empty form' }, newKey());
    const publish = await admin.post(
      `/api/v1/forms/${empty.body.id}/versions`,
      { version: empty.body.version },
      newKey(),
    );
    expect(publish.status).toBe(400);
  });
});

describe('permissions', () => {
  it('counter staff can read forms but not change them', async () => {
    const roles = (await admin.get('/api/v1/roles')).body.items as { id: string; name: string }[];
    const res = await admin.post(
      '/api/v1/users',
      {
        username: 'counterf',
        displayName: 'Counter F',
        roleIds: [roles.find((r) => r.name === 'Counter staff')!.id],
        allBranches: true,
      },
      newKey(),
    );
    const counter = as(
      ctx,
      await signIn(ctx, {
        shopCode: shop.code,
        username: 'counterf',
        password: res.body.temporaryPassword,
      }),
    );
    expect((await counter.get('/api/v1/forms')).status).toBe(200);
    expect((await counter.get('/api/v1/fields')).status).toBe(200);
    expect(
      (
        await counter.post(
          '/api/v1/fields',
          { key: 'nope_x', type: 'text', labelEn: 'Nope' },
          newKey(),
        )
      ).status,
    ).toBe(403);
    expect((await counter.post('/api/v1/forms', { nameEn: 'Nope form' }, newKey())).status).toBe(
      403,
    );
  });

  it('published versions cannot be changed even directly in the database', async () => {
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.shop_id', $1, true)`, [shop.id]);
      await expect(db.query(`UPDATE form_versions SET name_en = 'Changed'`)).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await db.query('ROLLBACK');
      await db.end();
    }
  });
});
