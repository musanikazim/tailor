/**
 * The code and openapi.yaml must describe the same API ("no private
 * endpoints"). Fails when a route exists in only one of them, or when the
 * permissions, platform marker or idempotency key differ.
 */
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants.js';
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadContract } from '../src/contract.js';
import {
  IDEMPOTENT_KEY,
  PERMISSIONS_KEY,
  PLATFORM_KEY,
  PUBLIC_KEY,
  STAFF_ONLY_KEY,
  ANY_ACCOUNT_KEY,
} from '../src/common/decorators.js';
import { PUBLIC_URL, startApp, type TestContext } from './helpers.js';

interface RouteInfo {
  permissions: string[] | undefined;
  platform: boolean;
  public: boolean;
  idempotent: boolean;
  staffOnly: boolean;
}

let ctx: TestContext;
const routes = new Map<string, RouteInfo>();

beforeAll(async () => {
  ctx = await startApp();
  // Walk every controller and read the route and access decorators.
  for (const module of ctx.app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as new (...args: never[]) => object;
      const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name as keyof object] as unknown;
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        if (path === undefined) continue;
        const method =
          RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number]!.toLowerCase();
        const local = ['', base, path].join('/').replace(/\/+/g, '/').replace(/\/$/, '');
        // main.ts adds the global prefix to every route except the health checks.
        const full = local.startsWith('/health') ? local : `/api/v1${local}`;
        const read = <T>(key: string) =>
          (Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, controller)) as
            T | undefined;
        routes.set(`${method} ${full.replace(/:(\w+)/g, '{$1}')}`, {
          permissions: read<string[]>(PERMISSIONS_KEY),
          platform: read<boolean>(PLATFORM_KEY) === true,
          public: read<boolean>(PUBLIC_KEY) === true,
          idempotent: read<boolean>(IDEMPOTENT_KEY) === true,
          staffOnly:
            read<boolean>(STAFF_ONLY_KEY) === true || read<boolean>(ANY_ACCOUNT_KEY) === true,
        });
      }
    }
  }
});
afterAll(() => ctx.app.close());

interface Operation {
  'x-permissions'?: string[];
  'x-staff-only'?: boolean;
  security?: unknown[];
  parameters?: { $ref?: string }[];
}

function contractOperations() {
  const contract = loadContract(PUBLIC_URL) as { paths: Record<string, Record<string, Operation>> };
  const operations = new Map<string, Operation>();
  for (const [path, item] of Object.entries(contract.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (['get', 'post', 'patch', 'put', 'delete'].includes(method))
        operations.set(`${method} /api/v1${path}`, operation);
    }
  }
  return operations;
}

describe('openapi.yaml matches the code', () => {
  const operations = contractOperations();
  const apiRoutes = () => [...routes.keys()].filter((key) => key.includes('/api/v1/'));

  it('every route in the code is in the contract', () => {
    expect(apiRoutes().length).toBeGreaterThan(30);
    expect(apiRoutes().filter((key) => !operations.has(key))).toEqual([]);
  });

  it('every operation in the contract exists in the code', () => {
    expect([...operations.keys()].filter((key) => !routes.has(key))).toEqual([]);
  });

  it('x-permissions match the access decorators', () => {
    const mismatches: string[] = [];
    for (const [key, operation] of operations) {
      const route = routes.get(key);
      const declared = operation['x-permissions'];
      if (!route) continue;
      if (declared === undefined) {
        mismatches.push(`${key}: x-permissions missing`);
      } else if (declared.includes('platform')) {
        if (!route.platform) mismatches.push(`${key}: contract says platform, code does not`);
      } else if (route.platform) {
        mismatches.push(`${key}: code says platform, contract does not`);
      } else if (!route.public) {
        const actual = [...(route.permissions ?? [])].sort();
        if (JSON.stringify(actual) !== JSON.stringify([...declared].sort()))
          mismatches.push(
            `${key}: contract ${JSON.stringify(declared)} vs code ${JSON.stringify(actual)}`,
          );
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('operations closed to API clients are marked x-staff-only', () => {
    const mismatches: string[] = [];
    for (const [key, operation] of operations) {
      const route = routes.get(key);
      if (route && !route.platform && route.staffOnly !== (operation['x-staff-only'] === true))
        mismatches.push(key);
    }
    expect(mismatches).toEqual([]);
  });

  it('operations that take an Idempotency-Key are the ones the code checks', () => {
    const mismatches: string[] = [];
    for (const [key, operation] of operations) {
      const declared = (operation.parameters ?? []).some(
        (p) => p.$ref === '#/components/parameters/IdempotencyKey',
      );
      const route = routes.get(key);
      if (route && route.idempotent !== declared) mismatches.push(key);
    }
    expect(mismatches).toEqual([]);
  });
});

it('documents access scopes and example headers for every operation (API-6)', () => {
  for (const [key, op] of contractOperations()) {
    expect(op, key).toHaveProperty('x-scopes');
    expect(op, key).toHaveProperty(
      'description',
      expect.stringContaining('Example request headers'),
    );
  }
  expect(contractOperations().get('post /api/v1/orders')).toHaveProperty(
    'x-scopes',
    expect.arrayContaining(['orders:write']),
  );
});
