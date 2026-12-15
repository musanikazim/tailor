import { Injectable } from '@nestjs/common';
import { messageEventFor } from '@tailor/rules';
import { WorkerDatabase } from './db.js';
import { MessagesService } from './messages/messages.service.js';

/** Work created from one outbox event, to be queued after the transaction commits. */
export interface Dispatched {
  shopId: string;
  messageIds: string[];
}

/**
 * Reads business events in order (TSD "Messages", step 1) and turns each into
 * the messages it needs. An event is marked processed in the same transaction,
 * so it is handled exactly once even with several workers: a second worker
 * skips rows that are locked.
 */
@Injectable()
export class OutboxDispatcher {
  constructor(
    private readonly db: WorkerDatabase,
    private readonly messages: MessagesService,
  ) {}

  async run(batch = 100): Promise<Dispatched[]> {
    const pending = await this.db.client.$queryRaw<{ shop_id: string; id: string }[]>`
      SELECT * FROM pending_outbox_events(${batch}::int)`;
    const result: Dispatched[] = [];
    for (const { shop_id: shopId, id } of pending) {
      const messageIds = await this.db.inShop(shopId, async (tx) => {
        const [event] = await tx.$queryRaw<{ type: string; payload: Record<string, unknown> }[]>`
          SELECT type, payload FROM outbox_events
          WHERE id = ${id}::uuid AND processed_at IS NULL
          FOR UPDATE SKIP LOCKED`;
        if (!event) return [];
        const kind = messageEventFor(event.type, event.payload);
        const orderId = typeof event.payload.orderId === 'string' ? event.payload.orderId : null;
        const ids =
          kind && orderId
            ? await this.messages.create(tx, shopId, kind, orderId, id, {
                amount: typeof event.payload.amount === 'string' ? event.payload.amount : undefined,
              })
            : [];
        await tx.outboxEvent.update({ where: { id }, data: { processedAt: new Date() } });
        return ids;
      });
      if (messageIds.length) result.push({ shopId, messageIds });
    }
    return result;
  }
}
