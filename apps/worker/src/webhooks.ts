import { createHmac } from 'node:crypto';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Injectable, Logger } from '@nestjs/common';
import { decryptSecret, isPublicAddress } from '@tailor/database';
import {
  WEBHOOK_RETRY_MINUTES,
  WEBHOOK_TIMEOUT_SECONDS,
  webhookData,
  webhookEventFor,
} from '@tailor/rules';
import { WorkerDatabase, type Tx } from './db.js';

/**
 * The signature receivers check (TSD "Webhooks"): HMAC-SHA256 of
 * "<timestamp>.<body>" with the subscription's secret, sent as
 * `X-Signature: sha256=<hex>`. The timestamp is in the signed text so an old
 * request cannot be sent again later; receivers should refuse timestamps more
 * than five minutes old.
 */
export function signWebhook(secret: string, timestamp: number, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

/** How long a delivery is held by one worker while it is being sent. */
const LEASE_MS = 2 * 60_000;

/** The answer of one attempt: an HTTP status, or an error before any answer. */
interface AttemptResult {
  statusCode: number | null;
  error: string | null;
}

/**
 * Webhook deliveries (API-5). The outbox dispatcher calls fanOut inside its
 * transaction, so each event creates one delivery per subscription exactly
 * once. A timer then calls sendDue, which POSTs each due delivery and plans
 * the next try after a failure, following WEBHOOK_RETRY_MINUTES.
 */
@Injectable()
export class WebhookSender {
  private readonly logger = new Logger('Webhooks');
  private readonly key: Buffer;
  /** Only for testing on one machine: lets webhooks reach local addresses. */
  private readonly allowPrivate =
    process.env.NODE_ENV !== 'production' && process.env.WEBHOOK_ALLOW_PRIVATE === 'true';

  constructor(private readonly db: WorkerDatabase) {
    const key = Buffer.from(process.env.ENCRYPTION_KEY ?? '', 'base64');
    if (key.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes, base64 encoded.');
    this.key = key;
  }

  /** Creates the deliveries for one outbox event. Runs inside the dispatcher's transaction. */
  async fanOut(
    tx: Tx,
    shopId: string,
    event: { id: string; type: string; payload: Record<string, unknown>; createdAt: Date },
  ): Promise<number> {
    const name = webhookEventFor(event.type, event.payload);
    if (!name) return 0;
    const subscriptions = await tx.webhookSubscription.findMany({
      where: { enabled: true, events: { has: name } },
      select: { id: true },
    });
    if (subscriptions.length === 0) return 0;
    // One body for all subscriptions, stored as sent, so a replay is identical.
    const body = JSON.stringify({
      id: event.id,
      type: name,
      apiVersion: 'v1',
      occurredAt: event.createdAt.toISOString(),
      data: webhookData(event.payload),
    });
    const created = await tx.webhookDelivery.createMany({
      data: subscriptions.map((s) => ({
        shopId,
        subscriptionId: s.id,
        eventId: event.id,
        event: name,
        body,
        nextTryAt: new Date(),
      })),
      skipDuplicates: true,
    });
    return created.count;
  }

  /** Sends every delivery that is due. Returns how many were tried. */
  async sendDue(batch = 50): Promise<number> {
    const due = await this.db.client.$queryRaw<{ shop_id: string; id: string }[]>`
      SELECT * FROM due_webhook_deliveries(${batch}::int)`;
    let tried = 0;
    for (const { shop_id: shopId, id } of due) {
      const leased = await this.lease(shopId, id);
      if (!leased) continue;
      tried++;
      const result = leased.enabled
        ? await this.post(leased.url, leased.secret, id, leased.eventId, leased.body)
        : { statusCode: null, error: 'Subscription is turned off' };
      await this.record(shopId, id, leased.attempts, leased.enabled, result);
    }
    return tried;
  }

  /**
   * Takes one delivery for this worker: the row is locked, its attempt counted
   * and its next try pushed back by the lease time. The HTTP call happens after
   * the transaction, so a slow receiver never holds a database connection. If
   * this worker stops mid-send, the delivery is simply tried again later.
   */
  private lease(shopId: string, id: string) {
    return this.db.inShop(shopId, async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM webhook_deliveries
        WHERE id = ${id}::uuid AND status = 'pending' AND next_try_at <= now()
        FOR UPDATE SKIP LOCKED`;
      if (!row) return null;
      const delivery = await tx.webhookDelivery.update({
        where: { id },
        data: { attempts: { increment: 1 }, nextTryAt: new Date(Date.now() + LEASE_MS) },
        include: { subscription: true },
      });
      return {
        url: delivery.subscription.url,
        enabled: delivery.subscription.enabled,
        secret: decryptSecret(this.key, delivery.subscription.secretEncrypted),
        eventId: delivery.eventId,
        body: delivery.body,
        attempts: delivery.attempts,
      };
    });
  }

  /** Saves the outcome: delivered, another try later, or given up. */
  private async record(
    shopId: string,
    id: string,
    attempts: number,
    enabled: boolean,
    result: AttemptResult,
  ): Promise<void> {
    const ok = result.statusCode !== null && result.statusCode >= 200 && result.statusCode < 300;
    // attempts counts the try just made; the list holds the waits after tries 1, 2, ...
    const wait = WEBHOOK_RETRY_MINUTES[attempts - 1];
    const giveUp = !ok && (!enabled || wait === undefined);
    await this.db.inShop(shopId, (tx) =>
      tx.webhookDelivery.update({
        where: { id },
        data: {
          status: ok ? 'succeeded' : giveUp ? 'failed' : 'pending',
          lastStatusCode: result.statusCode,
          lastError: ok ? null : (result.error ?? `HTTP ${result.statusCode}`),
          deliveredAt: ok ? new Date() : null,
          nextTryAt: ok || giveUp ? null : new Date(Date.now() + wait! * 60_000),
        },
      }),
    );
    if (giveUp) this.logger.warn(`Delivery ${id} failed after ${attempts} tries`);
  }

  /** One POST. Never throws: every problem becomes an error text on the delivery. */
  private post(
    url: string,
    secret: string,
    deliveryId: string,
    eventId: string,
    body: string,
  ): Promise<AttemptResult> {
    return new Promise((resolve) => {
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        return resolve({ statusCode: null, error: 'Not a valid address' });
      }
      const host = target.hostname.replace(/^\[|\]$/g, '');
      // A written-out IP address skips the name lookup below, so check it here.
      if (isIP(host) && !this.allowPrivate && !isPublicAddress(host)) {
        return resolve({ statusCode: null, error: 'Address is not public' });
      }
      const timestamp = Math.floor(Date.now() / 1000);
      const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
      const req = send(
        target,
        {
          method: 'POST',
          lookup: this.allowPrivate ? undefined : publicOnlyLookup,
          timeout: WEBHOOK_TIMEOUT_SECONDS * 1000,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            'User-Agent': 'Tailor-Webhooks/1',
            'X-Event-Id': eventId,
            'X-Delivery-Id': deliveryId,
            'X-Timestamp': String(timestamp),
            'X-Signature': signWebhook(secret, timestamp, body),
          },
        },
        (res) => {
          res.resume(); // the answer's body is not needed
          res.on('end', () => resolve({ statusCode: res.statusCode ?? null, error: null }));
          res.on('error', (e) => resolve({ statusCode: res.statusCode ?? null, error: e.message }));
        },
      );
      req.on('timeout', () => req.destroy(new Error('No answer in time')));
      req.on('error', (e) => resolve({ statusCode: null, error: e.message.slice(0, 500) }));
      req.end(body);
    });
  }
}

/**
 * Name lookup that refuses private addresses. Checking at connect time, not
 * only when the address was saved, stops a name that later points inside the
 * shop's network (DNS rebinding).
 */
const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    const list = addresses as LookupAddress[];
    const blocked = list.find((a) => !isPublicAddress(a.address));
    if (blocked || list.length === 0) {
      return callback(new Error('Address is not public'), '', 0);
    }
    if (options.all) return callback(null, list as never);
    callback(null, list[0]!.address, list[0]!.family);
  });
};
