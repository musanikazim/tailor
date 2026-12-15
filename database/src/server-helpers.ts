/**
 * Small server-only helpers shared by the API and the worker. They live in
 * this package because both apps already depend on it and the shared rules
 * package must stay usable in the browser.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { BlockList, isIP } from 'node:net';

/**
 * AES-256-GCM with a random 12-byte nonce (TSD "Data protection"). Stored
 * text is `v1.<nonce>.<tag>.<ciphertext>`, all base64url. The "v1" prefix
 * leaves room to rotate ENCRYPTION_KEY later.
 */
export function encryptSecret(key: Buffer, plainText: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const data = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const parts = [nonce, cipher.getAuthTag(), data].map((b) => b.toString('base64url'));
  return `v1.${parts.join('.')}`;
}

export function decryptSecret(key: Buffer, stored: string): string {
  const [version, nonce, tag, data] = stored.split('.');
  if (version !== 'v1' || !nonce || !tag || !data)
    throw new Error('Unknown encrypted value format');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

/**
 * Keyed one-way hash (HMAC-SHA256, base64url) for values that are looked up
 * but never shown again, such as API keys and CNIC numbers. The purpose keeps
 * hashes of different kinds of value apart.
 */
export function keyedHash(key: Buffer, purpose: string, text: string): string {
  return createHmac('sha256', key).update(`${purpose}:${text}`).digest('base64url');
}

/** Addresses a webhook must never reach: private, loopback, link-local and similar. */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  BLOCKED.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED.addSubnet(network, prefix, 'ipv6');
}

/** True for an address on the public internet (webhook targets, TSD "Webhooks"). */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 0) return false;
  if (version === 6) {
    // An IPv4 address written as IPv6, such as ::ffff:10.0.0.1.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return !BLOCKED.check(mapped[1]!, 'ipv4');
    return !BLOCKED.check(address, 'ipv6');
  }
  return !BLOCKED.check(address, 'ipv4');
}
