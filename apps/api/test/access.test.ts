/**
 * Users, roles, permissions and branch limits (ACC-5 to ACC-11).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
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
let shop: TestShop;
let admin: ReturnType<typeof as>;
let roles: Map<string, string>;

beforeAll(async () => {
  ctx = await startApp();
  const platform = await signIn(ctx, await createPlatformAdmin(ctx));
  shop = await createShop(ctx, platform, 'AC');
  admin = as(ctx, shop.superAdmin);
  const list = await admin.get('/api/v1/roles');
  roles = new Map(list.body.items.map((r: { name: string; id: string }) => [r.name, r.id]));
});
afterAll(() => ctx.app.close());

async function addUser(username: string, extra: object = {}) {
  const res = await admin.post(
    '/api/v1/users',
    { username, displayName: `User ${username}`, ...extra },
    newKey(),
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const session = await signIn(ctx, {
    shopCode: shop.code,
    username,
    password: res.body.temporaryPassword,
  });
  return { user: res.body.user, session };
}

async function addBranch(name: string) {
  const res = await admin.post('/api/v1/branches', { name, address: `${name} road` }, newKey());
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe('ACC-5 custom role limited to one branch', () => {
  it('the user sees only the permitted branch and actions', async () => {
    const main = await addBranch('North');
    const other = await addBranch('South');

    const role = await admin.post(
      '/api/v1/roles',
      { name: 'Branch auditor', permissions: ['audit.view', 'customers.view'] },
      newKey(),
    );
    expect(role.status).toBe(201);
    expect(role.body.permissions).toEqual(['audit.view', 'customers.view']);

    const { session } = await addUser('clerk', { roleIds: [role.body.id], branchIds: [main] });
    const clerk = as(ctx, session);

    const me = await clerk.get('/api/v1/me');
    expect(me.body.permissions.sort()).toEqual(['audit.view', 'customers.view']);
    expect(me.body.branches.map((b: { id: string }) => b.id)).toEqual([main]);
    expect(me.body.allBranches).toBe(false);

    // Only the permitted branch is listed or readable.
    const branches = await clerk.get('/api/v1/branches');
    expect(branches.body.items.map((b: { id: string }) => b.id)).toEqual([main]);
    expect((await clerk.get(`/api/v1/branches/${other}`)).status).toBe(404);

    // The action the role gives works; actions it does not give are refused.
    expect((await clerk.get('/api/v1/audit')).status).toBe(200);
    expect((await clerk.get(`/api/v1/branches/${main}`)).status).toBe(200);
    const read = await clerk.get(`/api/v1/branches/${main}`);
    expect(
      (
        await clerk.patch(`/api/v1/branches/${main}`, {
          version: read.body.version,
          address: 'New road',
        })
      ).status,
    ).toBe(403);
    expect((await clerk.get('/api/v1/users')).status).toBe(403);
    const settings = await clerk.get('/api/v1/settings/shop');
    expect(
      (
        await clerk.patch('/api/v1/settings/shop', {
          version: settings.body.version,
          name: 'Hacked',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await clerk.post(
          '/api/v1/roles',
          { name: 'Escalate', permissions: ['users.manage'] },
          newKey(),
        )
      ).status,
    ).toBe(403);
  });

  it('a change to the role applies to the user straight away', async () => {
    const role = await admin.post(
      '/api/v1/roles',
      { name: 'Auditor', permissions: ['customers.view'] },
      newKey(),
    );
    const { session } = await addUser('auditor', { roleIds: [role.body.id], allBranches: true });
    expect((await as(ctx, session).get('/api/v1/audit')).status).toBe(403);

    const update = await admin.patch(`/api/v1/roles/${role.body.id}`, {
      version: role.body.version,
      permissions: ['customers.view', 'audit.view'],
    });
    expect(update.status).toBe(200);
    expect((await as(ctx, session).get('/api/v1/audit')).status).toBe(200);
  });
});

describe('branch managers', () => {
  it('manage only their own branches, plus any branch they create', async () => {
    const own = await addBranch('East');
    const other = await addBranch('West');
    const role = await admin.post(
      '/api/v1/roles',
      { name: 'Branch manager', permissions: ['branches.manage'] },
      newKey(),
    );
    const { session } = await addUser('branchboss', { roleIds: [role.body.id], branchIds: [own] });
    const manager = as(ctx, session);

    const listed = async () =>
      (await manager.get('/api/v1/branches')).body.items.map((b: { id: string }) => b.id);
    expect(await listed()).toEqual([own]);

    const read = await manager.get(`/api/v1/branches/${own}`);
    const edit = await manager.patch(`/api/v1/branches/${own}`, {
      version: read.body.version,
      address: 'East road 2',
    });
    expect(edit.status).toBe(200);
    expect((await manager.get(`/api/v1/branches/${other}`)).status).toBe(404);
    expect(
      (await manager.patch(`/api/v1/branches/${other}`, { version: 1, address: 'Nope road' }))
        .status,
    ).toBe(404);

    const created = await manager.post(
      '/api/v1/branches',
      { name: 'Branch boss new', address: 'New road' },
      newKey(),
    );
    expect(created.status).toBe(201);
    expect((await listed()).sort()).toEqual([own, created.body.id].sort());
  });
});

describe('ACC-6 direct permissions and ACC-7 roles combine', () => {
  it('effective permissions are the union of roles and direct grants', async () => {
    const { user, session } = await addUser('mixed', {
      roleIds: [roles.get('Delivery staff')],
      permissions: ['audit.view'],
    });
    const me = await as(ctx, session).get('/api/v1/me');
    expect(me.body.permissions).toContain('audit.view');
    expect(user.effectivePermissions).toEqual(me.body.permissions);
    // Delivery's own permissions are present too.
    expect(me.body.permissions.length).toBeGreaterThan(1);
  });

  it('unknown permission keys are refused by the contract', async () => {
    const res = await admin.post(
      '/api/v1/roles',
      { name: 'Bad', permissions: ['orders.discount'] },
      newKey(),
    );
    expect(res.status).toBe(400);
  });
});

describe('ACC-9 roles in use', () => {
  it('a role held by a user cannot be deleted; an unused one can', async () => {
    const used = await admin.post(
      '/api/v1/roles',
      { name: 'Used role', permissions: ['customers.view'] },
      newKey(),
    );
    await addUser('holder', { roleIds: [used.body.id], allBranches: true });
    const refused = await admin.delete(`/api/v1/roles/${used.body.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('ROLE_IN_USE');

    const unused = await admin.post(
      '/api/v1/roles',
      { name: 'Unused role', permissions: ['customers.view'] },
      newKey(),
    );
    expect((await admin.delete(`/api/v1/roles/${unused.body.id}`)).status).toBe(204);
  });

  it('a stale version is refused', async () => {
    const role = await admin.post(
      '/api/v1/roles',
      { name: 'Versioned', permissions: ['customers.view'] },
      newKey(),
    );
    await admin.patch(`/api/v1/roles/${role.body.id}`, {
      version: role.body.version,
      name: 'Versioned 2',
    });
    const stale = await admin.patch(`/api/v1/roles/${role.body.id}`, {
      version: role.body.version,
      name: 'Versioned 3',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
  });
});

describe('ACC-10 Super Admin with operational access', () => {
  it('is recorded in the audit log and every Owner is told', async () => {
    const { session: owner } = await addUser('theowner', {
      roleIds: [roles.get('Owner')],
      allBranches: true,
    });
    const { user } = await addUser('powerful', {
      roleIds: [roles.get('Super Admin')],
      allBranches: true,
    });

    const fresh = await admin.get(`/api/v1/users/${user.id}`);
    const res = await admin.patch(`/api/v1/users/${user.id}`, {
      version: fresh.body.version,
      permissions: ['payments.refund'],
    });
    expect(res.status).toBe(200);

    const notices = await as(ctx, owner).get('/api/v1/me/notifications');
    const notice = notices.body.items.find(
      (n: { kind: string; data: { userId: string } }) =>
        n.kind === 'super_admin_operational_access' && n.data.userId === user.id,
    );
    expect(notice).toBeDefined();
    expect(notice.data.gained).toContain('payments.refund');

    const audit = await as(ctx, owner).get('/api/v1/audit');
    expect(
      audit.body.items.some(
        (e: { action: string; recordId: string }) =>
          e.action === 'access.super_admin_operational_access' && e.recordId === user.id,
      ),
    ).toBe(true);
  });
});

describe('ACC-11 last Super Admin', () => {
  it('cannot be blocked or lose user management', async () => {
    // A separate shop, so other tests' Super Admins do not count.
    const platform = await signIn(ctx, await createPlatformAdmin(ctx));
    const lone = await createShop(ctx, platform, 'LS');
    const loneAdmin = as(ctx, lone.superAdmin);
    const me = await loneAdmin.get(`/api/v1/users/${lone.superAdmin.userId}`);

    const block = await loneAdmin.patch(`/api/v1/users/${lone.superAdmin.userId}`, {
      version: me.body.version,
      status: 'blocked',
    });
    expect(block.status).toBe(409);
    expect(block.body.code).toBe('LAST_SUPER_ADMIN');

    const strip = await loneAdmin.patch(`/api/v1/users/${lone.superAdmin.userId}`, {
      version: me.body.version,
      roleIds: [],
    });
    expect(strip.body.code).toBe('LAST_SUPER_ADMIN');

    const superRole = (await loneAdmin.get('/api/v1/roles')).body.items.find(
      (r: { name: string }) => r.name === 'Super Admin',
    );
    const shrink = await loneAdmin.patch(`/api/v1/roles/${superRole.id}`, {
      version: superRole.version,
      permissions: ['roles.manage'],
    });
    expect(shrink.body.code).toBe('LAST_SUPER_ADMIN');
  });
});

describe('every protected operation refuses a user without permission', () => {
  let nobody: Session;
  beforeAll(async () => {
    ({ session: nobody } = await addUser('nobody'));
  });

  const id = '01a27a9d-0000-7000-8000-000000000000';
  const cases: [string, string, object?][] = [
    ['get', '/api/v1/users'],
    ['post', '/api/v1/users', { username: 'x1', displayName: 'Xx' }],
    ['get', `/api/v1/users/${id}`],
    ['patch', `/api/v1/users/${id}`, { version: 1 }],
    ['post', `/api/v1/users/${id}/password-reset`, {}],
    ['post', `/api/v1/users/${id}/unlock`, {}],
    ['post', `/api/v1/users/${id}/two-step-reset`, {}],
    ['get', '/api/v1/permissions'],
    ['get', '/api/v1/roles'],
    ['post', '/api/v1/roles', { name: 'Xx', permissions: [] }],
    ['get', `/api/v1/roles/${id}`],
    ['patch', `/api/v1/roles/${id}`, { version: 1 }],
    ['delete', `/api/v1/roles/${id}`],
    ['patch', '/api/v1/settings/shop', { version: 1 }],
    ['post', '/api/v1/branches', { name: 'Xx', address: 'Xx' }],
    ['patch', `/api/v1/branches/${id}`, { version: 1 }],
    ['get', '/api/v1/audit'],
    ['get', '/api/v1/platform/shops'],
  ];

  it.each(cases)('%s %s', async (method, url, body) => {
    const client = as(ctx, nobody);
    let res;
    if (method === 'get') res = await client.get(url);
    else if (method === 'delete') res = await client.delete(url);
    else if (method === 'patch') res = await client.patch(url, body!);
    else res = await client.post(url, body, newKey());
    expect(res.status).toBe(403);
  });

  it('refuses everything without a token', async () => {
    expect((await ctx.http.get('/api/v1/me')).status).toBe(401);
    expect((await ctx.http.get('/api/v1/users')).status).toBe(401);
  });
});
