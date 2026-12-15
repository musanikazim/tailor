/**
 * Sample data for development and demos. Never run it against production.
 *
 *   pnpm db:seed
 *
 * Creates a Platform Admin and two invented shops. Shop DEMO1 has two branches,
 * DEMO2 has one. Each shop gets one user for each starter role, with the same
 * usernames in both shops to show that usernames are unique per shop only.
 *
 * DEMO1 also gets a sandbox API key for trying the API from an outside app
 * (step 6), with every scope except webhooks.
 *
 * Passwords and the key are random and written to sample-credentials.txt in
 * the repository root, which git ignores. Running the seed again changes
 * nothing.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hash } from 'argon2';
import {
  createPrismaClient,
  insertStarterForms,
  insertStarterRoles,
  insertStarterStages,
  keyedHash,
} from '../index.js';

const repoRoot = join(import.meta.dirname, '..', '..', '..');
for (const file of ['.env.custom', '.env']) {
  const path = join(repoRoot, file);
  if (existsSync(path)) process.loadEnvFile(path);
}

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to load sample data in production.');
  process.exit(1);
}

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) {
  console.error('MIGRATION_DATABASE_URL is not set.');
  process.exit(1);
}

interface SampleUser {
  username: string;
  displayName: string;
  role: string;
  /** Branch names, or 'all' for every branch. */
  branches: string[] | 'all';
}

interface SampleShop {
  code: string;
  name: string;
  defaultLanguage: 'en' | 'ur';
  /** `prefix` starts the branch's receipt numbers, such as MB/001. */
  branches: { name: string; address: string; phones: string[]; prefix: string }[];
  users: SampleUser[];
}

const SHOPS: SampleShop[] = [
  {
    code: 'DEMO1',
    name: 'Noor Tailors',
    defaultLanguage: 'en',
    branches: [
      {
        name: 'Main Branch',
        address: '12 Market Road, Lahore',
        phones: ['+92 300 0000001'],
        prefix: 'MB',
      },
      {
        name: 'Saddar Branch',
        address: '4 Saddar Bazaar, Lahore',
        phones: ['+92 300 0000002'],
        prefix: 'SB',
      },
    ],
    users: [
      { username: 'superadmin', displayName: 'Sana Admin', role: 'super_admin', branches: 'all' },
      { username: 'itadmin', displayName: 'Imran IT', role: 'it_admin', branches: [] },
      { username: 'owner', displayName: 'Omar Owner', role: 'owner', branches: 'all' },
      {
        username: 'counter1',
        displayName: 'Kamran Counter',
        role: 'counter_staff',
        branches: ['Main Branch'],
      },
      {
        username: 'tailor1',
        displayName: 'Tariq Tailor',
        role: 'tailor',
        branches: ['Main Branch'],
      },
      {
        username: 'delivery1',
        displayName: 'Danish Delivery',
        role: 'delivery',
        branches: ['Saddar Branch'],
      },
    ],
  },
  {
    code: 'DEMO2',
    name: 'Hassan Stitching House',
    defaultLanguage: 'ur',
    branches: [
      {
        name: 'Main Branch',
        address: '7 Mall Road, Rawalpindi',
        phones: ['+92 300 0000003'],
        prefix: 'RW',
      },
    ],
    users: [
      { username: 'superadmin', displayName: 'Saima Admin', role: 'super_admin', branches: 'all' },
      { username: 'itadmin', displayName: 'Irfan IT', role: 'it_admin', branches: [] },
      { username: 'owner', displayName: 'Hassan Owner', role: 'owner', branches: 'all' },
      {
        username: 'counter1',
        displayName: 'Kashif Counter',
        role: 'counter_staff',
        branches: ['Main Branch'],
      },
      {
        username: 'tailor1',
        displayName: 'Tahir Tailor',
        role: 'tailor',
        branches: ['Main Branch'],
      },
      {
        username: 'delivery1',
        displayName: 'Dawood Delivery',
        role: 'delivery',
        branches: ['Main Branch'],
      },
    ],
  },
];

