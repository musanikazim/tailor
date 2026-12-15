import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@tailor/database';
import { isApiScope } from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { CryptoService } from '../common/crypto.service.js';
import { AppError, type FieldError } from '../common/errors.js';
import { pageArgs, toPage, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

export interface ApiClientInput {
  name: string;
  kind: 'oauth' | 'api_key';
  scopes: string[];
  allowedIps?: string[];
  expiresAt?: string | null;
}

export interface ApiClientUpdate {
  version: number;
  name?: string;
  scopes?: string[];
  allowedIps?: string[];
  expiresAt?: string | null;
}

type Row = Prisma.ApiClientGetPayload<object>;

/**
 * API clients (API-2, API-3): outside systems the Super Admin registers,
 * with the scopes ticked for each. The secret or key is shown once, when the
 * client is made or its secret is replaced, and never again.
 *
 * - Client credentials ("oauth"): client ID "cli_..." and a secret, used at
 *   /oidc/token. The secret is kept encrypted, as the sign-in library
 *   compares it.
 * - API key ("api_key"): "key_<id>.<secret>" in the X-Api-Key header. Only a
 *   keyed hash of the secret is kept.
 */
@Injectable()
export class ApiClientsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  async list(query: PageQuery) {
    const page = pageArgs(query, 'desc');
    const rows = await this.db.tx.apiClient.findMany({ ...page, where: page.where });
    return toPage(rows, query, view);
  }

  async create(input: ApiClientInput, actor: Actor) {
    this.check(input);
    const publicId = `${input.kind === 'oauth' ? 'cli' : 'key'}_${randomBytes(8).toString('hex')}`;
    const secret = randomBytes(32).toString('base64url');
    const row = await this.db.tx.apiClient.create({
      data: {
        shopId: this.db.shopId,
        name: input.name.trim(),
        kind: input.kind,
        publicId,
        ...this.storedSecret(input.kind, secret),
        scopes: [...new Set(input.scopes)],
        allowedIps: input.allowedIps ?? [],
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        createdById: actor.principal.userId,
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'api_client.created',
      record: 'api_client',
      recordId: row.id,
      newValue: { name: row.name, kind: row.kind, scopes: row.scopes },
      requestId: actor.requestId,
    });
    return { client: view(row), ...shownOnce(row, secret) };
  }

  async update(id: string, input: ApiClientUpdate, actor: Actor) {
    const row = await this.find(id);
    if (row.version !== input.version) throw new AppError('VERSION_CONFLICT');
    this.check({ ...row, ...input, kind: row.kind } as ApiClientInput);
    const updated = await this.db.tx.apiClient.update({
      where: { id },
      data: {
        name: input.name?.trim(),
        scopes: input.scopes ? [...new Set(input.scopes)] : undefined,
        allowedIps: input.allowedIps,
        expiresAt:
          input.expiresAt === undefined
            ? undefined
            : input.expiresAt
              ? new Date(input.expiresAt)
              : null,
        version: { increment: 1 },
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'api_client.updated',
      record: 'api_client',
      recordId: id,
      oldValue: {
        name: row.name,
        scopes: row.scopes,
        allowedIps: row.allowedIps,
        expiresAt: row.expiresAt,
      },
      newValue: {
        name: updated.name,
        scopes: updated.scopes,
        allowedIps: updated.allowedIps,
        expiresAt: updated.expiresAt,
      },
      requestId: actor.requestId,
    });
    return view(updated);
  }

  /** Replaces the secret or key at once; the old one stops working (Proposal "rotated"). */
  async rotate(id: string, actor: Actor) {
    const row = await this.find(id);
    if (row.revokedAt) throw new AppError('STATUS_NOT_ALLOWED');
    const secret = randomBytes(32).toString('base64url');
    const updated = await this.db.tx.apiClient.update({
      where: { id },
      data: { ...this.storedSecret(row.kind, secret), version: { increment: 1 } },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'api_client.secret_replaced',
      record: 'api_client',
      recordId: id,
      requestId: actor.requestId,
    });
    return { client: view(updated), ...shownOnce(updated, secret) };
  }

  /** Stops the client at once. It cannot be switched on again. */
  async revoke(id: string, reason: string, actor: Actor) {
    const row = await this.find(id);
    if (row.revokedAt) return view(row);
    const updated = await this.db.tx.apiClient.update({
      where: { id },
      data: { revokedAt: new Date(), version: { increment: 1 } },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'api_client.revoked',
      record: 'api_client',
      recordId: id,
      reason: reason.trim(),
      requestId: actor.requestId,
    });
    return view(updated);
  }

  private async find(id: string): Promise<Row> {
    const row = await this.db.tx.apiClient.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  }

  private storedSecret(kind: Row['kind'], secret: string) {
    return kind === 'oauth'
      ? { secretEncrypted: this.crypto.encrypt(secret), secretHash: null }
      : { secretHash: this.crypto.hash('api-key', secret), secretEncrypted: null };
  }

  private check(input: ApiClientInput): void {
    const errors: FieldError[] = [];
    if (!input.name?.trim()) errors.push({ field: 'name', message: 'REQUIRED' });
    for (const [i, scope] of (input.scopes ?? []).entries()) {
      if (!isApiScope(scope)) errors.push({ field: `scopes/${i}`, message: 'UNKNOWN_SCOPE' });
    }
    for (const [i, ip] of (input.allowedIps ?? []).entries()) {
      if (isIP(ip) === 0) errors.push({ field: `allowedIps/${i}`, message: 'NOT_AN_ADDRESS' });
    }
    if (input.expiresAt && new Date(input.expiresAt) <= new Date()) {
      errors.push({ field: 'expiresAt', message: 'IN_THE_PAST' });
    }
    if (errors.length) throw AppError.validation(errors);
  }
}

/** What the screen and the API show. Never the secret. */
function view(row: Row) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    publicId: row.publicId,
    scopes: row.scopes,
    allowedIps: row.allowedIps,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    version: row.version,
  };
}

/** The secret, shown in this one answer only. */
function shownOnce(row: Row, secret: string) {
  return row.kind === 'oauth'
    ? { clientId: row.publicId, clientSecret: secret, apiKey: null }
    : { clientId: null, clientSecret: null, apiKey: `${row.publicId}.${secret}` };
}
