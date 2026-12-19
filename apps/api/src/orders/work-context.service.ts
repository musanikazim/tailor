import { Injectable } from '@nestjs/common';
import type { WorkflowStage } from '@tailor/database';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import {
  shopToday,
  userIdsOf,
  workflowSetup,
  type PieceRow,
  type WorkContext,
} from './work-view.js';

/** Loads the shop-wide facts needed to show pieces (see WorkContext). */
@Injectable()
export class WorkContextService {
  constructor(private readonly db: DatabaseService) {}

  /** The shop's stages: built-in ones first by their fixed order, added ones by sortOrder. */
  stages(): Promise<WorkflowStage[]> {
    return this.db.tx.workflowStage.findMany({
      orderBy: [{ builtIn: 'desc' }, { sortOrder: 'asc' }],
    });
  }

  async build(principal: ShopPrincipal, userIds: Iterable<string> = []): Promise<WorkContext> {
    const [stages, shop] = await Promise.all([
      this.stages(),
      this.db.tx.shop.findUniqueOrThrow({
        where: { id: this.db.shopId },
        select: { timezone: true },
      }),
    ]);
    const ids = [...new Set(userIds)];
    const users = ids.length
      ? await this.db.tx.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, displayName: true },
        })
      : [];
    return {
      principal,
      stages,
      setup: workflowSetup(stages),
      today: shopToday(shop.timezone),
      timezone: shop.timezone,
      names: new Map(users.map((u) => [u.id, u.displayName])),
    };
  }

  /** Context for showing these pieces, with the names they refer to. */
  forPieces(principal: ShopPrincipal, pieces: PieceRow[]): Promise<WorkContext> {
    return this.build(principal, userIdsOf(pieces));
  }
}
