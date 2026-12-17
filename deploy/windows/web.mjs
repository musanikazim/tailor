import http from 'node:http';
import https from 'node:https';
import { readFileSync, createReadStream, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
export async function gateway(origin, web, store) {
  const url = new URL(origin);
  const local = origin === 'http://localhost:17480';
  const tunnel = url.hostname.endsWith('.ts.net');
  if (!local && (url.protocol !== 'https:' || url.origin !== origin))
    throw Error('Invalid server URL');
  const serve = (req, res) => {
    const fail = (code) => {
      if (!res.headersSent) res.writeHead(code);
      res.end();
    };
    if (req.headers.host !== url.host || !/^\/(?!\/)/.test(req.url)) return fail(400);
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (/^\/(api|oidc)(\/|\?|$)/.test(req.url)) {
      const headers = { ...req.headers };
      for (const key of Object.keys(headers))
        if (/^(?:forwarded|x-forwarded-|connection|upgrade|proxy-)/i.test(key)) delete headers[key];
      headers['x-forwarded-proto'] = url.protocol.slice(0, -1);
      headers['x-forwarded-host'] = url.host;
      headers['x-forwarded-for'] = req.socket.remoteAddress;
      const upstream = http.request(
        { hostname: '127.0.0.1', port: 17481, path: req.url, method: req.method, headers },
        (r) => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        },
      );
      upstream.on('error', () => fail(502));
      req.pipe(upstream);
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) return fail(405);
    const path = req.url.split('?')[0];
    if (!/^\/[a-zA-Z0-9_./-]*$/.test(path) || path.includes('..')) return fail(404);
    const file = join(web, extname(path) ? path.slice(1) : 'index.html');
    const type = mime[extname(file)];
    if (!type || !existsSync(file)) return fail(404);
    res.setHeader('Content-Type', type);
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    );
    res.setHeader('Cache-Control', 'no-cache');
    createReadStream(file)
      .on('error', () => fail(404))
      .pipe(res);
  };
  const lan = !local && !tunnel;
  const server = lan
    ? https.createServer(
        {
          pfx: readFileSync(join(store, 'lan.pfx')),
          passphrase: readFileSync(join(store, 'lan.pass'), 'utf8'),
        },
        serve,
      )
    : http.createServer(serve);
  await new Promise((ok, fail) =>
    server
      .once('error', fail)
      .listen(lan ? Number(url.port || 443) : 17480, lan ? '0.0.0.0' : '127.0.0.1', ok),
  );
  return server;
}
