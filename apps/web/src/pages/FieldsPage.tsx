import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Field, FieldOption } from '@tailor/contract';
import { FIELD_TYPES, fieldLabel, type FieldType, type Language } from '@tailor/rules';
import { Alert, Badge, Button, Card, Checkbox, Ltr, SelectField, TextField } from '@tailor/ui';
import { api, ApiError, errorText, newIdempotencyKey, unwrap } from '../api/client';

export function useFields() {
  return useQuery({
    queryKey: ['fields'],
    queryFn: async () => unwrap(await api.GET('/fields', { params: { query: { limit: 200 } } })),
  });
}

/** The field library (S12, FRM-2, FRM-3, FRM-8, FRM-9, FRM-11). */
export function FieldsPage() {
  const { t, i18n } = useTranslation();
  const fields = useFields();
  const [editing, setEditing] = useState<Field | 'new' | null>(null);
  const [filter, setFilter] = useState('');
  const language = i18n.language as Language;

  if (editing)
    return (
      <FieldEditor field={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
    );

  const shown = (fields.data?.items ?? []).filter((f) =>
    `${f.key} ${f.labelEn} ${f.labelUr ?? ''}`.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <h1 className="page-title">{t('menu.fields')}</h1>
      <Card actions={<Button onClick={() => setEditing('new')}>{t('fields.new')}</Button>}>
        <TextField
          label={t('fields.filter')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <table className="tl-table">
          <thead>
            <tr>
              <th>{t('fields.label')}</th>
              <th>{t('fields.key')}</th>
              <th>{t('fields.type')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((f) => (
              <tr key={f.id}>
                <td>
                  {fieldLabel(f, language)} {f.hidden && <Badge>{t('fields.hidden')}</Badge>}
                </td>
                <td>
                  <Ltr>{f.key}</Ltr>
                </td>
                <td>
                  {t(`fields.types.${f.type}`)}
                  {f.basis && <span className="tl-muted"> · {t(`fields.bases.${f.basis}`)}</span>}
                </td>
                <td>
                  <Button variant="ghost" onClick={() => setEditing(f)}>
                    {t('common.edit')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

const emptyOption = (): FieldOption => ({ key: '', labelEn: '', labelUr: null });

function FieldEditor({ field, onDone }: { field: Field | null; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const library = useFields();
  const [key, setKey] = useState(field?.key ?? '');
  const [type, setType] = useState<FieldType>(field?.type ?? 'measurement');
  const [labelEn, setLabelEn] = useState(field?.labelEn ?? '');
  const [labelUr, setLabelUr] = useState(field?.labelUr ?? '');
  const [unit, setUnit] = useState(field?.unit ?? 'inch');
  const [basis, setBasis] = useState(field?.basis ?? 'body');
  const [min, setMin] = useState(field?.min ?? '');
  const [max, setMax] = useState(field?.max ?? '');
  const [options, setOptions] = useState<FieldOption[]>(field?.options ?? []);
  const [hidden, setHidden] = useState(field?.hidden ?? false);
  const [links, setLinks] = useState<string[]>(field?.compatibleFieldIds ?? []);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const isMeasurement = type === 'measurement';
  const hasLimits = isMeasurement || type === 'number';
  const isChoice = type === 'single_choice' || type === 'multiple_choice';

  const save = useMutation({
    mutationFn: async () => {
      const settings = {
        labelEn,
        labelUr: labelUr || null,
        unit: isMeasurement ? unit : null,
        basis: isMeasurement ? basis : null,
        min: hasLimits && min ? min : null,
        max: hasLimits && max ? max : null,
        options: isChoice ? options.map((o) => ({ ...o, labelUr: o.labelUr || null })) : [],
        compatibleFieldIds: links,
      };
      if (field)
        return unwrap(
          await api.PATCH('/fields/{id}', {
            params: { path: { id: field.id } },
            body: { ...settings, hidden, version: field.version },
          }),
        );
      return unwrap(
        await api.POST('/fields', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: { ...settings, key, type },
        }),
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['fields'] });
      onDone();
    },
  });

  const errors = save.error instanceof ApiError ? save.error.fieldErrors() : {};
  // Only fields of the same type can share values.
  const linkable = (library.data?.items ?? []).filter((f) => f.type === type && f.id !== field?.id);
  const setOption = (i: number, change: Partial<FieldOption>) =>
    setOptions(options.map((o, j) => (j === i ? { ...o, ...change } : o)));

  return (
    <>
      <h1 className="page-title">{field ? t('fields.edit') : t('fields.new')}</h1>
      <Card>
        {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
        <div className="tl-grid">
          <TextField
            label={t('fields.key')}
            hint={t('fields.keyHint')}
            value={key}
            onChange={(e) => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))}
            disabled={!!field}
            error={errors.key}
            dir="ltr"
          />
          <SelectField
            label={t('fields.type')}
            value={type}
            onChange={(e) => setType(e.target.value as FieldType)}
            disabled={!!field}
            options={FIELD_TYPES.map((value) => ({ value, label: t(`fields.types.${value}`) }))}
          />
          <TextField
            label={t('fields.labelEn')}
            value={labelEn}
            onChange={(e) => setLabelEn(e.target.value)}
            dir="ltr"
          />
          <TextField
            label={t('fields.labelUr')}
            hint={t('fields.labelUrHint')}
            value={labelUr}
            onChange={(e) => setLabelUr(e.target.value)}
            dir="rtl"
            lang="ur"
          />
          {isMeasurement && (
            <>
              <SelectField
                label={t('fields.unit')}
                value={unit}
                onChange={(e) => setUnit(e.target.value as 'inch' | 'cm')}
                options={[
                  { value: 'inch', label: t('forms.units.inch') },
                  { value: 'cm', label: t('forms.units.cm') },
                ]}
              />
              <SelectField
                label={t('fields.basis')}
                value={basis}
                onChange={(e) => setBasis(e.target.value as 'body' | 'finished')}
                options={[
                  { value: 'body', label: t('fields.bases.body') },
                  { value: 'finished', label: t('fields.bases.finished') },
                ]}
              />
            </>
          )}
          {hasLimits && (
            <>
              <TextField
                label={t('fields.min')}
                value={min}
                onChange={(e) => setMin(e.target.value)}
                error={errors.min}
                dir="ltr"
              />
              <TextField
                label={t('fields.max')}
                value={max}
                onChange={(e) => setMax(e.target.value)}
                dir="ltr"
              />
            </>
          )}
        </div>

        {isChoice && (
          <>
            <h2 className="tl-card__title">{t('fields.options')}</h2>
            {errors.options && (
              <Alert kind="error">
                {t(`fields.optionErrors.${errors.options}`, { defaultValue: errors.options })}
              </Alert>
            )}
            {options.map((o, i) => (
              <div className="tl-row" key={i}>
                <TextField
                  label={t('fields.key')}
                  value={o.key}
                  onChange={(e) =>
                    setOption(i, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })
                  }
                  dir="ltr"
                />
                <TextField
                  label={t('fields.labelEn')}
                  value={o.labelEn}
                  onChange={(e) => setOption(i, { labelEn: e.target.value })}
                  dir="ltr"
                />
                <TextField
                  label={t('fields.labelUr')}
                  value={o.labelUr ?? ''}
                  onChange={(e) => setOption(i, { labelUr: e.target.value })}
                  dir="rtl"
                  lang="ur"
                />
                <Button
                  variant="ghost"
                  onClick={() => setOptions(options.filter((_, j) => j !== i))}
                >
                  {t('common.delete')}
                </Button>
              </div>
            ))}
            <Button variant="secondary" onClick={() => setOptions([...options, emptyOption()])}>
              {t('fields.addOption')}
            </Button>
          </>
        )}

        {linkable.length > 0 && (
          <details>
            <summary>{t('fields.links', { count: links.length })}</summary>
            <p className="tl-muted">{t('fields.linksHelp')}</p>
            <div className="tl-grid">
              {linkable.map((f) => (
                <Checkbox
                  key={f.id}
                  label={`${fieldLabel(f, i18n.language as Language)} (${f.key})`}
                  checked={links.includes(f.id)}
                  onChange={(e) =>
                    setLinks(
                      e.target.checked ? [...links, f.id] : links.filter((id) => id !== f.id),
                    )
                  }
                />
              ))}
            </div>
          </details>
        )}

        {field && (
          <Checkbox
            label={t('fields.hide')}
            checked={hidden}
            onChange={(e) => setHidden(e.target.checked)}
          />
        )}
        <div className="tl-row">
          <Button
            onClick={() => save.mutate()}
            disabled={save.isPending || !labelEn.trim() || key.length < 2}
          >
            {t('common.save')}
          </Button>
          <Button variant="secondary" onClick={onDone}>
            {t('common.cancel')}
          </Button>
        </div>
      </Card>
    </>
  );
}
