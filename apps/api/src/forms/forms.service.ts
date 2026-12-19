import { Injectable } from '@nestjs/common';
import type { Form, FormCreate, FormLayout, FormUpdate, FormVersion } from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import {
  parseMoney,
  formatMoney,
  buildVersion,
  FormLayoutError,
  type FormVersionDefinition,
} from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { FieldsService } from './fields.service.js';

/** The latest published version comes with every form. */
const FORM_INCLUDE = {
  versions: { orderBy: { versionNo: 'desc' }, take: 1 },
} satisfies Prisma.FormInclude;
type FormRow = Prisma.FormGetPayload<{ include: typeof FORM_INCLUDE }>;
type VersionRow = Prisma.FormVersionGetPayload<object>;

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

const EMPTY_LAYOUT: FormLayout = { groups: [] };

/**
 * Garment forms (FRM-1, FRM-5, FRM-10). The builder edits a draft layout.
 * Publishing turns it into a new version that is never changed again, so
 * orders keep the labels and fields they were taken with.
 */
@Injectable()
export class FormsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly fields: FieldsService,
  ) {}

  /** With usable, only forms offered in New order: switched on and published. */
  async list(
    query: PageQuery & { usable?: boolean | string },
    principal: ShopPrincipal,
  ): Promise<Page<Form>> {
    const page = pageArgs(query);
    const usable = query.usable === true || query.usable === 'true';
    const rows = await this.db.tx.form.findMany({
      ...page,
      where: { AND: [page.where, usable ? { active: true, versions: { some: {} } } : {}] },
      include: FORM_INCLUDE,
    });
    const may = principal.permissions;
    const pricing =
      !principal.starterKeys?.includes('tailor') &&
      (may.has('forms.manage') ||
        may.has('orders.edit.charges') ||
        (may.has('orders.create') && may.has('payments.view')));
    return toPage(rows, query, (row) => ({
      ...toForm(row),
      ...(pricing && row.defaultCharge !== null
        ? { defaultCharge: formatMoney(row.defaultCharge) }
        : {}),
    }));
  }

  async setCharge(
    id: string,
    input: { version: number; defaultCharge: string | null },
    actor: Actor,
  ) {
    if (actor.principal.starterKeys?.includes('tailor')) throw new AppError('PERMISSION_DENIED');
    const form = await this.find(id);
    const amount = input.defaultCharge === null ? null : parseMoney(input.defaultCharge);
    if (input.defaultCharge !== null && amount === null)
      throw AppError.validation([{ field: 'defaultCharge', message: 'INVALID' }]);
    const changed = await this.db.tx.form.updateMany({
      where: { id, version: input.version },
      data: { defaultCharge: amount, version: { increment: 1 } },
    });
    if (!changed.count) throw new AppError('VERSION_CONFLICT');
    if (amount !== null) {
      // Lock and version only drafts. A concurrent submit must either finish first or reload.
      const drafts = await this.db.tx.$queryRaw<{ id: string }[]>`SELECT o.id FROM orders o
        WHERE o.shop_id=${this.db.shopId}::uuid AND o.status='draft' AND o.deleted_at IS NULL AND EXISTS (
          SELECT 1 FROM order_lines l JOIN form_versions v ON v.shop_id=l.shop_id AND v.id=l.form_version_id
          WHERE l.shop_id=o.shop_id AND l.order_id=o.id AND v.form_id=${id}::uuid)
        ORDER BY o.id FOR UPDATE`;
      if (drafts.length) {
        const ids = drafts.map((d) => d.id);
        await this.db.tx.orderLine.updateMany({
          where: { orderId: { in: ids }, formVersion: { formId: id } },
          data: { chargePerPiece: formatMoney(amount) },
        });
        await this.db.tx.order.updateMany({
          where: { id: { in: ids } },
          data: { version: { increment: 1 } },
        });
      }
    }
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'form.updated',
      record: 'form',
      recordId: id,
      oldValue: {
        name: form.nameEn,
        amount: form.defaultCharge === null ? null : formatMoney(form.defaultCharge),
      },
      newValue: { name: form.nameEn, amount: amount === null ? null : formatMoney(amount) },
      requestId: actor.requestId,
    });
    return {
      ...(await this.get(id)),
      ...(amount === null ? {} : { defaultCharge: formatMoney(amount) }),
    };
  }

  async get(id: string): Promise<Form> {
    return toForm(await this.find(id));
  }

  async create(input: FormCreate, actor: Actor): Promise<Form> {
    await this.assertNameFree(input.nameEn);
    let layout = input.layout ?? EMPTY_LAYOUT;
    if (input.copyFromId)
      layout = (await this.find(input.copyFromId)).layout as unknown as FormLayout;
    await this.checkLayout(layout);

    const form = await this.db.tx.form.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        shopId: this.db.shopId,
        nameEn: input.nameEn.trim(),
        nameUr: blankToNull(input.nameUr),
        layout: layout as unknown as Prisma.InputJsonValue,
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'form.created',
      record: 'form',
      recordId: form.id,
      newValue: { name: form.nameEn, copiedFrom: input.copyFromId ?? null },
      requestId: actor.requestId,
    });
    return this.get(form.id);
  }

  async update(id: string, input: FormUpdate, actor: Actor): Promise<Form> {
    const existing = await this.find(id);
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');
    if (input.nameEn !== undefined && input.nameEn.trim() !== existing.nameEn)
      await this.assertNameFree(input.nameEn);
    if (input.layout) await this.checkLayout(input.layout);

    await this.db.tx.form.update({
      where: { id },
      data: {
        nameEn: input.nameEn?.trim(),
        nameUr: input.nameUr === undefined ? undefined : blankToNull(input.nameUr),
        active: input.active,
        layout: input.layout as unknown as Prisma.InputJsonValue | undefined,
        version: { increment: 1 },
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'form.updated',
      record: 'form',
      recordId: id,
      newValue: { changed: Object.keys(input).filter((k) => k !== 'version') },
      requestId: actor.requestId,
    });
    return this.get(id);
  }

  /** Publishes the draft layout as the next version (FRM-1, FRM-10). */
  async publish(id: string, formVersion: number, actor: Actor): Promise<FormVersion> {
    const form = await this.find(id);
    if (form.version !== formVersion) throw new AppError('VERSION_CONFLICT');

    let definition: FormVersionDefinition;
    try {
      definition = buildVersion(
        form.layout as unknown as FormLayout,
        await this.fields.definitions(),
      );
    } catch (error) {
      if (error instanceof FormLayoutError)
        throw AppError.validation([{ field: 'layout', message: error.message }]);
      throw error;
    }

    const versionNo = (form.versions[0]?.versionNo ?? 0) + 1;
    const version = await this.db.tx.formVersion.create({
      data: {
        shopId: this.db.shopId,
        formId: id,
        versionNo,
        nameEn: form.nameEn,
        nameUr: form.nameUr,
        definition: definition as unknown as Prisma.InputJsonValue,
        layout: form.layout as Prisma.InputJsonValue,
        publishedById: actor.principal.userId,
      },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'form.published',
      record: 'form',
      recordId: id,
      newValue: { name: form.nameEn, versionNo },
      requestId: actor.requestId,
    });
    return toVersion(version);
  }

  async getVersion(id: string): Promise<FormVersion> {
    const version = await this.db.tx.formVersion.findUnique({ where: { id } });
    if (!version) throw new AppError('NOT_FOUND');
    return toVersion(version);
  }

  private async find(id: string): Promise<FormRow> {
    const row = await this.db.tx.form.findUnique({ where: { id }, include: FORM_INCLUDE });
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  }

  private async assertNameFree(name: string): Promise<void> {
    const taken = await this.db.tx.form.findUnique({
      where: { shopId_nameEn: { shopId: this.db.shopId, nameEn: name.trim() } },
    });
    if (taken)
      throw new AppError('ALREADY_EXISTS', undefined, [{ field: 'nameEn', message: 'TAKEN' }]);
  }

  /** A draft may only use fields from the library, each once. Hidden fields are refused at publish. */
  private async checkLayout(layout: FormLayout): Promise<void> {
    const keys = layout.groups.flatMap((g) => g.fields.map((f) => f.key));
    const repeated = keys.find((k, i) => keys.indexOf(k) !== i);
    if (repeated)
      throw AppError.validation([{ field: 'layout', message: `REPEATED_FIELD: ${repeated}` }]);
    const known = new Set(
      (
        await this.db.tx.field.findMany({ where: { key: { in: keys } }, select: { key: true } })
      ).map((f) => f.key),
    );
    const unknown = keys.find((k) => !known.has(k));
    if (unknown)
      throw AppError.validation([{ field: 'layout', message: `UNKNOWN_FIELD: ${unknown}` }]);
  }
}

function toVersion(row: VersionRow): FormVersion {
  return {
    id: row.id,
    formId: row.formId,
    versionNo: row.versionNo,
    nameEn: row.nameEn,
    nameUr: row.nameUr,
    definition: row.definition as unknown as FormVersion['definition'],
    publishedAt: row.publishedAt.toISOString(),
    publishedBy: row.publishedById,
  };
}

function toForm(row: FormRow): Form {
  const latest = row.versions[0];
  return {
    id: row.id,
    nameEn: row.nameEn,
    nameUr: row.nameUr,
    active: row.active,
    layout: row.layout as unknown as FormLayout,
    published: latest ? toVersion(latest) : null,
    // Names are part of a version too, so a rename also needs publishing.
    hasDraftChanges:
      !latest ||
      JSON.stringify(latest.layout) !== JSON.stringify(row.layout) ||
      latest.nameEn !== row.nameEn ||
      latest.nameUr !== row.nameUr,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}

function blankToNull(value: string | null | undefined): string | null {
  return value && value.trim() ? value.trim() : null;
}
