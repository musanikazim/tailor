import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';

/**
 * Encryption for secrets stored in the database (TSD "Data protection").
 *
 * AES-256-GCM with a random 12-byte nonce. Stored text is
 * `v1.<nonce>.<tag>.<ciphertext>`, all base64url. The "v1" prefix leaves room
 * to rotate ENCRYPTION_KEY later.
 */
@Injectable()
export class CryptoService {
  private readonly key: Buffer;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.key = config.encryptionKey;
  }

  encrypt(plainText: string): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    const data = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const parts = [nonce, cipher.getAuthTag(), data].map((b) => b.toString('base64url'));
    return `v1.${parts.join('.')}`;
  }

  decrypt(stored: string): string {
    const [version, nonce, tag, data] = stored.split('.');
    if (version !== 'v1' || !nonce || !tag || !data)
      throw new Error('Unknown encrypted value format');
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(nonce, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /**
   * Keyed hash for exact search and uniqueness of an encrypted value, such as
   * a CNIC. The same input always gives the same hash; it cannot be reversed.
   */
  hash(purpose: string, text: string): string {
    return createHmac('sha256', this.key).update(`${purpose}:${text}`).digest('base64url');
  }

  /** Signs short-lived links, such as file links. */
  sign(text: string): string {
    return createHmac('sha256', this.key).update(`link:${text}`).digest('base64url');
  }

  verifySignature(text: string, signature: string): boolean {
    const expected = Buffer.from(this.sign(text));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }
}
