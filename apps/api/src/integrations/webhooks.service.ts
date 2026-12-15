import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { Inject, Injectable } from '@nestjs/common';
import { isPublicAddress, type Prisma } from '@tailor/database';
import { WEBHOOK_EVENTS } from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { CryptoService } from '../common/crypto.service.js';
import { AppError, type FieldError } from '../common/errors.js';
import { pageArgs, toPage, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { DatabaseService } from '../database/database.service.js';

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

type Subscription = Prisma.WebhookSubscriptionGetPayload<object>;
type Delivery = Prisma.WebhookDeliveryGetPayload<object>;

/**
 * Webhook subscriptions and their delivery history (API-5). The worker sends
 * the deliveries; this service sets them up, lists them and replays them.
 */
@Injectable()
export class WebhooksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(query: PageQuery) {
    const page = pageArgs(query, 'desc');
    const rows = await this.db.tx.webhookSubscription.findMany({ ...page, where: page.where });
    return toPage(rows, query, subscriptionView);
  }

  /** The signing secret is in this answer only. */
  async create(input: { url: string; events: string[] }, actor: Actor) {
    await this.check(input.url, input.events);
    const secret = `whsec_${randomBytes(32).toString('base64url')}`;
    const row = await this.db.tx.webhookSubscription.create({
      data: {
        shopId: this.db.shopId,
        url: input.url.trim(),
        events: [...new Set(input.events)],
        secretEncrypted: this.crypto.encrypt(secret),
        createdById: actor.principal.userId,
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'webhook.created',
      record: 'webhook_subscription',
      recordId: row.id,
      newValue: { url: row.url, events: row.events },
      requestId: actor.requestId,
    });
    return { subscription: subscriptionView(row), secret };
  }

  async update(
    id: string,
    input: { version: number; url?: string; events?: string[]; enabled?: boolean },
    actor: Actor,
  ) {
    const row = await this.db.tx.webhookSubscription.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND');
    if (row.version !== input.version) throw new AppError('VERSION_CONFLICT');
    await this.check(input.url ?? row.url, input.events ?? row.events);
    const updated = await this.db.tx.webhookSubscription.update({
      where: { id },
      data: {
        url: input.url?.trim(),
        events: input.events ? [...new Set(input.events)] : undefined,
        enabled: input.enabled,
        version: { increment: 1 },
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'webhook.updated',
      record: 'webhook_subscription',
      recordId: id,
      oldValue: { url: row.url, events: row.events, enabled: row.enabled },
      newValue: { url: updated.url, events: updated.events, enabled: updated.enabled },
      requestId: actor.requestId,
    });
    return subscriptionView(updated);
  }

  async deliveries(query: PageQuery & { subscriptionId?: string; status?: Delivery['status'] }) {
    const page = pageArgs(query, 'desc');
    const rows = await this.db.tx.webhookDelivery.findMany({
      ...page,
      where: {
        AND: [
          page.where,
          query.subscriptionId ? { subscriptionId: query.subscriptionId } : {},
          query.status ? { status: query.status } : {},
        ],
      },
    });
    return toPage(rows, query, deliveryView);
  }

  /** Sends a delivery again, with the same body and event ID (API-5). */
  async replay(id: string, actor: Actor) {
    const row = await this.db.tx.webhookDelivery.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND');
    if (row.status === 'pending') throw new AppError('STATUS_NOT_ALLOWED');
    const updated = await this.db.tx.webhookDelivery.update({
      where: { id },
      data: { status: 'pending', attempts: 0, nextTryAt: new Date(), lastError: null },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'webhook.replayed',
      record: 'webhook_delivery',
      recordId: id,
      oldValue: { status: row.status, attempts: row.attempts },
      requestId: actor.requestId,
    });
    return deliveryView(updated);
  }

  /**
   * Only HTTPS addresses on the public internet (TSD "Webhooks"). The worker
   * checks the address again at each send, in case its name now points
   * somewhere else.
   */
  private async check(url: string, events: string[]): Promise<void> {
    const errors: FieldError[] = [];
    const known = new Set<string>(WEBHOOK_EVENTS);
    if (events.length === 0) errors.push({ field: 'events', message: 'REQUIRED' });
    for (const [i, e] of events.entries()) {
      if (!known.has(e)) errors.push({ field: `events/${i}`, message: 'UNKNOWN_EVENT' });
    }
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      errors.push({ field: 'url', message: 'NOT_A_URL' });
    }
    if (parsed && !this.config.webhookAllowPrivate) {
      if (parsed.protocol !== 'https:') errors.push({ field: 'url', message: 'HTTPS_REQUIRED' });
      else if (parsed.username || parsed.password)
        errors.push({ field: 'url', message: 'NO_CREDENTIALS_IN_URL' });
      else {
        const host = parsed.hostname.replace(/^\[|\]$/g, '');
        const addresses = await lookup(host, { all: true }).catch(() => []);
        if (addresses.length === 0) errors.push({ field: 'url', message: 'HOST_NOT_FOUND' });
        else if (addresses.some((a) => !isPublicAddress(a.address)))
          errors.push({ field: 'url', message: 'PRIVATE_ADDRESS' });
      }
    }
    if (errors.length) throw AppError.validation(errors);
  }
}

function subscriptionView(row: Subscription) {
  return {
    id: row.id,
    url: row.url,
    events: row.events,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    version: row.version,
  };
}

function deliveryView(row: Delivery) {
  return {
    id: row.id,
    subscriptionId: row.subscriptionId,
    eventId: row.eventId,
    event: row.event,
    status: row.status,
    attempts: row.attempts,
    nextTryAt: row.nextTryAt?.toISOString() ?? null,
    lastStatusCode: row.lastStatusCode,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
  };
}
