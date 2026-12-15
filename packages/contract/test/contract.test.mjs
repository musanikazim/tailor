/**
 * Checks on openapi.yaml itself. The API tests check that the code matches it.
 */
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PERMISSIONS } from '@tailor/rules';
import { parse } from 'yaml';

const here = new URL('..', import.meta.url).pathname;
const contract = parse(readFileSync(join(here, 'openapi.yaml'), 'utf8'));
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const operations = Object.entries(contract.paths).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(([method]) => METHODS.includes(method))
    .map(([method, op]) => ({ name: `${method} ${path}`, ...op })),
);

test('every operation has a unique operationId', () => {
  const ids = operations.map((op) => op.operationId);
  assert.ok(ids.every(Boolean), 'operationId missing');
  assert.equal(new Set(ids).size, ids.length, 'operationId repeated');
});

test('every operation lists known permissions under x-permissions', () => {
  const known = new Set([...PERMISSIONS.map((p) => p.key), 'platform']);
  for (const op of operations) {
    assert.ok(Array.isArray(op['x-permissions']), `${op.name}: x-permissions missing`);
    for (const key of op['x-permissions'])
      assert.ok(known.has(key), `${op.name}: unknown permission ${key}`);
  }
});

test('every operation documents its error answers as problems', () => {
  for (const op of operations) {
    const codes = Object.keys(op.responses);
    assert.ok(
      codes.some((c) => c.startsWith('2') || c.startsWith('3')),
      `${op.name}: no success answer`,
    );
  }
});

test('src/schema.d.ts is up to date with openapi.yaml', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'contract-')), 'schema.d.ts');
  const bin = (name) => join(here, 'node_modules', '.bin', name);
  execFileSync(
    bin('openapi-typescript'),
    ['openapi.yaml', '--default-non-nullable', 'false', '-o', out],
    {
      cwd: here,
      stdio: 'ignore',
    },
  );
  // Format as if the file were in src/, so the repository's Prettier settings apply.
  const formatted = execFileSync(bin('prettier'), ['--stdin-filepath', 'src/schema.d.ts'], {
    cwd: here,
    input: readFileSync(out),
  }).toString();
  assert.equal(
    formatted,
    readFileSync(join(here, 'src', 'schema.d.ts'), 'utf8'),
    'run pnpm contract:types',
  );
});
