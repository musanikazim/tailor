/**
 * Sign-in (ACC-1 to ACC-4) and blocking a shop (ACC-12).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generate } from 'otplib';
import {
  as,
  beginSignIn,
  createPlatformAdmin,
  createShop,
  newKey,
  signIn,
  startApp,
  type Session,
  type TestContext,
  type TestShop,
} from './helpers.js';

let ctx: TestContext;
let platform: Session;
let shopA: TestShop;
let shopB: TestShop;

beforeAll(async () => {
  ctx = await startApp();
  platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shopA = await createShop(ctx, platform, 'SA');
  shopB = await createShop(ctx, platform, 'SB');
});
afterAll(() => ctx.app.close());

/** Creates a user in a shop and returns its temporary password. */
async function addUser(shop: TestShop, username: string, extra: object = {}) {
  const res = await as(ctx, shop.superAdmin).post(
    '/api/v1/users',
    { username, displayName: `User ${username}`, ...extra },
    newKey(),
  );
  expect(res.status).toBe(201);
  return { id: res.body.user.id as string, password: res.body.temporaryPassword as string };
}

async function attempt(shopCode: string, username: string, password: string) {
  const { uid } = await beginSignIn(ctx);
  return ctx.http
    .post(`/api/v1/auth/interactions/${uid}/sign-in`)
    .send({ shopCode, username, password });
}

describe('ACC-1 shop code, username and password', () => {
  it('lets two shops use the same username independently', async () => {
    const a = await addUser(shopA, 'samename');
    const b = await addUser(shopB, 'samename');
    const sessionA = await signIn(ctx, {
      shopCode: shopA.code,
      username: 'samename',
      password: a.password,
    });
    const sessionB = await signIn(ctx, {
      shopCode: shopB.code,
      username: 'samename',
      password: b.password,
    });
    const meA = await as(ctx, sessionA).get('/api/v1/me');
    const meB = await as(ctx, sessionB).get('/api/v1/me');
    expect(meA.body.shop.code).toBe(shopA.code);
    expect(meB.body.shop.code).toBe(shopB.code);
    expect(meA.body.user.id).not.toBe(meB.body.user.id);
  });

  it('refuses the password of the same username in another shop', async () => {
    const res = await attempt(shopB.code, 'admin', shopA.superAdmin.password);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SIGN_IN_FAILED');
  });

  it('gives the same answer for an unknown shop, user or password', async () => {
    const unknownShop = await attempt('NOSUCHSHOP', 'admin', 'whatever-password');
    const unknownUser = await attempt(shopA.code, 'nobody', 'whatever-password');
    for (const res of [unknownShop, unknownUser]) {
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('SIGN_IN_FAILED');
    }
  });
});

describe('ACC-2 lockout', () => {
  it('locks after five failures, even for the right password, until a Super Admin unlocks', async () => {
    const user = await addUser(shopA, 'locky');
    for (let i = 0; i < 5; i++) {
      const res = await attempt(shopA.code, 'locky', 'wrong-password');
      expect(res.status).toBe(401);
    }
    const locked = await attempt(shopA.code, 'locky', user.password);
    expect(locked.status).toBe(423);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');

    const unlock = await as(ctx, shopA.superAdmin).post(`/api/v1/users/${user.id}/unlock`, {});
    expect(unlock.status).toBe(200);
    expect(unlock.body.lockedUntil).toBeNull();
    await signIn(ctx, { shopCode: shopA.code, username: 'locky', password: user.password });
  });
});

