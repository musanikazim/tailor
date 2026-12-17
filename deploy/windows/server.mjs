import { spawn, execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  mkdirSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { gateway } from './web.mjs';
const base = import.meta.dirname,
  store = resolve(base, '../Store'),
  data = join(store, 'pg'),
  files = join(store, 'files');
const pg = (name) => join(base, 'postgres', 'bin', name + '.exe');
const marker = join(store, 'stop'),
  ready = join(store, 'ready');
if (process.argv[2] === 'stop') {
  writeFileSync(marker, 'stop');
  for (let i = 0; i < 220 && existsSync(marker); i++) await wait(250);
  process.exit(0);
}
rmSync(marker, { force: true });
rmSync(ready, { force: true });
const keyfile = join(store, 'keys.json');
const secret = () => randomBytes(32).toString('base64url');
if (!existsSync(keyfile)) {
  if (existsSync(data)) throw Error('Missing keys. Recover the installation backup.');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(
    keyfile,
    JSON.stringify({
      admin: secret(),
      app: secret(),
      owner: secret(),
      platform: secret(),
      queue: secret(),
      encryption: randomBytes(32).toString('base64'),
      cookies: secret() + ',' + secret(),
      jwks: Buffer.from(
        JSON.stringify({
          keys: [
            { ...privateKey.export({ format: 'jwk' }), kid: secret(), use: 'sig', alg: 'RS256' },
          ],
        }),
      ).toString('base64'),
    }),
    { flag: 'wx', mode: 0o600 },
  );
}
const k = JSON.parse(readFileSync(keyfile));
const env = { ...process.env, NODE_ENV: 'production', INTERNAL_BIND: '127.0.0.1' };
const dbEnv = {
  ...env,
  PGUSER: 'postgres',
  PGHOST: '127.0.0.1',
  PGPORT: '17432',
  PGPASSWORD: k.admin,
  PGDATABASE: 'postgres',
};
const run = (file, args, env = dbEnv) =>
  execFileSync(file, args, {
    cwd: store,
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
    windowsHide: true,
  });
const database = (name) =>
  'postgresql://tailor_' + name + ':' + k[name] + '@127.0.0.1:17432/tailor';
const dbRoot = join(base, 'api/node_modules/@tailor/database');
const psql = (sql) => run(pg('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
const adminEnv = {
  ...env,
  MIGRATION_DATABASE_URL: database('owner'),
  FIRST_FILE: join(store, 'first.txt'),
};
let stopping = false,
  web,
  pgStarted = false,
  backup;
const children = new Set();
function start(exe, args, env, cwd = base) {
  const p = spawn(exe, args, {
    cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  children.add(p);
  p.on('error', (err) => {
    console.error(err.message);
    void end(1);
  });
  p.on('exit', () => {
    children.delete(p);
    if (!stopping) void end(1);
  });
}
async function end(code) {
  if (stopping) return;
  stopping = true;
  rmSync(ready, { force: true });
  web?.close();
  if (backup) await backup.catch(() => {});
  for (const p of children) p.kill();
  if (pgStarted)
    try {
      run(pg('pg_ctl'), ['-D', data, 'stop', '-m', 'fast', '-w']);
    } catch {
      code = 1;
    }
  rmSync(marker, { force: true });
  process.exit(code);
}
process.on('SIGINT', () => end(0));
process.on('SIGTERM', () => end(0));
process.on('uncaughtException', (err) => {
  console.error(err.message);
  void end(1);
});
setInterval(() => {
  if (existsSync(marker)) void end(0);
}, 300);
const backups = join(store, 'Backups');
for (const folder of [files, backups, join(store, 'queue')]) mkdirSync(folder, { recursive: true });
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
function task(exe, args, env) {
  return new Promise((ok, fail) => {
    const p = spawn(exe, args, {
      cwd: store,
      env,
      windowsHide: true,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    p.on('error', fail);
    p.on('exit', (code) => (code === 0 ? ok() : fail(Error('Backup command failed ' + code))));
  });
}
async function snapshot() {
  const name = stamp(),
    tmp = join(backups, 'pending.tmp');
  await task(pg('pg_dump'), ['-Fc', '-f', tmp, 'tailor'], dbEnv);
  await task(pg('pg_restore'), ['--list', '--file=NUL', tmp], dbEnv);
  await task(
    'robocopy.exe',
    [
      files,
      join(backups, 'objects'),
      '/E',
      '/R:1',
      '/W:1',
      '/NFL',
      '/NDL',
      '/NJH',
      '/NJS',
      '/XF',
      '*.tmp',
    ],
    env,
  ).catch((e) => {
    if (!/^Backup command failed [1-7]$/.test(e.message)) throw e;
  });
  const { copyFileSync } = await import('node:fs');
  copyFileSync(keyfile, join(backups, 'keys.json'));
  renameSync(tmp, join(backups, name + '.dump'));
  const saved = new Set();
  for (const f of readdirSync(backups)
    .filter((f) => /^\d{4}-.+\.dump$/.test(f))
    .sort()
    .reverse()) {
    const day = f.slice(0, 10);
    if (
      day < new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10) ||
      (saved.has(day) && f < new Date(Date.now() - 5400000).toISOString().replace(/[:.]/g, '-'))
    )
      rmSync(join(backups, f));
    saved.add(day);
  }
  writeFileSync(join(backups, 'last-success'), name);
}
function restore() {
  const request = join(store, 'restore.txt');
  if (!existsSync(request)) return;
  const name = readFileSync(request, 'utf8').trim();
  if (!/^\d{4}-[0-9T-]+Z\.dump$/.test(name)) throw Error('Invalid recovery point');
  if (readFileSync(join(backups, 'keys.json'), 'utf8') !== readFileSync(keyfile, 'utf8'))
    throw Error('Recovery keys do not match');
  const id = Date.now(),
    tmp = 'recover_' + id;
  psql('CREATE DATABASE ' + tmp + ' OWNER tailor_owner');
  run(pg('pg_restore'), ['--exit-on-error', '-d', tmp, join(backups, name)]);
  psql(
    'REVOKE ALL ON DATABASE ' +
      tmp +
      ' FROM PUBLIC; GRANT CONNECT,TEMPORARY ON DATABASE ' +
      tmp +
      ' TO tailor_app,tailor_platform',
  );
  cpSync(join(backups, 'objects'), files, { recursive: true, force: true });
  psql(
    'BEGIN; ALTER DATABASE tailor RENAME TO previous_' +
      id +
      '; ALTER DATABASE ' +
      tmp +
      ' RENAME TO tailor; COMMIT',
  );
  renameSync(request, join(store, 'restored-' + id + '.txt'));
  renameSync(join(store, 'queue'), join(store, 'old-queue-' + id));
  mkdirSync(join(store, 'queue'));
}
async function boot() {
  if (!existsSync(join(data, 'PG_VERSION'))) {
    const pass = join(store, 'initial-password');
    writeFileSync(pass, k.admin);
    try {
      run(pg('initdb'), [
        '-D',
        data,
        '-U',
        'postgres',
        '-A',
        'scram-sha-256',
        '--locale=C',
        '-E',
        'UTF8',
        '--pwfile=' + pass,
      ]);
    } finally {
      rmSync(pass, { force: true });
    }
  }
  run(pg('pg_ctl'), [
    '-D',
    data,
    '-l',
    join(store, 'postgres.log'),
    '-o',
    '-p 17432 -h 127.0.0.1',
    'start',
    '-w',
  ]);
  pgStarted = true;
  const initialized = join(store, 'roles-created');
  if (!existsSync(initialized)) {
    run(pg('psql'), ['-X', '-f', join(base, 'init-roles.sql')], {
      ...dbEnv,
      DB_OWNER_PASSWORD: k.owner,
      DB_PLATFORM_PASSWORD: k.platform,
      DB_APP_PASSWORD: k.app,
    });
    writeFileSync(initialized, '1');
  }
  restore();
  if (existsSync(join(store, 'installed'))) await snapshot();
  run(process.execPath, [join(dbRoot, 'dist/deploy.js')], adminEnv);
  run(process.execPath, [join(base, 'api/first.mjs')], adminEnv);
  writeFileSync(join(store, 'installed'), '1');
  const queue = join(store, 'queue');
  writeFileSync(
    join(queue, 'local.conf'),
    'bind 127.0.0.1\nport 17479\nprotected-mode yes\nrequirepass ' +
      k.queue +
      '\nappendonly yes\nsave ""\n',
  );
  start(join(base, 'redis/redis-server.exe'), ['local.conf'], env, queue);
  const url = readFileSync(join(base, '../address.txt'), 'utf8').trim();
  const common = {
    ...env,
    PRIVATE_FILE_ROOT: files,
    STORAGE_URL: 'http://127.0.0.1',
    STORAGE_ACCESS_KEY: 'local',
    STORAGE_SECRET_KEY: 'local',
    STORAGE_BUCKET: 'private',
    DATABASE_URL: database('app'),
    ENCRYPTION_KEY: k.encryption,
    REDIS_URL: 'redis://:' + k.queue + '@127.0.0.1:17479',
    PUBLIC_URL: url,
  };
  const edge = ['ProgramFiles(x86)', 'ProgramFiles']
    .map((v) => join(process.env[v] || base, 'Microsoft/Edge/Application/msedge.exe'))
    .find(existsSync);
  if (!edge) throw Error('Microsoft Edge must be installed for printing');
  start(process.execPath, ['worker/dist/main.js'], {
    ...common,
    WORKER_HEALTH_PORT: '17482',
    CHROMIUM_PATH: edge,
  });
  start(process.execPath, ['api/dist/main.js'], {
    ...common,
    API_PORT: '17481',
    PLATFORM_DATABASE_URL: database('platform'),
    OIDC_COOKIE_KEYS: k.cookies,
    OIDC_JWKS: k.jwks,
  });
  for (const port of [17481, 17482]) {
    for (let n = 0; ; n++) {
      try {
        if (
          (
            await fetch('http://127.0.0.1:' + port + '/health/ready', {
              signal: AbortSignal.timeout(1500),
            })
          ).ok
        )
          break;
      } catch {
        // The child is still starting.
      }
      if (n > 100) throw Error('Startup timed out at ' + port);
      await wait(500);
    }
  }
  web = await gateway(url, join(base, 'web'), store);
  writeFileSync(ready, stamp());
  const save = () => {
    if (!backup && !stopping)
      backup = snapshot()
        .catch((err) => console.error(err.message))
        .finally(() => {
          backup = undefined;
        });
  };
  save();
  setInterval(() => {
    const req = join(store, 'backup-now');
    if (!backup && !stopping && existsSync(req))
      backup = snapshot()
        .then(() => rmSync(req, { force: true }))
        .catch((err) => console.error(err.message))
        .finally(() => {
          backup = undefined;
        });
  }, 3000);
  setInterval(save, 300000);
}
boot().catch((err) => {
  console.error(err.message);
  void end(1);
});
