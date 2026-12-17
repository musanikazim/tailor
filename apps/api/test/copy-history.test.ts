/**
 * Copying orders (ORD-8 to ORD-10), the customer history (CUS-6, CUS-7) and
 * fabric photos (ORD-3, SEC-4). Acceptance test 9 "Repeat order" is the
 * first case.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stripImageMetadata } from '../src/settings/image-metadata.js';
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
let counterB: Client;
let counterToken: string;
let branchA: string;
let branchB: string;
let forms: Map<string, string>;
let customerId: string;

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'CP');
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
      'work.view_all',
      'work.update_status',
      'work.alter',
      'payments.view',
      'payments.record',
    ],
  });
  for (const [name, prefix] of [
    ['Main', 'A'],
    ['Mall', 'B'],
  ] as const) {
    const made = await admin.post('/api/v1/branches', { name, address: `${name} road` }, newKey());
    await admin.put(`/api/v1/branches/${made.body.id}/numbering`, {
      version: null,
      prefix,
      separator: '/',
      length: 3,
      start: 1,
      suffix: '',
      yearlyRestart: false,
    });
    if (prefix === 'A') branchA = made.body.id;
    else branchB = made.body.id;
  }
  const list = await admin.get('/api/v1/forms').query({ usable: true });
  forms = new Map(
    list.body.items.map((f: { nameEn: string; id: string; published: { id: string } }) => [
      f.nameEn,
      `${f.id}|${f.published.id}`,
    ]),
  );
  customerId = (
    await admin.post(
      '/api/v1/customers',
      { name: 'Repeat Customer', phone: '0300 4445556', messageConsent: false },
      newKey(),
    )
  ).body.id;

  // A counter user of branch B only.
  const user = await admin.post(
    '/api/v1/users',
    {
      username: 'counterb',
      displayName: 'Counter B',
      branchIds: [branchB],
      permissions: ['customers.view', 'orders.view', 'orders.create', 'orders.submit'],
    },
    newKey(),
  );
  const session = await signIn(ctx, {
    shopCode: shop.code,
    username: 'counterb',
    password: user.body.temporaryPassword,
  });
  counterToken = session.token;
  counterB = as(ctx, session);
});
afterAll(() => ctx.app.close());

const formId = (name: string) => forms.get(name)!.split('|')[0]!;
const versionId = (name: string) => forms.get(name)!.split('|')[1]!;

async function move(id: string, action: string, extra: object = {}) {
  const current = await admin.get(`/api/v1/work-items/${id}`);
  const res = await admin.post(`/api/v1/work-items/${id}/transitions`, {
    action,
    version: current.body.version,
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

/** Takes a piece to Ready for delivery, where an alteration can be asked for. */
async function makeReady(id: string) {
  await move(id, 'advance', { stitchedBy: 'Akram' });
  const stitched = await move(id, 'advance');
  if (stitched.status === 'awaiting_trial' || stitched.status === 'stitched') {
    await move(id, 'finalize');
  }
  return move(id, 'ready');
}

