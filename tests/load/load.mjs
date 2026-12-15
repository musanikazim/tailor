#!/usr/bin/env node
/**
 * Load test (PRF-1, PRF-2, NUM-2). Test machines only: it adds a new shop
 * with 100,000 invented customers every time it runs.
 *
 *   pnpm --filter @tailor/e2e run load
 *
 * Needs the stack running (`docker compose up`) and the database reachable
 * with MIGRATION_DATABASE_URL from .env. Settings:
 *   LOAD_BASE_URL   the web address (default http://localhost:8080)
 *   LOAD_CUSTOMERS  customers to create (default 100000)
 *   LOAD_USERS      people submitting at the same moment (default 50)
 *
 * What it measures, through the public API like any screen:
 *   1. Customer search by name and by phone: every search under 1 second.
 *   2. LOAD_USERS orders submitted at the same moment: each under 2 seconds,
 *      and the numbers issued are unique and in sequence with no gaps.
 * Each simulated person has their own API key, as each would have their own
 * sign-in, so the per-key rate limit does not slow the test.
 * Exits with 1 when a target is missed.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  createPrismaClient,
  insertStarterForms,
  insertStarterRoles,
  insertStarterStages,
  keyedHash,
} from '@tailor/database';

const root = join(import.meta.dirname, '..', '..');
for (const file of ['.env.custom', '.env']) {
  if (existsSync(join(root, file))) process.loadEnvFile(join(root, file));
}
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run the load test in production.');
  process.exit(1);
}

const BASE = `${process.env.LOAD_BASE_URL ?? 'http://localhost:8080'}/api/v1`;
const CUSTOMERS = Number(process.env.LOAD_CUSTOMERS ?? 100_000);
const USERS = Number(process.env.LOAD_USERS ?? 50);
const SEARCH_LIMIT_MS = 1_000;
const SUBMIT_LIMIT_MS = 2_000;

const db = createPrismaClient(process.env.MIGRATION_DATABASE_URL, 2);
const encryptionKey = Buffer.from(process.env.ENCRYPTION_KEY ?? '', 'base64');

/** Creates the test shop, its branch, numbering and one API key per simulated person. */
async function makeShop() {
  const code = `LOAD${randomBytes(3).toString('hex').toUpperCase()}`;
  const keys = [];
  const shop = await db.$transaction(
    async (tx) => {
      const created = await tx.shop.create({ data: { code, name: `Load test ${code}` } });
      const branch = await tx.branch.create({
        data: { shopId: created.id, name: 'Load branch', address: 'Test road' },
      });
      await tx.numberSeries.create({
        data: {
          shopId: created.id,
          branchId: branch.id,
          prefix: 'L',
          separator: '/',
          length: 4,
          startNumber: 1,
          nextNumber: 1,
          suffix: '',
          suffixValue: '',
          yearlyRestart: false,
          year: new Date().getFullYear(),
          prefixKey: 'L',
          suffixKey: '',
        },
      });
      const roles = await insertStarterRoles(tx, created.id);
      await insertStarterForms(tx, created.id);
      await insertStarterStages(tx, created.id, roles);
      for (let i = 0; i < USERS; i++) {
        const publicId = `key_${randomBytes(8).toString('hex')}`;
        const secret = randomBytes(32).toString('base64url');
        await tx.apiClient.create({
          data: {
            shopId: created.id,
            name: `Load user ${i + 1}`,
            kind: 'api_key',
            publicId,
            secretHash: keyedHash(encryptionKey, 'api-key', secret),
            scopes: ['customers:write', 'orders:write', 'measurements:read'],
          },
        });
        keys.push(`${publicId}.${secret}`);
      }
      return { ...created, branchId: branch.id };
    },
    { timeout: 60_000 },
  );
  return { shop, keys };
}

/** 100,000 customers in one statement: common names, and phone numbers in sequence. */
async function addCustomers(shopId) {
  const first = [
    'Ali',
    'Ahmed',
    'Hassan',
    'Usman',
    'Bilal',
    'Hamza',
    'Fatima',
    'Ayesha',
    'Zainab',
    'Sana',
  ];
  const last = [
    'Khan',
    'Raza',
    'Sheikh',
    'Malik',
    'Qureshi',
    'Butt',
    'Chaudhry',
    'Mirza',
    'Siddiqui',
    'Javed',
  ];
  await db.$executeRawUnsafe(
    `INSERT INTO customers (id, shop_id, name, phone, updated_at)
     SELECT gen_random_uuid(), $1::uuid,
            ($2::text[])[1 + i % 10] || ' ' || ($3::text[])[1 + (i / 10) % 10] || ' ' || i,
            '+92300' || lpad(i::text, 7, '0'),
            now()
     FROM generate_series(1, $4::int) AS i`,
    shopId,
    first,
    last,
    CUSTOMERS,
  );
  // Fresh statistics, as the database would have after normal use.
  await db.$executeRawUnsafe('ANALYZE customers');
}

