import { createHash } from 'node:crypto';
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { from, lastValueFrom, type Observable } from 'rxjs';
import type { Prisma } from '@tailor/database';
import { DatabaseService } from '../database/database.service.js';
import { IDEMPOTENT_KEY } from './decorators.js';
import { AppError } from './errors.js';

/**
 * Makes create requests safe to repeat (TSD "Idempotency-Key").
 *
 * The key row is inserted in the same transaction as the change itself:
 * - A repeat after success finds the row and gets the first answer.
 * - A repeat while the first request is still running waits on the row lock,
 *   then gets the first answer.
 * - If the first request fails, its row is rolled back and a repeat runs again.
 * - The same key with a different request is refused.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.reflector.get<boolean>(IDEMPOTENT_KEY, context.getHandler())) return next.handle();

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const principal = req.principal;
    if (principal?.kind !== 'shop') return next.handle();

    // The contract already requires the header, so it is present here.
    const key = req.header('idempotency-key')!;
    // Never replay a response saved under a different set of permissions.
    // Keep the same caller/key so a scope change cannot repeat a mutation.
    const access = JSON.stringify([
      [...principal.permissions].sort(),
      [...(principal.client?.scopes ?? [])].sort(),
      principal.allBranches,
      [...principal.branchIds].sort(),
    ]);
    const requestHash = createHash('sha256').update(hashRequest(req)).update(access).digest('hex');

    return from(
      (async () => {
        const tx = this.db.tx;
        const inserted = await tx.$executeRaw`
          INSERT INTO idempotency_keys (shop_id, caller, key, request_hash, response_status)
          VALUES (${principal.shopId}::uuid, ${principal.userId}, ${key}, ${requestHash}, 0)
          ON CONFLICT DO NOTHING`;

        if (inserted === 0) {
          const previous = await tx.idempotencyKey.findUniqueOrThrow({
            where: {
              shopId_caller_key: { shopId: principal.shopId, caller: principal.userId, key },
            },
          });
          if (previous.requestHash !== requestHash) throw new AppError('IDEMPOTENCY_KEY_REUSED');
          res.status(previous.responseStatus);
          res.setHeader('Idempotent-Replayed', 'true');
          return previous.responseBody;
        }

        // The status the route answers with: its @HttpCode, or Nest's default.
        const status =
          this.reflector.get<number | undefined>(HTTP_CODE_METADATA, context.getHandler()) ??
          (req.method === 'POST' ? 201 : 200);
        const body = await lastValueFrom(next.handle(), { defaultValue: undefined });
        await tx.idempotencyKey.update({
          where: { shopId_caller_key: { shopId: principal.shopId, caller: principal.userId, key } },
          data: {
            responseStatus: status,
            responseBody: (body ?? undefined) as Prisma.InputJsonValue | undefined,
          },
        });
        return body;
      })(),
    );
  }
}

/** Method, path and body. For uploads, the file bytes count as part of the body. */
function hashRequest(req: Request): string {
  const hash = createHash('sha256')
    .update(`${req.method} ${req.path}\n`)
    .update(JSON.stringify(req.body ?? {}));
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  for (const file of files) hash.update(file.buffer);
  return hash.digest('hex');
}
