import { Injectable } from '@nestjs/common';
import type { OrderCopy, OrderLineInput, OrderView, OrderWorkView } from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import { alteredValues, copyValues, formatMoney, type FormVersionDefinition } from '@tailor/rules';
import { AppError, type FieldError } from '../common/errors.js';
import { DatabaseService } from '../database/database.service.js';
import { paisa } from './format.js';
import { OrdersService, type Actor } from './orders.service.js';

/**
 * Copying a previous order into a new draft (ORD-8 to ORD-10, TSD "New
 * order"). The old order is only read. Each copied line remembers where its
 * values came from until a person confirms them; submit refuses unchecked
 * lines. The matching of fields lives in packages/rules (copyValues).
 */
@Injectable()
export class CopyService {
  constructor(
    private readonly db: DatabaseService,
    private readonly orders: OrdersService,
  ) {}

  async copy(sourceId: string, input: OrderCopy, actor: Actor): Promise<OrderView | OrderWorkView> {
    // Any order of the shop may be copied: customers and their measurements are
    // shared by all branches (CUS-7). Amounts are copied only from orders of the
    // user's own branches.
    const source = await this.db.tx.order.findFirst({
      where: { id: sourceId, deletedAt: null, status: { not: 'draft' } },
      include: {
        lines: {
          orderBy: { position: 'asc' },
          include: {
            formVersion: true,
            pieces: { include: { alterations: { orderBy: { createdAt: 'asc' } } } },
          },
        },
      },
    });
    if (!source) throw new AppError('NOT_FOUND');
    const { principal } = actor;
    const ownBranch = principal.allBranches || principal.branchIds.includes(source.branchId);

    const picks: { lineId: string; formId?: string }[] =
      input.lines ?? source.lines.map((l) => ({ lineId: l.id }));
    const errors: FieldError[] = [];
    if (new Set(picks.map((p) => p.lineId)).size !== picks.length) {
      errors.push({ field: 'lines', message: 'REPEATED' });
    }

    // The latest published version of every form the copy goes to.
    const formIds = picks.map(
      (p) => p.formId ?? source.lines.find((l) => l.id === p.lineId)?.formVersion.formId ?? '',
    );
    const forms = await this.db.tx.form.findMany({
      where: { id: { in: formIds.filter(Boolean) }, active: true },
      include: { versions: { orderBy: { versionNo: 'desc' }, take: 1 } },
    });
    const links = await this.fieldLinks();

    const lines: OrderLineInput[] = [];
    const copied = new Map<string, Prisma.InputJsonValue>();
    picks.forEach((pick, i) => {
      const line = source.lines.find((l) => l.id === pick.lineId);
      if (!line) {
        errors.push({ field: `lines/${i}/lineId`, message: 'NOT_FOUND' });
        return;
      }
      const target = forms.find((f) => f.id === formIds[i])?.versions[0];
      if (!target) {
        errors.push({ field: `lines/${i}/formId`, message: 'NOT_USABLE' });
        return;
      }
      const definition = target.definition as unknown as FormVersionDefinition;
      const sameForm = target.formId === line.formVersion.formId;
      const original = {
        ...(line.measurements as Record<string, unknown>),
        ...(line.choices as Record<string, unknown>),
      };
      const altered = alteredValues(
        original,
        line.pieces
          .flatMap((p) => p.alterations)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((a) => a.changes as Record<string, unknown>),
      );
      const originalValues = copyValues(original, definition, sameForm, links);
      const alteredFit = altered ? copyValues(altered, definition, sameForm, links) : null;

      lines.push({
        formVersionId: target.id,
        quantity: line.quantity,
        // A charge for another garment, or from another branch, is not carried over.
        chargePerPiece: sameForm && ownBranch ? formatMoney(paisa(line.chargePerPiece)) : '0',
        // Altered measurements are offered first (ORD-10).
        values: alteredFit ?? originalValues,
        instructions: line.instructions,
        copiedFromLineId: line.id,
      });
      copied.set(line.id, {
        fromLineId: line.id,
        fromOrderId: source.id,
        fromReceiptNo: source.receiptNo,
        originalValues,
        alteredValues: alteredFit,
      } as Prisma.InputJsonValue);
    });
    if (errors.length) throw AppError.validation(errors);

    return this.orders.createDraft(
      { branchId: input.branchId, customerId: source.customerId, lines },
      actor,
      copied,
      source.id,
    );
  }

  /** Field links of the shop as pairs of field keys (FRM-9). */
  private async fieldLinks(): Promise<[string, string][]> {
    const rows = await this.db.tx.fieldLink.findMany({
      select: { field: { select: { key: true } }, compatibleField: { select: { key: true } } },
    });
    return rows.map((r) => [r.field.key, r.compatibleField.key]);
  }
}
