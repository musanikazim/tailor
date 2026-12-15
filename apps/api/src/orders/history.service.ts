import { Injectable } from '@nestjs/common';
import type { FormValues, HistoryOrder } from '@tailor/contract';
import { alteredValues } from '@tailor/rules';
import { AppError } from '../common/errors.js';
import { pageArgs, toPage, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { dateText, lineValues } from './format.js';

/**
 * A customer's history (CUS-6, CUS-7): every submitted order in every branch,
 * newest first, with the field labels of the form version each order was
 * taken on, the alterations, and no amounts. Customers and measurements are
 * shared by all branches; amounts and the order itself stay with the branch.
 */
@Injectable()
export class HistoryService {
  constructor(private readonly db: DatabaseService) {}

  async history(principal: ShopPrincipal, customerId: string, query: PageQuery) {
    const customer = await this.db.tx.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new AppError('NOT_FOUND');
    const page = pageArgs(query, 'desc');
    const rows = await this.db.tx.order.findMany({
      ...page,
      where: { AND: [page.where, { customerId, deletedAt: null, status: { not: 'draft' } }] },
      include: {
        branch: { select: { id: true, name: true } },
        lines: {
          orderBy: { position: 'asc' },
          include: {
            formVersion: true,
            pieces: {
              orderBy: { pieceNo: 'asc' },
              include: { alterations: { orderBy: { createdAt: 'asc' } } },
            },
          },
        },
      },
    });
    return toPage(rows, query, (order): HistoryOrder => {
      return {
        id: order.id,
        receiptNo: order.receiptNo,
        branch: order.branch,
        status: order.status,
        bookedAt: order.bookedAt?.toISOString() ?? null,
        trialDate: dateText(order.trialDate),
        deliveryDate: dateText(order.deliveryDate),
        canOpen: principal.allBranches || principal.branchIds.includes(order.branchId),
        lines: order.lines.map((line) => {
          const values = lineValues(line);
          const alterations = line.pieces.flatMap((piece) =>
            piece.alterations.map((a) => ({
              id: a.id,
              pieceNo: piece.pieceNo,
              requestText: a.requestText,
              changes: a.changes as FormValues,
              createdAt: a.createdAt.toISOString(),
            })),
          );
          alterations.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          return {
            id: line.id,
            form: {
              formId: line.formVersion.formId,
              versionId: line.formVersion.id,
              versionNo: line.formVersion.versionNo,
              nameEn: line.formVersion.nameEn,
              nameUr: line.formVersion.nameUr,
            },
            definition: line.formVersion.definition as Record<string, unknown>,
            quantity: line.quantity,
            values,
            alteredValues: alteredValues(
              values,
              alterations.map((a) => a.changes),
            ) as FormValues | null,
            alterations,
          };
        }),
      };
    });
  }
}
