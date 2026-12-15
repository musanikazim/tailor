/**
 * Copying a previous order (ORD-8 to ORD-10, TSD "Measurements").
 *
 * Copying to the same form matches fields by key. Copying to another garment
 * fills only fields joined by a field link (FRM-9), in either direction;
 * other fields stay empty. Photos are never copied: they belong to the old
 * fabric. Values the target field cannot take (an option it does not have,
 * a different kind of field) are left out.
 */
import { checkFormValues, type FieldValue, type FormVersionDefinition } from './forms.js';

export type CopiedValues = Record<string, FieldValue>;

export function copyValues(
  source: Record<string, unknown>,
  target: FormVersionDefinition,
  sameForm: boolean,
  links: ReadonlyArray<readonly [string, string]>,
): CopiedValues {
  const candidate: Record<string, unknown> = {};
  for (const field of target.groups.flatMap((g) => g.fields)) {
    if (field.type === 'image') continue;
    const from = sameForm ? [field.key] : linkedKeys(field.key, links);
    const key = from.find((k) => source[k] !== undefined);
    if (key !== undefined) candidate[field.key] = source[key];
  }
  // Keep only what the target accepts; missing required fields are fine in a draft.
  const check = checkFormValues(target, candidate);
  const refused = new Set(check.errors.map((e) => e.key));
  return Object.fromEntries(Object.entries(check.values).filter(([k]) => !refused.has(k)));
}

function linkedKeys(key: string, links: ReadonlyArray<readonly [string, string]>): string[] {
  const keys: string[] = [];
  for (const [a, b] of links) {
    if (a === key && b !== key) keys.push(b);
    if (b === key && a !== key) keys.push(a);
  }
  return keys;
}

/**
 * The line's values with its pieces' alterations applied in the order they
 * were made, or null when no alteration changed a value. Offered first when
 * copying (ORD-10); the original values stay available.
 */
export function alteredValues(
  original: Record<string, unknown>,
  changes: ReadonlyArray<Record<string, unknown>>,
): Record<string, unknown> | null {
  const real = changes.filter((c) => Object.keys(c).length > 0);
  if (real.length === 0) return null;
  return real.reduce<Record<string, unknown>>((values, c) => ({ ...values, ...c }), {
    ...original,
  });
}
