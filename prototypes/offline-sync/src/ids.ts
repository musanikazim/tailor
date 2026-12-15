import { randomBytes } from 'node:crypto';

/**
 * UUID version 7 (RFC 9562): 48-bit millisecond time, then random bits.
 * Devices create IDs while offline, so a record keeps the same ID before and
 * after it reaches the server, and IDs sort roughly by creation time.
 */
export function uuidv7(now = Date.now()): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(now, 0, 6);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC variant
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
