// Called only by the service, before opening the web listener.
import { createPrismaClient } from '@tailor/database';
import { hash } from 'argon2';
import { randomBytes } from 'node:crypto';
import { writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
const db = createPrismaClient(process.env.MIGRATION_DATABASE_URL, 1);
const file = process.env.FIRST_FILE;
const login = (password) =>
  [
    'Platform Admin',
    'Leave shop code empty. Change the password when you sign in.',
    'Username: platform',
    'Temporary password: ' + password,
  ].join('\r\n');
function firstPassword() {
  // Earlier installations stored only the password.
  const value = readFileSync(file, 'utf8').trim();
  const password = value.split(/\s+/).at(-1);
  if (!/^[a-zA-Z0-9_-]{27}$/.test(password)) throw Error('Invalid initial credentials file');
  if (value === password) writeFileSync(file, login(password));
  return password;
}
try {
  const user = await db.platformAdmin.findFirst();
  if (!user && !(await db.shop.count())) {
    if (!existsSync(file))
      writeFileSync(file, login(randomBytes(20).toString('base64url')), {
        flag: 'wx',
        mode: 0o600,
      });
    await db.platformAdmin.create({
      data: {
        username: 'platform',
        displayName: 'Platform Admin',
        passwordHash: await hash(firstPassword()),
        mustChangePassword: true,
      },
    });
  } else if (!user?.mustChangePassword) rmSync(file, { force: true });
  else if (existsSync(file)) firstPassword();
} finally {
  await db.$disconnect();
}
