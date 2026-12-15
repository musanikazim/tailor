import { createHash } from 'node:crypto';
import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { APP_CONFIG, type AppConfig } from '../config.js';

/** Queue shared with the worker (apps/worker). Each job name is one kind of work. */
export const QUEUE_NAME = 'tailor';

/** Data of a "receipt.pdf" job. The worker turns the page into an A5 PDF and stores it. */
export interface ReceiptPdfJob {
  storageKey: string;
  html: string;
}

/**
 * Sends slow work to the background worker, so a slow printer engine or
 * provider never holds up the counter (TSD "Receipts, messages and webhooks").
 */
@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly connection: Redis;
  private readonly queue: Queue;
  private readonly events: QueueEvents;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    // BullMQ needs a connection that retries forever.
    this.connection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE_NAME, { connection: this.connection });
    this.events = new QueueEvents(QUEUE_NAME, {
      connection: this.connection.duplicate({ maxRetriesPerRequest: null }),
    });
  }

  /**
   * Asks the worker for a receipt PDF and waits up to `waitMs` for it.
   * Returns false if it is not ready in time; the job carries on regardless.
   * Asking twice for the same file joins the job already queued.
   */
  async renderPdf(job: ReceiptPdfJob, waitMs: number): Promise<boolean> {
    const jobId = createHash('sha256').update(job.storageKey).digest('hex');
    const queued = await this.queue.add('receipt.pdf', job, {
      jobId,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2_000 },
      removeOnComplete: true,
      removeOnFail: 50,
    });
    try {
      await queued.waitUntilFinished(this.events, waitMs);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Asks the worker to send one queued message. If this job is lost, the
   * worker's sweep finds the message still queued and sends it anyway.
   */
  async sendMessage(shopId: string, messageId: string): Promise<void> {
    await this.queue.add(
      'message.send',
      { shopId, messageId },
      {
        jobId: `message-${messageId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.events.close();
    await this.queue.close();
    await this.connection.quit();
  }
}
