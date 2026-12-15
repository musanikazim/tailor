import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { DatabaseService } from '../database/database.service.js';

/**
 * Runs each request of a signed-in shop user inside one database transaction
 * limited to that user's shop (TSD: "Each request opens a transaction and sets
 * app.shop_id for that transaction only"). If the handler fails, every change
 * it made is rolled back.
 */
@Injectable()
export class ShopTransactionInterceptor implements NestInterceptor {
  constructor(private readonly db: DatabaseService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const principal = context.switchToHttp().getRequest<Request>().principal;
    if (principal?.kind !== 'shop') return next.handle();

    return from(
      this.db.inShop(principal.shopId, () =>
        lastValueFrom(next.handle(), { defaultValue: undefined }),
      ),
    );
  }
}
