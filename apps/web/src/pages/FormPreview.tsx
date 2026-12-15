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
 * A form as staff will fill it in, in English or Urdu. The same rules check
 * the values here and, from step 3, on the server when an order is saved.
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
  // Labels follow the preview language; screen words follow the user's language.
  const label = (f: { labelEn: string; labelUr: string | null }) => fieldLabel(f, language);
  const set = (key: string, value: unknown) => {
    setValues((v) => ({ ...v, [key]: value }));
    setCheck(null);
    setConfirmed(false);
  };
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
      case 'number':
      case 'text':
      case 'image':
        // Image fields take a photo in the order screen; here the file ID is typed for testing.
        return (
          <TextField
            label={title}
            value={(value as string | undefined) ?? ''}
            onChange={(e) => set(field.key, e.target.value)}
            error={problem(field.key)}
            inputMode={field.type === 'number' ? 'decimal' : undefined}
            hint={field.type === 'image' ? t('forms.imageLater') : undefined}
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

  const ready = check && check.errors.length === 0 && (check.warnings.length === 0 || confirmed);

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