const newPassword = () => randomBytes(9).toString('base64url');

/** The installation's ENCRYPTION_KEY, which the API uses to hash API keys. */
function encryptionKey(): Buffer {
  const key = Buffer.from(process.env.ENCRYPTION_KEY ?? '', 'base64');
  if (key.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes, base64 encoded.');
  return key;
}

async function main(): Promise<void> {
  const db = createPrismaClient(connectionString!, 2);
  const lines: string[] = ['Sample sign-in details. Local use only. Do not commit.', ''];

  try {
    if (await db.shop.findUnique({ where: { code: SHOPS[0]!.code } })) {
      console.log('Sample data already exists. Nothing was changed.');
      return;
    }

    const platformPassword = newPassword();
    await db.platformAdmin.create({
      data: {
        username: 'platform',
        displayName: 'Platform Admin',
        passwordHash: await hash(platformPassword),
        mustChangePassword: false,
      },
    });
    lines.push(
      'Platform Admin (leave the shop code empty)',
      `  platform / ${platformPassword}`,
      '',
    );

    for (const sample of SHOPS) {
      lines.push(`Shop code ${sample.code} (${sample.name})`);
      await db.$transaction(async (tx) => {
        const shop = await tx.shop.create({
          data: { code: sample.code, name: sample.name, defaultLanguage: sample.defaultLanguage },
        });

        const branchIds = new Map<string, string>();
        for (const { prefix, ...branch } of sample.branches) {
          const created = await tx.branch.create({ data: { ...branch, shopId: shop.id } });
          branchIds.set(branch.name, created.id);
          // Receipt numbers such as MB/001, with no suffix and no yearly restart.
          await tx.numberSeries.create({
            data: {
              shopId: shop.id,
              branchId: created.id,
              prefix,
              separator: '/',
              length: 3,
              startNumber: 1,
              nextNumber: 1,
              suffix: '',
              suffixValue: '',
              yearlyRestart: false,
              year: new Date().getFullYear(),
              prefixKey: prefix,
              suffixKey: '',
            },
          });
        }

        const roleIds = await insertStarterRoles(tx, shop.id);
        await insertStarterForms(tx, shop.id);

        await insertStarterStages(tx, shop.id, roleIds);

        for (const user of sample.users) {
          const password = newPassword();
          await tx.user.create({
            data: {
              shopId: shop.id,
              username: user.username,
              displayName: user.displayName,
              passwordHash: await hash(password),
              // Sample users skip the forced change so demos start quickly.
              mustChangePassword: false,
              allBranches: user.branches === 'all',
              roles: { create: [{ roleId: roleIds.get(user.role)! }] },
              branches: {
                create:
                  user.branches === 'all'
                    ? []
                    : user.branches.map((name) => ({ branchId: branchIds.get(name)! })),
              },
            },
          });
          lines.push(`  ${user.username.padEnd(11)} ${password.padEnd(14)} ${user.role}`);
        }

        if (sample === SHOPS[0]) {
          // Same format the API hands out: key_<16 hex>.<secret>; only a hash is stored.
          const publicId = `key_${randomBytes(8).toString('hex')}`;
          const secret = randomBytes(32).toString('base64url');
          await tx.apiClient.create({
            data: {
              shopId: shop.id,
              name: 'Sandbox app',
              kind: 'api_key',
              publicId,
              secretHash: keyedHash(encryptionKey(), 'api-key', secret),
              scopes: [
                'customers:write',
                'orders:write',
                'measurements:read',
                'workflow:write',
                'payments:read',
                'forms:read',
              ],
            },
          });
          lines.push(`  Sandbox API key (X-Api-Key header): ${publicId}.${secret}`);
        }
      });
      lines.push('');
    }

    const file = process.env.SAMPLE_CREDENTIALS_FILE ?? join(repoRoot, 'sample-credentials.txt');
    writeFileSync(file, lines.join('\n'), { mode: 0o600 });
    console.log(`Sample data created. Sign-in details are in ${file}`);
  } finally {
    await db.$disconnect();
  }
}

await main();
