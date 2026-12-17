// Called only by the service, before opening the web listener.
import { createPrismaClient } from '@tailor/database';
import { hash } from 'argon2';
import { randomBytes } from 'node:crypto';
import { writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
const db = createPrismaClient(process.env.MIGRATION_DATABASE_URL, 1);
const file = process.env.FIRST_FILE;
try {
  const user = await db.platformAdmin.findFirst();
  if (!user && !(await db.shop.count())) {
    if (!existsSync(file))
      writeFileSync(file, randomBytes(20).toString('base64url'), { flag: 'wx', mode: 0o600 });
    await db.platformAdmin.create({
      data: {
        username: 'platform',
        displayName: 'Platform Admin',
        passwordHash: await hash(readFileSync(file, 'utf8')),
        mustChangePassword: true,
      },
    });
  } else if (!user?.mustChangePassword) rmSync(file, { force: true });
} finally {
  await db.$disconnect();
}
