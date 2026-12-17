import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Private, server-generated object names. The web root never includes this directory. */
export class DiskStorage {
  constructor(private readonly root: string) {}

  private file(key: string) {
    if (
      !key.startsWith('shops/') ||
      key
        .split('/')
        .some(
          (part) =>
            !/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(part) ||
            /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part),
        )
    )
      throw new Error('Invalid storage key');
    return join(this.root, key);
  }

  async put(key: string, body: Buffer) {
    const target = this.file(key);
    await mkdir(dirname(target), { recursive: true });
    const temp = target + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, body, { flag: 'wx', mode: 0o600, flush: true });
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  }

  async exists(key: string) {
    try {
      await access(this.file(key));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  read(key: string) {
    return readFile(this.file(key));
  }
  get(key: string) {
    return createReadStream(this.file(key));
  }
}
