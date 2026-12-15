/**
 * Test helpers. Tests run the real application (same contract checks, guards
 * and database roles as production) against the development database.
 * Start it first with `docker compose up -d postgres redis storage` and run
 * `pnpm db:migrate`. Each test file creates its own shops with random codes,
 * so tests never depend on sample data or on each other.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { generate } from 'otplib';
import { hashPassword } from '../src/auth/passwords.js';
import { loadEnvFiles, readConfig } from '../src/config.js';
import { DatabaseService } from '../src/database/database.service.js';
import { createApp } from '../src/main.js';

export const PUBLIC_URL = 'http://localhost:8080';
const REDIRECT_URI = `${PUBLIC_URL}/auth/callback`;

export interface TestContext {
  app: INestApplication;
  http: ReturnType<typeof request>;
  db: DatabaseService;
}

export async function startApp(): Promise<TestContext> {
  loadEnvFiles();
  process.env.PUBLIC_URL = PUBLIC_URL;
  // Tests sign in many times from one address.
  process.env.SIGN_IN_RATE_LIMIT = '10000';
  const config = readConfig();
  // Every answer is checked against openapi.yaml during tests.
  const app = await createApp(config, { checkResponses: true, quiet: true });
  return { app, http: request(app.getHttpServer()), db: app.get(DatabaseService) };
}

export const uniqueCode = (prefix: string) =>
  `${prefix}${randomBytes(3).toString('hex')}`.toUpperCase();

/** Keeps cookies between requests, like a browser. */
class CookieJar {
  private readonly cookies = new Map<string, string>();
  keep(res: request.Response) {
    const header = res.headers['set-cookie'] as unknown as string[] | undefined;
    for (const cookie of header ?? []) {
      const [pair] = cookie.split(';');
      const [name, ...value] = pair!.split('=');
      this.cookies.set(name!, value.join('='));
    }
  }
  get header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  get(name: string) {
    return this.cookies.get(name);
  }
}

export interface Session {
  token: string;
  jar: CookieJar;
}

/** Starts a sign-in the way the web app does and returns the interaction ID. */
export async function beginSignIn(ctx: TestContext) {
  const jar = new CookieJar();
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const res = await ctx.http.get('/oidc/auth').query({
    client_id: 'web',
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'openid',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'login',
    state: 'test',
  });
  jar.keep(res);
  const uid = new URL(res.headers.location as string, PUBLIC_URL).searchParams.get('interaction')!;
  return { uid, jar, verifier };
}

/** Follows the redirect after the last sign-in step and swaps the code for tokens. */
export async function finishSignIn(
  ctx: TestContext,
  redirectTo: string,
  jar: CookieJar,
  verifier: string,
): Promise<Session> {
  let location: string = redirectTo;
  while (!location.startsWith(REDIRECT_URI)) {
    const url = new URL(location, PUBLIC_URL);
    const res = await ctx.http.get(url.pathname + url.search).set('Cookie', jar.header);
    jar.keep(res);
    location = res.headers.location as string;
  }
  const code = new URL(location).searchParams.get('code')!;
  const token = await ctx.http.post('/oidc/token').type('form').send({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    client_id: 'web',
    code_verifier: verifier,
  });
  jar.keep(token);
  if (token.status !== 200) throw new Error(`Token exchange failed: ${JSON.stringify(token.body)}`);
  return { token: token.body.access_token as string, jar };
}

export interface Credentials {
  shopCode?: string;
  username: string;
  password: string;
  /** Used when the account must choose a new password. */
  newPassword?: string;
  /** Authenticator secret, when two-step sign-in is on. */
  totpSecret?: string;
}

/** Full sign-in, including a forced password change and a two-step code if asked. */
export async function signIn(
  ctx: TestContext,
  creds: Credentials,
): Promise<Session & { password: string }> {
  const { uid, jar, verifier } = await beginSignIn(ctx);
  let res = await ctx.http.post(`/api/v1/auth/interactions/${uid}/sign-in`).send({
    ...(creds.shopCode ? { shopCode: creds.shopCode } : {}),
    username: creds.username,
    password: creds.password,
  });
  if (res.status !== 200)
    throw new Error(`Sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  let password = creds.password;

  if (res.body.next === 'change_password') {
    password = creds.newPassword ?? `new-${randomBytes(6).toString('hex')}`;
    res = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/password`)
      .send({ newPassword: password });
    if (res.status !== 200) throw new Error(`Password change failed: ${JSON.stringify(res.body)}`);
  }
  if (res.body.next === 'two_step' || res.body.next === 'two_step_setup') {
    const secret = res.body.twoStepSetup?.secret ?? creds.totpSecret;
    res = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/two-step`)
      .send({ code: await generate({ secret }) });
  }
  if (res.body.next !== 'done')
    throw new Error(`Unexpected sign-in step: ${JSON.stringify(res.body)}`);
  return { ...(await finishSignIn(ctx, res.body.redirectTo, jar, verifier)), password };
}

/** A Platform Admin created straight in the database, as the deploy script would. */
export async function createPlatformAdmin(ctx: TestContext): Promise<Credentials> {
  const username = `platform-${randomBytes(4).toString('hex')}`;
  const password = randomBytes(12).toString('base64url');
  await ctx.db.platform.platformAdmin.create({
    data: {
      username,
      displayName: 'Test Platform Admin',
      passwordHash: await hashPassword(password),
      mustChangePassword: false,
    },
  });
  return { username, password };
}

export interface TestShop {
  id: string;
  code: string;
  superAdmin: Session & { username: string; password: string; userId: string };
}

/** Creates a shop through the Platform API and signs in its first Super Admin. */
export async function createShop(
  ctx: TestContext,
  platform: Session,
  prefix = 'T',
): Promise<TestShop> {
  const code = uniqueCode(prefix);
  const res = await ctx.http
    .post('/api/v1/platform/shops')
    .set('Authorization', `Bearer ${platform.token}`)
    .send({
      code,
      name: `Test shop ${code}`,
      superAdmin: { username: 'admin', displayName: 'Shop Admin' },
    });
  if (res.status !== 201) throw new Error(`Shop creation failed: ${JSON.stringify(res.body)}`);
  const session = await signIn(ctx, {
    shopCode: code,
    username: 'admin',
    password: res.body.superAdmin.temporaryPassword,
  });
  const me = await ctx.http.get('/api/v1/me').set('Authorization', `Bearer ${session.token}`);
  return {
    id: res.body.shop.id,
    code,
    superAdmin: { ...session, username: 'admin', userId: me.body.user.id },
  };
}

/** Shortcut for a signed-in request. */
export function as(ctx: TestContext, session: { token: string }) {
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${session.token}`);
  return {
    get: (url: string) => auth(ctx.http.get(url)),
    post: (url: string, body?: object, idempotencyKey?: string) => {
      const r = auth(ctx.http.post(url));
      if (idempotencyKey) r.set('Idempotency-Key', idempotencyKey);
      return body === undefined ? r : r.send(body);
    },
    patch: (url: string, body: object) => auth(ctx.http.patch(url)).send(body),
    put: (url: string, body: object) => auth(ctx.http.put(url)).send(body),
    delete: (url: string) => auth(ctx.http.delete(url)),
  };
}

export const newKey = () => `test-${randomBytes(8).toString('hex')}`;