/** A submitted shirt order in branch A with one altered piece. */
async function lastYearsOrder() {
  const draft = await admin.post(
    '/api/v1/orders',
    {
      branchId: branchA,
      customerId,
      deliveryDate: '2026-01-20',
      lines: [
        {
          formVersionId: versionId('Shirt'),
          quantity: 2,
          chargePerPiece: '1500',
          instructions: 'Double stitch',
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
  const order = await admin.post(
    `/api/v1/orders/${draft.body.id}/submit`,
    { version: draft.body.version },
    newKey(),
  );
  expect(order.status, JSON.stringify(order.body)).toBe(200);
  const piece = await makeReady(order.body.lines[0].pieces[0].id);
  const altered = await admin.post(`/api/v1/work-items/${piece.id}/alterations`, {
    version: piece.version,
    requestText: 'Chest a little loose',
    changes: { shirt_chest: { value: '41.5', unit: 'inch' } },
    dueDate: '2026-01-25',
  });
  expect(altered.status, JSON.stringify(altered.body)).toBe(200);
  return (await admin.get(`/api/v1/orders/${order.body.id}`)).body;
}

describe('copying an order (ORD-8 to ORD-10, acceptance test 9)', () => {
  it('copies with altered values first, needs a check, and leaves the old order alone', async () => {
    const old = await lastYearsOrder();
    const copy = await admin.post(`/api/v1/orders/${old.id}/copy`, { branchId: branchA }, newKey());
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    const line = copy.body.lines[0];
    expect(copy.body).toMatchObject({ status: 'draft', receiptNo: null });
    expect(line.values.shirt_chest.value).toBe('41.5'); // altered first
    expect(line.copy.originalValues.shirt_chest.value).toBe('42');
    expect(line.copy.fromReceiptNo).toBe(old.receiptNo);
    expect(line.chargePerPiece).toBe('1500.00');
    expect(line.instructions).toBe('Double stitch');

    // Unchecked copies cannot be submitted.
    const refused = await admin.post(
      `/api/v1/orders/${copy.body.id}/submit`,
      { version: copy.body.version },
      newKey(),
    );
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body.errors)).toContain('NOT_CONFIRMED');

    // Saving with copiedFromLineId keeps the mark; leaving it out confirms.
    const lineInput = {
      formVersionId: line.form.versionId,
      quantity: 2,
      chargePerPiece: '1500',
      values: line.values,
    };
    const kept = await admin.patch(`/api/v1/orders/${copy.body.id}`, {
      version: copy.body.version,
      deliveryDate: '2027-01-20',
      lines: [{ ...lineInput, copiedFromLineId: line.copy.fromLineId }],
    });
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    expect(kept.body.lines[0].copy).not.toBeNull();
    const checked = await admin.patch(`/api/v1/orders/${copy.body.id}`, {
      version: kept.body.version,
      lines: [lineInput],
    });
    expect(checked.body.lines[0].copy).toBeNull();
    const submitted = await admin.post(
      `/api/v1/orders/${copy.body.id}/submit`,
      { version: checked.body.version },
      newKey(),
    );
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    expect(submitted.body.receiptNo).not.toBe(old.receiptNo);

    const again = (await admin.get(`/api/v1/orders/${old.id}`)).body;
    expect(again.version).toBe(old.version);
    expect(again.lines[0].values).toEqual(old.lines[0].values);
  });

  it('copies to another garment through field links only (ORD-9)', async () => {
    const old = await lastYearsOrder();
    const copy = await admin.post(
      `/api/v1/orders/${old.id}/copy`,
      { branchId: branchA, lines: [{ lineId: old.lines[0].id, formId: formId('Kurta Pajama') }] },
      newKey(),
    );
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    const values = copy.body.lines[0].values;
    expect(values.kp_chest.value).toBe('41.5');
    expect(values.kp_length).toBeUndefined(); // lengths are not linked
    // A charge for another garment is not carried over.
    expect(copy.body.lines[0].chargePerPiece).toBe('0.00');
  });

  it("does not carry amounts from another branch's order", async () => {
    const old = await lastYearsOrder();
    const copy = await counterB.post(
      `/api/v1/orders/${old.id}/copy`,
      { branchId: branchB },
      newKey(),
    );
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    expect(copy.body.view).toBe('work');
    expect(copy.body.lines[0]).not.toHaveProperty('chargePerPiece');
    expect(copy.body).not.toHaveProperty('totals');
    const saved = await admin.get(`/api/v1/orders/${copy.body.id}`);
    expect(saved.body.lines[0].chargePerPiece).toBe('0.00');
    expect(copy.body.lines[0].values.shirt_chest.value).toBe('41.5');
  });

  it('refuses copiedFromLineId on a line that was not copied', async () => {
    const res = await admin.post(
      '/api/v1/orders',
      {
        branchId: branchA,
        customerId,
        lines: [
          {
            formVersionId: versionId('Shirt'),
            quantity: 1,
            chargePerPiece: '100',
            copiedFromLineId: '01900000-0000-7000-8000-000000000001',
          },
        ],
      },
      newKey(),
    );
    expect(res.status).toBe(400);
  });
});

describe('customer history (CUS-6, CUS-7)', () => {
  it('lists every branch, with labels and alterations, and never amounts', async () => {
    await lastYearsOrder();
    const res = await counterB.get(`/api/v1/customers/${customerId}/history`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const fromA = res.body.items.find((o: { branch: { id: string } }) => o.branch.id === branchA);
    expect(fromA.canOpen).toBe(false);
    const line = fromA.lines[0];
    expect(line.definition.groups[0].fields.length).toBeGreaterThan(0);
    expect(line.alterations[0].requestText).toBe('Chest a little loose');
    expect(line.alteredValues.shirt_chest.value).toBe('41.5');
    expect(JSON.stringify(res.body)).not.toMatch(/"(total|paid|balance|chargePerPiece)"/);
    // The order itself stays closed to branch B.
    expect((await counterB.get(`/api/v1/orders/${fromA.id}`)).status).toBe(404);
  });
});

/** A tiny JPEG-shaped file with an Exif block holding a fake GPS tag. */
function jpegWithLocation(): Buffer {
  const app1Data = Buffer.from('Exif\0\0GPSLatitude=31.5204');
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1]),
    Buffer.from([0, app1Data.length + 2]),
    app1Data,
  ]);
  const app0Data = Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1');
  const app0 = Buffer.concat([
    Buffer.from([0xff, 0xe0]),
    Buffer.from([0, app0Data.length + 2]),
    app0Data,
  ]);
  const scan = Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, app1, scan]);
}

