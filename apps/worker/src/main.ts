import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  Controller,
  Get,
  Inject,
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { WorkerDatabase } from './db.js';
import { ConnectorRegistry } from './messages/connectors.js';
import { MessagesService } from './messages/messages.service.js';
import { OutboxDispatcher } from './outbox.js';
import { PdfRenderer } from './pdf.js';
import { Storage } from './storage.js';
import { WebhookSender } from './webhooks.js';

/**
 * Background worker (TSD "Receipts, messages and webhooks").
 *
 * Each job name is one kind of work: "receipt.pdf" (step 3) and
 * "message.send" (step 5). Timers read the outbox, re-queue messages whose job
 * was lost, send trial reminders and send due webhooks (step 6), so a slow
 * provider or receiver never delays the counter.
 */

/** Queue shared with the API. Each job name is one kind of work. */
export const QUEUE_NAME = 'tailor';

const REDIS = Symbol('REDIS');

for (const file of ['.env.custom', '.env']) {
  const path = join(import.meta.dirname, '..', '..', '..', file);
  if (existsSync(path)) process.loadEnvFile(path);
}

/** How often the timers run, in milliseconds. Technical settings, so in .env. */
const OUTBOX_POLL_MS = Number(process.env.OUTBOX_POLL_MS ?? 2_000);
const WEBHOOK_POLL_MS = Number(process.env.WEBHOOK_POLL_MS ?? 5_000);
const SWEEP_MS = 60_000;
const REMINDER_MS = 10 * 60_000;

/** Data of a "message.send" job: one queued message. */
interface MessageSendJob {
  shopId: string;
  messageId: string;
}

/** Data of a "receipt.pdf" job, sent by the API's ReceiptsService. */
interface ReceiptPdfJob {
  storageKey: string;
  html: string;
}

@Injectable()
class JobRunner implements OnModuleDestroy {
  private readonly logger = new Logger('Jobs');
  private readonly worker: Worker;
  private readonly queue: Queue;
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly busy = new Set<string>();

  constructor(
    @Inject(REDIS) redis: Redis,
    private readonly pdf: PdfRenderer,
    private readonly storage: Storage,
    private readonly outbox: OutboxDispatcher,
    private readonly messages: MessagesService,
    private readonly webhooks: WebhookSender,
  ) {
    const connection = redis.duplicate({ maxRetriesPerRequest: null });
    this.worker = new Worker(QUEUE_NAME, (job) => this.run(job), { connection });
    this.queue = new Queue(QUEUE_NAME, { connection });
    this.worker.on('failed', (job, error) =>
      this.logger.error(`Job ${job?.name} ${job?.id} failed: ${error.message}`),
    );
    this.every(OUTBOX_POLL_MS, 'outbox', async () => {
      for (const d of await this.outbox.run()) await this.queueMessages(d.shopId, d.messageIds);
    });
    this.every(WEBHOOK_POLL_MS, 'webhooks', async () => {
      // Keep sending while full batches come back, then wait for the next tick.
      while ((await this.webhooks.sendDue()) === 50);
    });
    this.every(SWEEP_MS, 'sweep', () => this.sweep());
    this.every(REMINDER_MS, 'reminders', async () => {
      for (const r of await this.messages.remind(new Date()))
        await this.queueMessages(r.shopId, r.ids);
    });
  }

  /** Runs a timer task, never two copies of the same task at once. */
  private every(ms: number, name: string, task: () => Promise<void>): void {
    const tick = async () => {
      if (this.busy.has(name)) return;
      this.busy.add(name);
      try {
        await task();
      } catch (error) {
        this.logger.error(`${name} failed: ${(error as Error).message}`);
      } finally {
        this.busy.delete(name);
      }
    };
    this.timers.push(setInterval(() => void tick(), ms));
    void tick();
  }

  /**
   * One job per message. The job ID is the message ID, so queueing twice adds
   * nothing. BullMQ retries a failed attempt with a growing wait.
   */
  private async queueMessages(shopId: string, ids: string[]): Promise<void> {
    for (const messageId of ids) {
      await this.queue.add('message.send', { shopId, messageId } satisfies MessageSendJob, {
        jobId: `message-${messageId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: true,
      });
    }
  }

  /** Queued messages whose job was lost (for example Redis restarted) are queued again. */
  private async sweep(): Promise<void> {
    const rows = await this.messages.queued(500);
    for (const row of rows) await this.queueMessages(row.shopId, [row.id]);
  }

  private async run(job: Job): Promise<void> {
    switch (job.name) {
      case 'ping':
        // Used by the readiness check and tests to prove the queue works end to end.
        return;
      case 'message.send': {
        const { shopId, messageId } = job.data as MessageSendJob;
        const done = await this.messages.send(shopId, messageId);
        // Throwing lets BullMQ try again later; the message stays "queued".
        if (!done) throw new Error('Message not sent yet');
        return;
      }
      case 'receipt.pdf': {
        // The storage key holds the order, revision, receipt type and language,
        // so a PDF once stored is never replaced by a later change.
        const { storageKey, html } = job.data as ReceiptPdfJob;
        const bytes = await this.pdf.render(html);
        await this.storage.put(storageKey, bytes, 'application/pdf');
        return;
      }
      default:
        throw new Error(`No handler for job "${job.name}"`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer);
    await this.worker.close();
    await this.queue.close();
  }
}

@Controller('health')
class HealthController {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    await this.redis.ping();
    return { status: 'ok' };
  }
}

@Module({
  controllers: [HealthController],
  providers: [
    {
      provide: REDIS,
      useFactory: () =>
        new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { maxRetriesPerRequest: 3 }),
    },
    JobRunner,
    PdfRenderer,
    Storage,
    WorkerDatabase,
    ConnectorRegistry,
    MessagesService,
    OutboxDispatcher,
    WebhookSender,
  ],
})
class WorkerModule {}

async function main(): Promise<void> {
  const app = await NestFactory.create(WorkerModule);
  app.enableShutdownHooks();
  const port = Number(process.env.WORKER_HEALTH_PORT ?? 3001);
  if (process.env.INTERNAL_BIND) await app.listen(port, process.env.INTERNAL_BIND);
  else await app.listen(port);
  new Logger('Worker').log(`Worker running. Health checks on port ${port}. Queue "${QUEUE_NAME}".`);
}

await main();
