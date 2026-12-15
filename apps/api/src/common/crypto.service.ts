import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { decryptSecret, encryptSecret, keyedHash } from '@tailor/database';
import { APP_CONFIG, type AppConfig } from '../config.js';

/**
 * Encryption for secrets stored in the database (TSD "Data protection").
 *
 * AES-256-GCM (encryptSecret in @tailor/database, shared with the worker),
 * a keyed hash for searching encrypted values, and link signatures.
 */
@Injectable()
export class CryptoService {
  private readonly key: Buffer;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.key = config.encryptionKey;
  }

  encrypt(plainText: string): string {
    return encryptSecret(this.key, plainText);
  }

  decrypt(stored: string): string {
    return decryptSecret(this.key, stored);
  }

  /**
   * Keyed hash for exact search and uniqueness of an encrypted value, such as
   * a CNIC. The same input always gives the same hash; it cannot be reversed.
   */
  hash(purpose: string, text: string): string {
    return keyedHash(this.key, purpose, text);
  }

  /** Compares two hashes without leaking where they differ. */
  sameHash(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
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