describe('fabric photos (ORD-3, SEC-4)', () => {
  it('removes location data, links the photo to a piece, and the link expires', async () => {
    const upload = await ctx.http
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${shop.superAdmin.token}`)
      .set('Idempotency-Key', newKey())
      .field('purpose', 'fabric')
      .attach('file', jpegWithLocation(), { filename: 'fabric.jpg', contentType: 'image/jpeg' });
    expect(upload.status, JSON.stringify(upload.body)).toBe(201);
    const link = await admin.get(`/api/v1/files/${upload.body.id}/link`);
    const stored = await ctx.http.get(link.body.url).buffer(true);
    expect(stored.status).toBe(200);
    expect(stored.body.toString('latin1')).not.toContain('GPS');
    expect(stored.body.toString('latin1')).toContain('JFIF');

    const old = await lastYearsOrder();
    const piece = old.lines[0].pieces[1];
    const set = await admin.put(`/api/v1/work-items/${piece.id}/fabric`, {
      version: piece.version,
      fileId: upload.body.id,
      note: 'Blue cotton',
    });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body).toMatchObject({ fabricFileId: upload.body.id, fabricNote: 'Blue cotton' });

    // A changed link is refused, like an expired one.
    const tampered = link.body.url.replace(/expires=\d+/, 'expires=9999999999');
    expect((await ctx.http.get(tampered)).status).toBe(404);
  });

  it('a counter user may upload fabric photos but not the logo', async () => {
    const upload = (purpose: string) =>
      ctx.http
        .post('/api/v1/files')
        .set('Authorization', `Bearer ${counterToken}`)
        .set('Idempotency-Key', newKey())
        .field('purpose', purpose)
        .attach('file', jpegWithLocation(), { filename: 'x.jpg', contentType: 'image/jpeg' });
    expect((await upload('fabric')).status).toBe(201);
    expect((await upload('logo')).status).toBe(403);
  });
});

describe('picture data removal', () => {
  it('drops text chunks from PNG and EXIF from WebP', () => {
    const chunk = (kind: string, data: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length, 0);
      head.write(kind, 4, 'latin1');
      return Buffer.concat([head, data, Buffer.alloc(4)]);
    };
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', Buffer.alloc(13)),
      chunk('tEXt', Buffer.from('GPS\0here')),
      chunk('IDAT', Buffer.from([1, 2, 3])),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    const cleanPng = stripImageMetadata(png, 'image/png');
    expect(cleanPng.toString('latin1')).not.toContain('GPS');
    expect(cleanPng.toString('latin1')).toContain('IDAT');

    const riff = (kind: string, data: Buffer) => {
      const head = Buffer.alloc(8);
      head.write(kind, 0, 'latin1');
      head.writeUInt32LE(data.length, 4);
      return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
    };
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x08 | 0x04;
    const body = Buffer.concat([
      riff('VP8X', vp8x),
      riff('VP8 ', Buffer.from([1, 2, 3, 4])),
      riff('EXIF', Buffer.from('GPSdata')),
    ]);
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0, 0, 0, 0]),
      Buffer.from('WEBP'),
      body,
    ]);
    webp.writeUInt32LE(body.length + 4, 4);
    const cleanWebp = stripImageMetadata(webp, 'image/webp');
    expect(cleanWebp.toString('latin1')).not.toContain('GPS');
    expect(cleanWebp.readUInt32LE(4)).toBe(cleanWebp.length - 8);
    expect(cleanWebp[20]! & 0x0c).toBe(0);
  });
});
