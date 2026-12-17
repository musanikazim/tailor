import { FormImage } from './FormImage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  checkFormValues,
  fieldLabel,
  formatMeasurement,
  type FieldValue,
  type FormCheck,
  type FormVersionDefinition,
  type Language,
  type MeasurementUnit,
} from '@tailor/rules';
import { Alert, Button, Checkbox, SelectField, TextAreaField, TextField } from '@tailor/ui';

type VersionField = FormVersionDefinition['groups'][number]['fields'][number];

/**
 * The inputs of a published form version, in English or Urdu. Used by the
 * form builder's preview and by each garment line of an order. Values are
 * kept by the caller, by field key.
 */
export function FormFields({
  definition,
  language,
  unit,
  values,
  onChange,
  check,
}: {
  definition: FormVersionDefinition;
  language: Language;
  unit: MeasurementUnit;
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  /** Result of the last check, to show errors and warnings beside the fields. */
  check?: FormCheck | null;
}) {
  const { t } = useTranslation();
  // Labels follow the form language; screen words follow the user's language.
  const label = (f: { labelEn: string; labelUr: string | null }) => fieldLabel(f, language);
  const set = onChange;
  const problem = (key: string) => {
    const error = check?.errors.find((e) => e.key === key);
    if (error) return t(`forms.valueErrors.${error.code}`);
    const warning = check?.warnings.find((w) => w.key === key);
    return warning ? t(`forms.valueWarnings.${warning.code}`) : undefined;
  };

  function input(field: VersionField) {
    const title = `${label(field)}${field.required ? ' *' : ''}`;
    const value = values[field.key];
    switch (field.type) {
      case 'measurement': {
        const limits =
          field.min && field.max
            ? `${formatMeasurement(field.min, (field.unit ?? 'inch') as MeasurementUnit, unit)}–${formatMeasurement(field.max, (field.unit ?? 'inch') as MeasurementUnit, unit)}`
            : undefined;
        return (
          <TextField
            label={title}
            hint={[t(`forms.units.${unit}`), limits].filter(Boolean).join(' · ')}
            value={(value as { value: string } | undefined)?.value ?? ''}
            onChange={(e) => set(field.key, { value: e.target.value, unit })}
            error={problem(field.key)}
            inputMode="decimal"
            dir="ltr"
          />
        );
      }
      case 'image':
        return (
          <FormImage
            label={title}
            id={typeof value === 'string' ? value : undefined}
            onChange={(id) => set(field.key, id)}
            error={problem(field.key)}
          />
        );
      case 'number':
      case 'text':
        return (
          <TextField
            label={title}
            value={(value as string | undefined) ?? ''}
            onChange={(e) => set(field.key, e.target.value)}
            error={problem(field.key)}
            inputMode={field.type === 'number' ? 'decimal' : undefined}
          />
        );
      case 'note':
        return (
          <TextAreaField
            label={title}
            value={(value as string | undefined) ?? ''}
            onChange={(e) => set(field.key, e.target.value)}
            error={problem(field.key)}
          />
        );
      case 'yes_no':
        return (
          <SelectField
            label={title}
            value={value === undefined ? '' : String(value)}
            onChange={(e) =>
              set(field.key, e.target.value === '' ? undefined : e.target.value === 'true')
            }
            error={problem(field.key)}
            options={[
              { value: '', label: '—' },
              { value: 'true', label: t('customers.yes') },
              { value: 'false', label: t('customers.no') },
            ]}
          />
        );
      case 'single_choice':
        return (
          <SelectField
            label={title}
            value={(value as string | undefined) ?? ''}
            onChange={(e) => set(field.key, e.target.value)}
            error={problem(field.key)}
            options={[
              { value: '', label: '—' },
              ...field.options.map((o) => ({ value: o.key, label: label(o) })),
            ]}
          />
        );
      case 'multiple_choice': {
        const chosen = (value as string[] | undefined) ?? [];
        return (
          <fieldset className="tl-field">
            <legend className="tl-field__label">{title}</legend>
            {field.options.map((o) => (
              <Checkbox
                key={o.key}
                label={label(o)}
                checked={chosen.includes(o.key)}
                onChange={(e) =>
                  set(
                    field.key,
                    e.target.checked ? [...chosen, o.key] : chosen.filter((k) => k !== o.key),
                  )
                }
              />
            ))}
            {problem(field.key) && <span className="tl-field__error">{problem(field.key)}</span>}
          </fieldset>
        );
      }
    }
  }
  return (
    <div lang={language} dir={language === 'ur' ? 'rtl' : 'ltr'}>
      {definition.groups.map((group, i) => (
        <section key={i}>
          <h3>{language === 'ur' && group.titleUr ? group.titleUr : group.titleEn}</h3>
          <div className="tl-grid">
            {group.fields.map((field) => (
              <div key={field.key}>{input(field)}</div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/**
 * A form as staff will fill it in, in English or Urdu. The same rules check
 * the values here and on the server when an order is saved.
 */
export function FormPreview({
  definition,
  language,
  unit,
}: {
  definition: FormVersionDefinition;
  language: Language;
  unit: MeasurementUnit;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [check, setCheck] = useState<FormCheck | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const set = (key: string, value: unknown) => {
    setValues((v) => ({ ...v, [key]: value }));
    setCheck(null);
    setConfirmed(false);
  };

  const ready = check && check.errors.length === 0 && (check.warnings.length === 0 || confirmed);

  return (
    <div>
      <FormFields
        definition={definition}
        language={language}
        unit={unit}
        values={values}
        onChange={set}
        check={check}
      />
      <TextAreaField
        label={t('forms.instructions')}
        hint={t('forms.instructionsHint')}
        disabled
        value=""
      />
      {check && check.errors.length > 0 && <Alert kind="error">{t('forms.fixErrors')}</Alert>}
      {check && check.errors.length === 0 && check.warnings.length > 0 && (
        <Alert kind="info">
          {t('forms.outsideLimits')}
          <Checkbox
            label={t('forms.confirmValues')}
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
        </Alert>
      )}
      {ready && (
        <Alert kind="success">
          {t('forms.previewOk')}
          <pre className="tl-ltr" dir="ltr">
            {JSON.stringify(check.values as Record<string, FieldValue>, null, 1)}
          </pre>
        </Alert>
      )}
      <Button variant="secondary" onClick={() => setCheck(checkFormValues(definition, values))}>
        {t('forms.checkPreview')}
      </Button>
    </div>
  );
}
