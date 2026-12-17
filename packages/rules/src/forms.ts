/**
 * Measurement forms (FRM-1 to FRM-11).
 *
 * Fields live in a shop-wide library and are referred to by a permanent key.
 * A form's layout lists field keys in groups. Publishing copies the full
 * definition of every field into the new version, so orders taken on that
 * version keep their labels even after the library changes (FRM-10).
 */
import type { Language } from './language.js';
import { checkLimits, parseMeasurement, type MeasurementUnit } from './measurement.js';

export const FIELD_TYPES = [
  'measurement',
  'number',
  'text',
  'single_choice',
  'multiple_choice',
  'yes_no',
  'note',
  'image',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Body measurement, or a measurement of the finished garment (FRM-8). */
export type MeasurementBasis = 'body' | 'finished';

export interface FieldOption {
  key: string;
  labelEn: string;
  labelUr: string | null;
}

export interface FieldDefinition {
  key: string;
  type: FieldType;
  labelEn: string;
  labelUr: string | null;
  /** Measurements only: the unit the limits are written in. */
  unit: MeasurementUnit | null;
  basis: MeasurementBasis | null;
  /** Measurements and numbers: values outside give a warning (FRM-7). */
  min: string | null;
  max: string | null;
  /** Choice fields only. */
  options: FieldOption[];
  /** Hidden fields cannot be added to new versions but stay on old ones (FRM-11). */
  hidden?: boolean;
}

export interface LayoutField {
  key: string;
  required: boolean;
}

export interface LayoutGroup {
  titleEn: string;
  titleUr: string | null;
  fields: LayoutField[];
}

/** What the builder edits: groups of field keys. */
export interface FormLayout {
  groups: LayoutGroup[];
}

/** A published, unchangeable version: groups of full field definitions. */
export interface FormVersionDefinition {
  groups: {
    titleEn: string;
    titleUr: string | null;
    fields: (Omit<FieldDefinition, 'hidden'> & { required: boolean })[];
  }[];
}

/** Field keys: lower case letters, digits and underscores, starting with a letter. */
export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{1,49}$/;

/** Urdu label when there is one, else English (FRM-4). */
export function fieldLabel(
  field: { labelEn: string; labelUr: string | null },
  language: Language,
): string {
  return language === 'ur' && field.labelUr ? field.labelUr : field.labelEn;
}

export class FormLayoutError extends Error {
  constructor(
    readonly code: 'EMPTY' | 'UNKNOWN_FIELD' | 'HIDDEN_FIELD' | 'REPEATED_FIELD',
    readonly key?: string,
  ) {
    super(key ? `${code}: ${key}` : code);
  }
}

/** Builds the definition saved with a new version. Throws FormLayoutError when the layout is not usable. */
export function buildVersion(
  layout: FormLayout,
  library: FieldDefinition[],
): FormVersionDefinition {
  const byKey = new Map(library.map((f) => [f.key, f]));
  const seen = new Set<string>();
  const groups = layout.groups.map((group) => ({
    titleEn: group.titleEn,
    titleUr: group.titleUr,
    fields: group.fields.map(({ key, required }) => {
      const field = byKey.get(key);
      if (!field) throw new FormLayoutError('UNKNOWN_FIELD', key);
      if (field.hidden) throw new FormLayoutError('HIDDEN_FIELD', key);
      if (seen.has(key)) throw new FormLayoutError('REPEATED_FIELD', key);
      seen.add(key);
      // A deep copy: later edits to the library must not reach this version.
      const copy = JSON.parse(JSON.stringify(field)) as FieldDefinition;
      const { hidden: _hidden, ...definition } = copy;
      return { ...definition, required };
    }),
  }));
  if (seen.size === 0) throw new FormLayoutError('EMPTY');
  return { groups };
}

export type FieldValue = { value: string; unit: MeasurementUnit } | string | string[] | boolean;

export type ValueErrorCode =
  | 'REQUIRED'
  | 'INVALID'
  | 'UNKNOWN_OPTION'
  | 'NOT_A_NUMBER'
  | 'NOT_QUARTER_STEP'
  | 'TOO_MANY_DECIMALS'
  | 'OUT_OF_RANGE';

export interface FormCheck {
  /** Values ready to save, by field key. Empty fields are left out. */
  values: Record<string, FieldValue>;
  /** Refuse the submission. */
  errors: { key: string; code: ValueErrorCode }[];
  /** Ask staff to confirm (FRM-7). */
  warnings: { key: string; code: 'BELOW_MIN' | 'ABOVE_MAX' }[];
}

/**
 * Checks values filled in against a published version (FRM-3, FRM-5 to FRM-7).
 * Unknown keys are dropped. A required field left empty is an error.
 */
export function checkFormValues(
  version: FormVersionDefinition,
  input: Record<string, unknown>,
): FormCheck {
  const result: FormCheck = { values: {}, errors: [], warnings: [] };
  for (const field of version.groups.flatMap((g) => g.fields)) {
    const raw = input[field.key];
    if (isEmpty(raw)) {
      if (field.required) result.errors.push({ key: field.key, code: 'REQUIRED' });
      continue;
    }
    const checked = checkValue(field, raw);
    if ('error' in checked) {
      result.errors.push({ key: field.key, code: checked.error });
      continue;
    }
    result.values[field.key] = checked.value;
    if (checked.warning) result.warnings.push({ key: field.key, code: checked.warning });
  }
  return result;
}

function isEmpty(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  if (typeof raw === 'string') return raw.trim() === '';
  if (Array.isArray(raw)) return raw.length === 0;
  if (typeof raw === 'object' && 'value' in raw) return isEmpty((raw as { value: unknown }).value);
  return false;
}

type Checked =
  { value: FieldValue; warning?: 'BELOW_MIN' | 'ABOVE_MAX' } | { error: ValueErrorCode };

function checkValue(
  field: FormVersionDefinition['groups'][number]['fields'][number],
  raw: unknown,
): Checked {
  switch (field.type) {
    case 'measurement': {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return { error: 'INVALID' };
      const { value, unit } = raw as { value: unknown; unit: unknown };
      if (typeof value !== 'string' || (unit !== 'inch' && unit !== 'cm'))
        return { error: 'INVALID' };
      const parsed = parseMeasurement(value, unit);
      if (!parsed.ok) return { error: parsed.error };
      const warning = checkLimits(parsed.value, unit, field) ?? undefined;
      return { value: { value: parsed.value, unit }, warning };
    }
    case 'number': {
      if (typeof raw !== 'string' || !/^\d+(\.\d{1,2})?$/.test(raw.trim()))
        return { error: 'INVALID' };
      const value = raw.trim();
      const n = Number(value);
      const warning =
        field.min !== null && n < Number(field.min)
          ? 'BELOW_MIN'
          : field.max !== null && n > Number(field.max)
            ? 'ABOVE_MAX'
            : undefined;
      return { value, warning };
    }
    case 'image':
      return typeof raw === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(raw)
        ? { value: raw.toLowerCase() }
        : { error: 'INVALID' };
    case 'text':
    case 'note':
      return typeof raw === 'string' ? { value: raw.trim() } : { error: 'INVALID' };
    case 'yes_no':
      return typeof raw === 'boolean' ? { value: raw } : { error: 'INVALID' };
    case 'single_choice': {
      if (typeof raw !== 'string') return { error: 'INVALID' };
      return field.options.some((o) => o.key === raw)
        ? { value: raw }
        : { error: 'UNKNOWN_OPTION' };
    }
    case 'multiple_choice': {
      if (!Array.isArray(raw) || !raw.every((v) => typeof v === 'string'))
        return { error: 'INVALID' };
      const keys = new Set(field.options.map((o) => o.key));
      return raw.every((v) => keys.has(v))
        ? { value: [...new Set(raw)] }
        : { error: 'UNKNOWN_OPTION' };
    }
  }
}
