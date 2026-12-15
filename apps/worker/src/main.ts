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
import { Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { PdfRenderer } from './pdf.js';
import { Storage } from './storage.js';

/**
 * Background worker (TSD "Receipts, messages and webhooks").
 *
 * Each job name is one kind of work. Step 3 adds "receipt.pdf". Messages,
 * webhooks and reminders are added as jobs in later steps, so a slow provider
 * never delays the counter.
 */

/** Queue shared with the API. Each job name is one kind of work. */
export const QUEUE_NAME = 'tailor';

const REDIS = Symbol('REDIS');

for (const file of ['.env.custom', '.env']) {
  const path = join(import.meta.dirname, '..', '..', '..', file);
  if (existsSync(path)) process.loadEnvFile(path);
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

  constructor(
    @Inject(REDIS) redis: Redis,
    private readonly pdf: PdfRenderer,
    private readonly storage: Storage,
  ) {
    this.worker = new Worker(QUEUE_NAME, (job) => this.run(job), {
      connection: redis.duplicate({ maxRetriesPerRequest: null }),
    });
    this.worker.on('failed', (job, error) =>
      this.logger.error(`Job ${job?.name} ${job?.id} failed: ${error.message}`),
    );
  }

  private async run(job: Job): Promise<void> {
    switch (job.name) {
      case 'ping':
        // Used by the readiness check and tests to prove the queue works end to end.
        return;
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
    await this.worker.close();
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
  ],
})
class WorkerModule {}

async function main(): Promise<void> {
  const app = await NestFactory.create(WorkerModule);
  app.enableShutdownHooks();
  const port = Number(process.env.WORKER_HEALTH_PORT ?? 3001);
  await app.listen(port);
  new Logger('Worker').log(`Worker running. Health checks on port ${port}. Queue "${QUEUE_NAME}".`);
}

await main();
