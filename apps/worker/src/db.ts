import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, type Prisma, type PrismaClient } from '@tailor/database';

export type Tx = Prisma.TransactionClient;

/**
 * Database access for the worker. It uses the same restricted role as the API,
 * so row security applies: every piece of work runs inside one shop's
 * transaction (inShop). To find out which shop to open next, the worker calls
 * a few database functions that return only IDs (see the step 5 migration).
 */
@Injectable()
export class WorkerDatabase implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor() {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    this.client = createPrismaClient(url, 5);
  }

  inShop<T>(shopId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.client.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.shop_id', ${shopId}, true)`;
        return work(tx);
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
