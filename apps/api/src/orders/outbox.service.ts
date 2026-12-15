import { Injectable } from '@nestjs/common';
import type { Prisma } from '@tailor/database';
import { DatabaseService } from '../database/database.service.js';

/**
 * Writes events in the same transaction as the change they describe, so an
 * event is never lost and never sent for a change that was rolled back.
 * Webhooks (step 6) and messages (step 5) read them from here.
 */
@Injectable()
export class OutboxService {
  constructor(private readonly db: DatabaseService) {}

  async add(type: string, payload: Record<string, unknown>): Promise<void> {
    await this.db.tx.outboxEvent.create({
      data: { shopId: this.db.shopId, type, payload: payload as Prisma.InputJsonValue },
    });
  }
}
