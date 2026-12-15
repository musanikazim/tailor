/**
 * Proves the prototype loses nothing and repeats nothing, with several
 * devices working offline on a connection that drops requests and answers.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Device } from '../src/device.ts';
import { Server } from '../src/server.ts';
import type { Fault } from '../src/device.ts';

/** Small seeded random generator, so a failing run can be repeated. */
function random(seed: number) {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}

function flakyNetwork(rand: () => number): () => Fault {
  return () => {
    const roll = rand();
    if (roll < 0.25) return 'request_lost';
    if (roll < 0.5) return 'response_lost';
    return 'none';
  };
}

describe('offline sync', () => {
  for (const seed of [1, 7, 42, 1234, 99_991]) {
    it(`no loss and no duplicates on a bad network (seed ${seed})`, () => {
      const rand = random(seed);
      const server = new Server();
      const devices = Array.from({ length: 4 }, () => new Device(server));
      const created = new Set<string>();

      // Each device takes 25 orders while offline.
      for (const [d, device] of devices.entries()) {
        for (let i = 0; i < 25; i++) created.add(device.create(`device ${d} order ${i}`));
      }

      // Devices come back online in random order and keep retrying.
      const network = flakyNetwork(rand);
      for (let round = 0; round < 500 && devices.some((d) => d.outbox.length > 0); round++) {
        devices[Math.floor(rand() * devices.length)]!.push(network);
      }
      for (const device of devices) assert.equal(device.outbox.length, 0, 'outbox emptied');

      // The server holds every record exactly once.
      const rows = server.all();
      assert.equal(rows.length, created.size);
      assert.deepEqual(new Set(rows.map((r) => r.id)), created);

      // Every device ends with the same full set.
      for (const device of devices) {
        device.pull();
        assert.deepEqual(new Set(device.local.keys()), created);
      }
    });
  }

  it('a resend with the same key changes nothing', () => {
    const server = new Server();
    const change = { key: 'k-1', id: 'r-1', data: { name: 'first' } };
    const first = server.apply(change);
    const again = server.apply({ ...change, data: { name: 'changed on resend' } });
    assert.deepEqual(again, first);
    assert.equal(server.all()[0]!.name, 'first');
  });
});

describe('sync cursor (review item I13)', () => {
  /** A slow write takes sequence 1, a fast one takes 2 and commits first. */
  function slowThenFast() {
    const server = new Server();
    const slow = server.beginSlowWrite({ key: 'k-slow', id: 'slow', data: { name: 'slow' } });
    server.apply({ key: 'k-fast', id: 'fast', data: { name: 'fast' } });
    return { server, slow };
  }

  it('a naive cursor skips a write that commits late', () => {
    const { server, slow } = slowThenFast();
    const device = new Device(server);
    device.pull({ safe: false }); // sees "fast", cursor moves to 2
    slow.commit(); // "slow" appears with sequence 1, behind the cursor
    device.pull({ safe: false });
    assert.equal(device.local.has('slow'), false, 'the naive version loses the row');
  });

  it('the watermark waits for the slow write, so nothing is skipped', () => {
    const { server, slow } = slowThenFast();
    const device = new Device(server);
    device.pull(); // "fast" is held back while sequence 1 is still open
    assert.equal(device.local.size, 0);
    slow.commit();
    device.pull();
    assert.deepEqual([...device.local.keys()].sort(), ['fast', 'slow']);
  });
});
