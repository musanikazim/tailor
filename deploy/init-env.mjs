#!/usr/bin/env node
/**
 * Creates the local .env file with fresh random secrets.
 *
 * Run once after cloning: `pnpm setup:env` (or `node deploy/init-env.mjs`).
 * It never overwrites an existing .env. Per-installation changes belong in
 * .env.custom, which overrides .env and is never touched by updates.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shop = process.argv.includes('--shop');
const target = join(root, shop ? '.env.shop' : '.env');

if (existsSync(target)) {
  console.log(target, 'already exists. Nothing was changed.');
  process.exit(0);
}

/** URL-safe random text, used for passwords and keys. */
const secret = (bytes = 24) => randomBytes(bytes).toString('base64url');

// Signing key for sign-in tokens. Every API copy must share it.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const signingKey = {
  ...privateKey.export({ format: 'jwk' }),
  use: 'sig',
  alg: 'RS256',
  kid: secret(8),
};

const values = {
  POSTGRES_PASSWORD: secret(),
  DB_OWNER_PASSWORD: secret(),
  DB_APP_PASSWORD: secret(),
  DB_PLATFORM_PASSWORD: secret(),
  STORAGE_ACCESS_KEY: secret(12),
  STORAGE_SECRET_KEY: secret(),
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  OIDC_COOKIE_KEYS: `${secret()},${secret()}`,
  // Base64, so the JSON survives every .env parser unchanged.
  OIDC_JWKS: Buffer.from(JSON.stringify({ keys: [signingKey] })).toString('base64'),
};

// Windows checkouts may have CRLF endings; keep .env plain LF so no value
// picks up a stray carriage return.
let text = readFileSync(join(root, '.env.example'), 'utf8').replace(/\r\n/g, '\n');
for (const [name, value] of Object.entries(values)) {
  // Fill the placeholder in the example file and every ${NAME} reference.
  text = text.replace(new RegExp(`^${name}=.*$`, 'm'), `${name}=${value}`);
  text = text.replaceAll(`\${${name}}`, value);
}

if (shop) {
  text = text
    .replace('NODE_ENV=development', 'NODE_ENV=production')
    .replace('PUBLIC_URL=http://localhost:8080', 'SHOP_PORT=8080\nSHOP_URL=http://localhost:8080');
}
writeFileSync(target, text, { mode: 0o600, flag: 'wx' });
console.log('Created', target, 'with new random secrets. Keep it private.');