async function call(key, method, path, body) {
  const started = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'X-Api-Key': key,
      'Content-Type': 'application/json',
      ...(method === 'POST' ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ms = performance.now() - started;
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
  return { json, ms };
}

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const summary = (values) =>
  `median ${percentile(values, 50).toFixed(0)} ms, 95% ${percentile(values, 95).toFixed(0)} ms, slowest ${Math.max(...values).toFixed(0)} ms`;

async function main() {
  console.log(`Creating a test shop with ${CUSTOMERS} customers and ${USERS} people...`);
  const { shop, keys } = await makeShop();
  let started = performance.now();
  await addCustomers(shop.id);
  console.log(`  customers added in ${((performance.now() - started) / 1000).toFixed(1)} s`);

  // 1. Search (PRF-1): names, parts of names and phone numbers, as typed at the counter.
  const searches = [
    'Ali',
    'Hassan Kha',
    'Fatima Raza 4',
    'Zainab Javed',
    '0300 0012',
    '03000099',
    '+92300004',
    'Usman Butt 77',
  ];
  const searchTimes = [];
  for (let round = 0; round < 4; round++) {
    for (const q of searches) {
      const { ms } = await call(keys[0], 'GET', `/customers?q=${encodeURIComponent(q)}&limit=20`);
      searchTimes.push(ms);
    }
  }
  const searchOk = Math.max(...searchTimes) < SEARCH_LIMIT_MS;
  console.log(`Customer search (${searchTimes.length} searches): ${summary(searchTimes)}`);

  // 2. Submit at the same moment (PRF-2, NUM-2).
  const forms = (await call(keys[0], 'GET', '/forms?usable=true&limit=200')).json;
  const shirt = forms.items.find((f) => f.nameEn === 'Shirt');
  const customers = (await call(keys[0], 'GET', '/customers?q=Ali&limit=100')).json.items;
  const drafts = await Promise.all(
    keys.map(async (key, i) => {
      const { json } = await call(key, 'POST', '/orders', {
        branchId: shop.branchId,
        customerId: customers[i % customers.length].id,
        deliveryDate: '2027-06-01',
        lines: [
          {
            formVersionId: shirt.published.id,
            quantity: 2,
            chargePerPiece: '1500',
            values: {
              shirt_length: { value: '29', unit: 'inch' },
              shirt_chest: { value: '42', unit: 'inch' },
            },
          },
        ],
      });
      return { key, draft: json };
    }),
  );
  started = performance.now();
  const submitted = await Promise.all(
    drafts.map(({ key, draft }) =>
      call(key, 'POST', `/orders/${draft.id}/submit`, { version: draft.version }),
    ),
  );
  const wall = performance.now() - started;
  const submitTimes = submitted.map((s) => s.ms);
  const numbers = submitted.map((s) => s.json.receiptNo).sort();
  const expected = Array.from({ length: USERS }, (_, i) => `L/${String(i + 1).padStart(4, '0')}`);
  const numbersOk = JSON.stringify(numbers) === JSON.stringify(expected);
  const submitOk = Math.max(...submitTimes) < SUBMIT_LIMIT_MS;
  console.log(
    `Submit, ${USERS} at once: ${summary(submitTimes)}; all done in ${wall.toFixed(0)} ms`,
  );
  console.log(
    `Receipt numbers: ${numbersOk ? `L/0001 to L/${String(USERS).padStart(4, '0')}, no repeats or gaps` : numbers.join(', ')}`,
  );

  console.log('');
  console.log(`PRF-1 search under 1 s:   ${searchOk ? 'PASS' : 'FAIL'}`);
  console.log(`PRF-2 submit under 2 s:   ${submitOk ? 'PASS' : 'FAIL'}`);
  console.log(`NUM-2 numbers in order:   ${numbersOk ? 'PASS' : 'FAIL'}`);
  console.log(`Test shop left in place: ${shop.code}`);
  return searchOk && submitOk && numbersOk;
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} finally {
  await db.$disconnect();
}
