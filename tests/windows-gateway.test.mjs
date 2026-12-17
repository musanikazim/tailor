import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { gateway } from '../deploy/windows/web.mjs';

const local = 'http://localhost:17480';
const root = resolve('apps/web/dist');
function request(path, host = 'localhost:17480') {
  return new Promise((ok, fail) => {
    http
      .get(
        {
          host: '127.0.0.1',
          port: 17480,
          path,
          headers: { host, 'x-forwarded-for': '192.0.2.11', 'x-forwarded-proto': 'https' },
        },
        (r) => {
          let body = '';
          r.on('data', (b) => (body += b));
          r.on('end', () => ok({ code: r.statusCode, headers: r.headers, body }));
        },
      )
      .on('error', fail);
  });
}
test('Windows gateway serves the app, isolates files and preserves the configured origin', async (t) => {
  await assert.rejects(gateway('http://shop.example', root, '.'), /Invalid/);
  const api = http.createServer((req, res) => res.end(JSON.stringify(req.headers)));
  api.listen(17481, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => api.close());
  const server = await gateway(local, root, '.');
  t.after(() => server.close());
  assert.equal(server.address().address, '127.0.0.1');
  const page = await request('/orders/new');
  assert.equal(page.code, 200);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  for (const path of [
    '/../Store/keys.json',
    '/Store/keys.json',
    '/%2e%2e/index.html',
    '/..\\Store\\first.txt',
  ])
    assert.equal((await request(path)).code, 404);
  assert.equal((await request('/', 'other.example')).code, 400);
  for (const path of ['/oidc/auth', '/api/v1/me']) {
    const forwarded = JSON.parse((await request(path)).body);
    assert.equal(forwarded['x-forwarded-for'], '127.0.0.1');
    assert.equal(forwarded['x-forwarded-proto'], 'http');
    assert.equal(forwarded.host, 'localhost:17480');
  }
});
test('Tailscale accepts only the tailnet hostname and listens on loopback', async (t) => {
  const server = await gateway('https://shop.example.ts.net', root, '.');
  t.after(() => server.close());
  assert.equal(server.address().address, '127.0.0.1');
  assert.equal((await request('/')).code, 400);
  assert.equal((await request('/', 'shop.example.ts.net')).code, 200);
});