describe('ACC-3 forced password change', () => {
  it('asks for a new password on first sign-in and refuses a weak one', async () => {
    const user = await addUser(shopA, 'newbie');
    const { uid } = await beginSignIn(ctx);
    const step = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/sign-in`)
      .send({ shopCode: shopA.code, username: 'newbie', password: user.password });
    expect(step.body.next).toBe('change_password');

    const weak = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/password`)
      .send({ newPassword: 'newbie' });
    expect(weak.status).toBe(400);
    const same = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/password`)
      .send({ newPassword: user.password });
    expect(same.status).toBe(400);

    const ok = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/password`)
      .send({ newPassword: 'a-much-better-one' });
    expect(ok.body.next).toBe('done');
    // The old password no longer works.
    expect((await attempt(shopA.code, 'newbie', user.password)).status).toBe(401);
  });

  it('a password reset by the Super Admin forces a change and ends existing sessions', async () => {
    const user = await addUser(shopA, 'resetme');
    const session = await signIn(ctx, {
      shopCode: shopA.code,
      username: 'resetme',
      password: user.password,
    });
    expect((await as(ctx, session).get('/api/v1/me')).status).toBe(200);

    const reset = await as(ctx, shopA.superAdmin).post(
      `/api/v1/users/${user.id}/password-reset`,
      {},
    );
    expect(reset.status).toBe(200);
    expect((await as(ctx, session).get('/api/v1/me')).status).toBe(401);

    const step = await attempt(shopA.code, 'resetme', reset.body.temporaryPassword);
    expect(step.body.next).toBe('change_password');
  });
});

describe('ACC-4 two-step sign-in', () => {
  it('is off by default and, once required, makes users set it up and use it', async () => {
    const settings = await as(ctx, shopB.superAdmin).get('/api/v1/settings/shop');
    expect(settings.body.twoStepRequired).toBe(false);

    const user = await addUser(shopB, 'twostep');
    const first = await signIn(ctx, {
      shopCode: shopB.code,
      username: 'twostep',
      password: user.password,
    });

    const on = await as(ctx, shopB.superAdmin).patch('/api/v1/settings/shop', {
      version: settings.body.version,
      twoStepRequired: true,
    });
    expect(on.status).toBe(200);

    // First sign-in after the switch: the user is shown a secret to set up.
    const { uid } = await beginSignIn(ctx);
    const step = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/sign-in`)
      .send({ shopCode: shopB.code, username: 'twostep', password: first.password });
    expect(step.body.next).toBe('two_step_setup');
    const secret = step.body.twoStepSetup.secret as string;

    const wrong = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/two-step`)
      .send({ code: '000000' });
    expect(wrong.status).toBe(401);
    const right = await ctx.http
      .post(`/api/v1/auth/interactions/${uid}/two-step`)
      .send({ code: await generate({ secret }) });
    expect(right.body.next).toBe('done');

    // Next time a code is asked for, not a new secret.
    const { uid: uid2 } = await beginSignIn(ctx);
    const again = await ctx.http
      .post(`/api/v1/auth/interactions/${uid2}/sign-in`)
      .send({ shopCode: shopB.code, username: 'twostep', password: first.password });
    expect(again.body.next).toBe('two_step');
    expect(again.body.twoStepSetup).toBeUndefined();

    // Leave the shop as it was for other tests.
    await as(ctx, shopB.superAdmin).patch('/api/v1/settings/shop', {
      version: on.body.version,
      twoStepRequired: false,
    });
  });
});

describe('ACC-12 blocking a shop', () => {
  it('stops sign-in and existing sessions, and activating lets them back', async () => {
    const shop = await createShop(ctx, platform, 'BL');
    const blocked = await as(ctx, platform).post(`/api/v1/platform/shops/${shop.id}/block`, {
      reason: 'Unpaid invoice',
    });
    expect(blocked.status).toBe(200);
    expect(blocked.body.status).toBe('blocked');

    const existing = await as(ctx, shop.superAdmin).get('/api/v1/me');
    expect(existing.status).toBe(403);
    expect(existing.body.code).toBe('SHOP_BLOCKED');
    const res = await attempt(shop.code, 'admin', shop.superAdmin.password);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SHOP_BLOCKED');

    await as(ctx, platform).post(`/api/v1/platform/shops/${shop.id}/activate`, { reason: 'Paid' });
    await signIn(ctx, {
      shopCode: shop.code,
      username: 'admin',
      password: shop.superAdmin.password,
    });
  });

  it('keeps shop users out of the Platform API and the Platform Admin out of shop data', async () => {
    expect((await as(ctx, shopA.superAdmin).get('/api/v1/platform/shops')).status).toBe(403);
    expect((await as(ctx, platform).get('/api/v1/users')).status).toBe(403);
  });
});
