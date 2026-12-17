/** One-time local console operation for a new installation without demo data. */
import { randomBytes } from 'node:crypto';
import { hash } from 'argon2';
import { createPrismaClient } from './index.js';

const url = process.env.MIGRATION_DATABASE_URL;
if (!url || !process.stdout.isTTY)
  throw new Error('Run bootstrap from an interactive Docker Compose terminal.');
const db = createPrismaClient(url, 1);
try {
  if ((await db.platformAdmin.count()) || (await db.shop.count()))
    throw new Error('This installation has already been provisioned.');
  const password = randomBytes(24).toString('base64url');
  await db.platformAdmin.create({
    data: {
      username: 'platform',
      displayName: 'Platform Admin',
      passwordHash: await hash(password),
      mustChangePassword: true,
    },
  });
  console.log(
    'Leave the shop code empty. Username platform. Change the temporary password on first sign-in.',
  );
  console.log(password);
} finally {
  await db.$disconnect();
}
