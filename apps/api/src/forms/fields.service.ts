import { Injectable } from '@nestjs/common';
import type { Field, FieldCreate, FieldUpdate } from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import type { FieldDefinition, FieldOption, FieldType } from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError, type FieldError } from '../common/errors.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';

const FIELD_INCLUDE = {
  links: { select: { compatibleFieldId: true } },
} satisfies Prisma.FieldInclude;
type FieldRow = Prisma.FieldGetPayload<{ include: typeof FIELD_INCLUDE }>;

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

const CHOICE_TYPES: FieldType[] = ['single_choice', 'multiple_choice'];
const LIMIT_TYPES: FieldType[] = ['measurement', 'number'];

/**
 * The field library (FRM-2, FRM-3, FRM-8, FRM-9, FRM-11). A field's key and
 * type never change, and fields are hidden rather than erased, because
 * published versions and saved values refer to them by key.
 */
@Injectable()
export class FieldsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(query: PageQuery): Promise<Page<Field>> {
    const page = pageArgs(query);
    const rows = await this.db.tx.field.findMany({ ...page, include: FIELD_INCLUDE });
    return toPage(rows, query, toField);
  }

  async create(input: FieldCreate, actor: Actor): Promise<Field> {
    const settings = checkSettings(input.type, input);
    const taken = await this.db.tx.field.findUnique({
      where: { shopId_key: { shopId: this.db.shopId, key: input.key } },
    });
    if (taken)
      throw new AppError('ALREADY_EXISTS', undefined, [{ field: 'key', message: 'TAKEN' }]);

    const field = await this.db.tx.field.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        shopId: this.db.shopId,
        key: input.key,
        type: input.type,
        labelEn: input.labelEn!.trim(),
        labelUr: blankToNull(input.labelUr),
        ...settings,
      },
    });
    if (input.compatibleFieldIds) await this.setLinks(field.id, input.compatibleFieldIds);
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'field.created',
      record: 'field',
      recordId: field.id,
      newValue: { key: field.key, type: field.type },
      requestId: actor.requestId,
    });
    return toField(await this.find(field.id));
  }

  async update(id: string, input: FieldUpdate, actor: Actor): Promise<Field> {
    const existing = await this.find(id);
    if (existing.version !== input.version) throw new AppError('VERSION_CONFLICT');
    // Missing settings keep their current value.
    const merged = {
      unit: input.unit === undefined ? existing.unit : input.unit,
      basis: input.basis === undefined ? existing.basis : input.basis,
      min: input.min === undefined ? (existing.min?.toString() ?? null) : input.min,
      max: input.max === undefined ? (existing.max?.toString() ?? null) : input.max,
      options: input.options ?? (existing.options as unknown as FieldOption[]),
    };
    const settings = checkSettings(existing.type, merged);

    await this.db.tx.field.update({
      where: { id },
      data: {
        labelEn: input.labelEn?.trim(),
        labelUr: input.labelUr === undefined ? undefined : blankToNull(input.labelUr),
        ...settings,
        hidden: input.hidden,
        version: { increment: 1 },
      },
    });
    if (input.compatibleFieldIds) await this.setLinks(id, input.compatibleFieldIds);
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'field.updated',
      record: 'field',
      recordId: id,
      newValue: { key: existing.key, changed: Object.keys(input).filter((k) => k !== 'version') },
      requestId: actor.requestId,
    });
    return toField(await this.find(id));
  }

  /** Every field, as plain definitions for building a form version. */
  async definitions(): Promise<FieldDefinition[]> {
    const rows = await this.db.tx.field.findMany();
    return rows.map(toDefinition);
  }

  /** Replaces a field's links. Links are stored both ways, so either side finds the other (FRM-9). */
  private async setLinks(id: string, compatibleIds: string[]): Promise<void> {
    const ids = [...new Set(compatibleIds)];
    if (ids.includes(id))
      throw AppError.validation([{ field: 'compatibleFieldIds', message: 'SELF_LINK' }]);
    const found = await this.db.tx.field.count({ where: { id: { in: ids } } });
    if (found !== ids.length)
      throw AppError.validation([{ field: 'compatibleFieldIds', message: 'UNKNOWN_FIELD' }]);
    await this.db.tx.fieldLink.deleteMany({
      where: { OR: [{ fieldId: id }, { compatibleFieldId: id }] },
    });
    const shopId = this.db.shopId;
    await this.db.tx.fieldLink.createMany({
      data: ids.flatMap((other) => [
        { shopId, fieldId: id, compatibleFieldId: other },
        { shopId, fieldId: other, compatibleFieldId: id },
      ]),
    });
  }

  private async find(id: string): Promise<FieldRow> {
    const row = await this.db.tx.field.findUnique({ where: { id }, include: FIELD_INCLUDE });
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  }
}

interface SettingsInput {
  unit?: 'inch' | 'cm' | null;
  basis?: 'body' | 'finished' | null;
  min?: string | null;
  max?: string | null;
  options?: FieldOption[];
}

/** Checks the settings that depend on the field type and returns what to save. */
function checkSettings(type: FieldType, input: SettingsInput) {
  const errors: FieldError[] = [];
  const isMeasurement = type === 'measurement';
  const hasLimits = LIMIT_TYPES.includes(type);
  const isChoice = CHOICE_TYPES.includes(type);
  const options = input.options ?? [];

  if (!isMeasurement && (input.unit || input.basis))
    errors.push({ field: 'unit', message: 'ONLY_FOR_MEASUREMENTS' });
  if (!hasLimits && (input.min || input.max))
    errors.push({ field: 'min', message: 'NOT_FOR_THIS_TYPE' });
  if (input.min && input.max && Number(input.min) > Number(input.max))
    errors.push({ field: 'min', message: 'ABOVE_MAX' });
  if (isChoice && options.length < 2) errors.push({ field: 'options', message: 'TOO_FEW' });
  if (!isChoice && options.length > 0)
    errors.push({ field: 'options', message: 'NOT_FOR_THIS_TYPE' });
  if (new Set(options.map((o) => o.key)).size !== options.length)
    errors.push({ field: 'options', message: 'REPEATED_KEY' });
  if (errors.length) throw AppError.validation(errors);

  return {
    // A measurement always has a unit for its limits and a basis (FRM-8).
    unit: isMeasurement ? (input.unit ?? 'inch') : null,
    basis: isMeasurement ? (input.basis ?? 'body') : null,
    min: hasLimits ? (input.min ?? null) : null,
    max: hasLimits ? (input.max ?? null) : null,
    options: options.map((o) => ({
      key: o.key,
      labelEn: o.labelEn.trim(),
      labelUr: blankToNull(o.labelUr),
    })) as unknown as Prisma.InputJsonValue,
  };
}

function toDefinition(row: Prisma.FieldGetPayload<object>): FieldDefinition {
  return {
    key: row.key,
    type: row.type,
    labelEn: row.labelEn,
    labelUr: row.labelUr,
    unit: row.unit,
    basis: row.basis,
    min: row.min?.toString() ?? null,
    max: row.max?.toString() ?? null,
    options: row.options as unknown as FieldOption[],
    hidden: row.hidden,
  };
}

function toField(row: FieldRow): Field {
  return {
    id: row.id,
    ...toDefinition(row),
    hidden: row.hidden,
    compatibleFieldIds: row.links.map((l) => l.compatibleFieldId),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}

function blankToNull(value: string | null | undefined): string | null {
  return value && value.trim() ? value.trim() : null;
}
