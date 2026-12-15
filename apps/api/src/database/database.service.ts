import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, type Prisma, type PrismaClient } from '@tailor/database';
import { APP_CONFIG, type AppConfig } from '../config.js';

export type Tx = Prisma.TransactionClient;

interface ShopScope {
  shopId: string;
  tx: Tx;
}

/**
 * Database access with shop separation.
 *
 * Shop data is read and written only inside a transaction that has
 * app.shop_id set for that shop (see inShop). PostgreSQL row-level security
 * then hides every row of every other shop, even if a query forgets a filter.
 *
 * Every shop request runs inside one such transaction, opened by
 * ShopTransactionInterceptor. Services reach it through `this.db.tx`.
 *
 * The platform client uses a separate database role that can see shops but
 * no shop data. Only the Platform module and sign-in use it.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  /** Restricted application role. Row security applies. */
  private readonly app: PrismaClient;
  /** Platform Admin role. Sees the shops table and platform tables only. */
  readonly platform: PrismaClient;

  private readonly scope = new AsyncLocalStorage<ShopScope>();

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.app = createPrismaClient(config.databaseUrl, config.databasePoolSize);
    this.platform = createPrismaClient(config.platformDatabaseUrl, 3);
  }

  /**
   * Runs work in a transaction limited to one shop. If the caller is already
   * inside a transaction for the same shop, that transaction is reused, so
   * nested service calls stay atomic.
   */
  async inShop<T>(shopId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    const current = this.scope.getStore();
    if (current) {
      if (current.shopId !== shopId) {
        throw new Error('A transaction for another shop is already open');
      }
      return work(current.tx);
    }

    return this.app.$transaction(
      async (tx) => {
        // The third argument (true) limits the setting to this transaction.
        await tx.$executeRaw`SELECT set_config('app.shop_id', ${shopId}, true)`;
        return this.scope.run({ shopId, tx }, () => work(tx));
      },
      { maxWait: 5_000, timeout: 15_000 },
    );
  }

  /** The open shop transaction of the current request. */
  get tx(): Tx {
    const current = this.scope.getStore();
    if (!current) {
      throw new Error('No shop transaction is open. Call inShop or use a shop route.');
    }
    return current.tx;
  }

  /** The shop of the open transaction. */
  get shopId(): string {
    return this.scope.getStore()?.shopId ?? '';
  }

  /**
   * Finds a shop by its sign-in code before any shop is selected. Uses a
   * database function that returns only the ID and status.
   */
  async findShopForSignIn(
    code: string,
  ): Promise<{ id: string; status: 'active' | 'blocked' } | null> {
    const rows = await this.app.$queryRaw<{ id: string; status: 'active' | 'blocked' }[]>`
      SELECT id, status FROM shop_for_sign_in(${code})`;
    return rows[0] ?? null;
  }

  /**
   * Finds the shop of an API client from its public ID, before any shop is
   * chosen. Uses a database function that returns only the two IDs.
   */
  async lookupApiClient(publicId: string): Promise<{ shopId: string; id: string }[]> {
    const rows = await this.app.$queryRaw<{ shop_id: string; id: string }[]>`
      SELECT shop_id, id FROM api_client_lookup(${publicId})`;
    return rows.map((r) => ({ shopId: r.shop_id, id: r.id }));
  }

  /** Readiness check: both roles can reach the database. */
  async ping(): Promise<void> {
    await this.app.$queryRaw`SELECT 1`;
    await this.platform.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.app.$disconnect(), this.platform.$disconnect()]);
  }
}
