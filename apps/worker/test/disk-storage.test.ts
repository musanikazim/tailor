import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DiskStorage } from '@tailor/database';
const root = mkdtempSync(join(tmpdir(), 'fintizan-test-'));
const store = new DiskStorage(root);
afterAll(() => rmSync(root, { recursive: true, force: true }));
describe('Private Windows file storage', () => {
  it('reads a receipt after a restart and separates shops', async () => {
    const key = 'shops/abc-123/receipts/456/r1/customer-en-123.pdf';
    const bytes = Buffer.from('test');
    await store.put(key, bytes);
    const next = new DiskStorage(root);
    expect(await next.exists(key)).toBe(true);
    expect(await next.exists(key.replace('abc-123', 'xyz'))).toBe(false);
    expect(await next.read(key)).toEqual(bytes);
    const chunks = [];
    for await (const chunk of next.get(key)) chunks.push(chunk);
    expect(Buffer.concat(chunks)).toEqual(bytes);
  });
  it('rejects paths outside the private object layout', async () => {
    for (const key of [
      '../settings',
      'shops/../keys.json',
      'shops/x\\file',
      'shops/x:other',
      'shops/NUL.png',
      'shops//bad',
      'C:/file',
    ])
      await expect(store.put(key, Buffer.alloc(1))).rejects.toThrow('Invalid storage key');
  });
});
