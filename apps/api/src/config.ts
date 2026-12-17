/**
 * Technical settings read from the environment.
 *
 * Files are loaded in this order, and a value already set wins:
 *   1. real environment variables
 *   2. .env.custom (per-installation changes, never overwritten by updates)
 *   3. .env
 * Business settings are not here. They live in the database.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export interface AppConfig {
  production: boolean;
  publicUrl: string;
  /** Proxies in front of the API: 1 for Nginx alone, 2 with a load balancer. */
  trustProxyHops: number;
  port: number;
  databaseUrl: string;
  /** Database connections each API copy keeps open (DATABASE_POOL_SIZE). */
  databasePoolSize: number;
  platformDatabaseUrl: string;
  redisUrl: string;
  storage: {
    url: string;
    region: string;
    bucket: string;
    accessKey: string;
    secretKey: string;
  };
  /** Sign-in requests allowed per IP address per minute. */
  signInRateLimit: number;
  /** Requests a minute allowed to one API client (step 6). */
  apiClientRateLimit: number;
  /**
   * Lets webhooks reach private addresses and plain http. Development and
   * automated tests only; never in production (TSD "Webhooks").
   */
  webhookAllowPrivate: boolean;
  /** 32-byte key for AES-256-GCM. */
  encryptionKey: Buffer;
  oidc: {
    cookieKeys: string[];
    jwks: { keys: Record<string, unknown>[] };
  };
}

/** Loads .env.custom and .env from the repository root, if they exist. */
export function loadEnvFiles(root = findRepoRoot()): void {
  for (const file of ['.env.custom', '.env']) {
    const path = join(root, file);
    if (existsSync(path)) process.loadEnvFile(path);
  }
}

function findRepoRoot(): string {
  // apps/api/dist/config.js -> repository root
  return join(import.meta.dirname, '..', '..', '..');
}

function required(name: string): string {
  const value = process.env[name];
  if (!value || value === 'change-me') {
    throw new Error(`Missing setting ${name}. Run "pnpm setup:env" or set it in .env.custom.`);
  }
  return value;
}

export function readConfig(): AppConfig {
  const encryptionKey = Buffer.from(required('ENCRYPTION_KEY'), 'base64');
  if (encryptionKey.length !== 32) {
    throw new Error('ENCRYPTION_KEY must be 32 bytes, base64 encoded.');
  }

  return {
    production: process.env.NODE_ENV === 'production',
    publicUrl: required('PUBLIC_URL').replace(/\/$/, ''),
    trustProxyHops: Number(process.env.TRUST_PROXY_HOPS ?? 1),
    port: Number(process.env.API_PORT ?? 3000),
    databaseUrl: required('DATABASE_URL'),
    databasePoolSize: Number(process.env.DATABASE_POOL_SIZE ?? 20),
    platformDatabaseUrl: required('PLATFORM_DATABASE_URL'),
    redisUrl: required('REDIS_URL'),
    storage: {
      url: required('STORAGE_URL'),
      region: process.env.STORAGE_REGION ?? 'us-east-1',
      bucket: required('STORAGE_BUCKET'),
      accessKey: required('STORAGE_ACCESS_KEY'),
      secretKey: required('STORAGE_SECRET_KEY'),
    },
    signInRateLimit: Number(process.env.SIGN_IN_RATE_LIMIT ?? 20),
    apiClientRateLimit: Number(process.env.API_CLIENT_RATE_LIMIT ?? 120),
    webhookAllowPrivate:
      process.env.NODE_ENV !== 'production' && process.env.WEBHOOK_ALLOW_PRIVATE === 'true',
    encryptionKey,
    oidc: {
      cookieKeys: required('OIDC_COOKIE_KEYS').split(','),
      jwks: JSON.parse(
        Buffer.from(required('OIDC_JWKS'), 'base64').toString('utf8'),
      ) as AppConfig['oidc']['jwks'],
    },
  };
}

/** Injection token for AppConfig. */
export const APP_CONFIG = Symbol('APP_CONFIG');
