import { randomUUID } from 'node:crypto';
import { uuidv7 } from './ids.ts';
import type { Change, Row, Server } from './server.ts';

/** What can go wrong with one request on a bad connection. */
export type Fault = 'none' | 'request_lost' | 'response_lost';

/**
 * A shop device. Changes go into an outbox first (IndexedDB in the real
 * app), and leave it only when the server has confirmed them. A change
 * whose answer was lost stays in the outbox and is sent again with the same
 * key, which the server recognises.
 */
export class Device {
  readonly outbox: Change[] = [];
  readonly local = new Map<string, Row | { id: string; name: string; seq: null }>();
  private cursor = 0;
  private readonly server: Server;

  constructor(server: Server) {
    this.server = server;
  }

  /** Works offline: nothing is sent yet. */
  create(name: string): string {
    const id = uuidv7();
    this.outbox.push({ key: randomUUID(), id, data: { name } });
    this.local.set(id, { id, name, seq: null });
    return id;
  }

  /** Sends the outbox in order. `network` decides what happens to each request. */
  push(network: () => Fault): void {
    while (this.outbox.length > 0) {
      const change = this.outbox[0]!;
      const fault = network();
      if (fault === 'request_lost') return; // never reached the server; try later
      this.server.apply(change);
      if (fault === 'response_lost') return; // saved, but the device does not know yet
      this.outbox.shift();
    }
  }

  /** Brings in everything other devices saved. */
  pull(options?: { safe?: boolean }): void {
    const page = this.server.pull(this.cursor, options);
    for (const row of page.rows) this.local.set(row.id, row);
    this.cursor = page.cursor;
  }
}
