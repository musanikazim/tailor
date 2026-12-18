import { LinkedImage } from './FormImage';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  fieldLabel,
  formatMeasurement,
  type FieldValue,
  type FormVersionDefinition,
  type Language,
} from '@tailor/rules';
import { Ltr } from '@tailor/ui';
import { api, unwrap } from '../api/client';

/** A published form version, cached for good: published versions never change. */
export function useFormVersion(versionId: string) {
  return useQuery({
    queryKey: ['form-versions', versionId],
    queryFn: async () =>
      unwrap(await api.GET('/form-versions/{id}', { params: { path: { id: versionId } } })),
    staleTime: Infinity,
    select: (version) => version.definition as unknown as FormVersionDefinition,
  });
}

/**
 * The values of a garment, labelled from its form version. Keys in `changed`
 * are marked, so the tailor sees what an alteration changed.
 */
export function ValuesList({
  versionId,
  values,
  language,
  changed = [],
}: {
  versionId: string;
  values: Record<string, unknown>;
  language: Language;
  changed?: string[];
}) {
  const definition = useFormVersion(versionId).data;
  if (!definition) return null;
  return (
    <FormValues definition={definition} values={values} language={language} changed={changed} />
  );
}
export function FormValues({
  definition,
  values,
  language,
  changed = [],
}: {
  definition: FormVersionDefinition;
  values: Record<string, unknown>;
  language: Language;
  changed?: string[];
}) {
  const { t } = useTranslation();
  const shownValues = values as Record<string, FieldValue>;
  return (
    <dl className="values-list">
      {definition.groups
        .flatMap((g) => g.fields)
        .filter((f) => shownValues[f.key] !== undefined)
        .map((f) => {
          const v = shownValues[f.key]!;
          const option = (k: string) => {
            const found = f.options.find((o) => o.key === k);
            return found ? fieldLabel(found, language) : k;
          };
          const shown =
            typeof v === 'boolean'
              ? t(v ? 'customers.yes' : 'customers.no')
              : Array.isArray(v)
                ? v.map(option).join(', ')
                : typeof v === 'object'
                  ? formatMeasurement(v.value, v.unit)
                  : f.type === 'single_choice'
                    ? option(v)
                    : v;
          const isChanged = changed.includes(f.key);
          return (
            <div key={f.key} className={isChanged ? 'is-changed' : undefined}>
              <dt>
                {fieldLabel(f, language)}
                {isChanged && <span className="tl-muted"> · {t('work.changed')}</span>}
              </dt>
              <dd>
                {f.type === 'image' && typeof v === 'string' ? (
                  <LinkedImage id={v} label={fieldLabel(f, language)} />
                ) : (
                  <Ltr>{shown}</Ltr>
                )}
              </dd>
            </div>
          );
        })}
    </dl>
  );
}
