import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { NumberSeries, NumberSeriesSave } from '@tailor/contract';
import { checkNumberFormat, formatReceiptNo, hasYearToken, resolveSuffix } from '@tailor/rules';
import { Alert, Button, Card, Checkbox, Ltr, SelectField, TextField } from '@tailor/ui';
import { ApiError, api, errorText, unwrap } from '../api/client';

const SEPARATORS = ['/', '-', '.', ' ', '_', ''] as const;

/**
 * The branch's receipt number format (NUM-1, NUM-4, NUM-5), with a live
 * example. The server refuses a prefix used by another branch, and a format
 * that could repeat a number already issued (decision I3).
 */
export function NumberingCard({ branchId }: { branchId: string }) {
  const { t } = useTranslation();
  const current = useQuery({
    queryKey: ['numbering', branchId],
    queryFn: async () =>
      // Older servers send an empty 200 when a branch has no series.
      unwrap(await api.GET('/branches/{id}/numbering', { params: { path: { id: branchId } } })) ??
      null,
  });
  // Kept here: the form below starts afresh after each save.
  const [saved, setSaved] = useState(false);
  if (current.isError || current.isPending)
    return (
      <Card title={t('numbering.title')}>
        {current.isError ? (
          <>
            <Alert kind="error">{errorText(current.error)}</Alert>
            <Button onClick={() => void current.refetch()}>{t('numbering.retry')}</Button>
          </>
        ) : (
          <p role="status">{t('numbering.loading')}</p>
        )}
      </Card>
    );
  return (
    <NumberingForm
      key={current.data?.version ?? 'new'}
      branchId={branchId}
      series={current.data}
      saved={saved}
      setSaved={setSaved}
    />
  );
}

function NumberingForm({
  branchId,
  series,
  saved,
  setSaved,
}: {
  branchId: string;
  series: NumberSeries | null;
  saved: boolean;
  setSaved: (saved: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<NumberSeriesSave>(
    series
      ? {
          version: series.version,
          prefix: series.prefix,
          separator: series.separator as NumberSeriesSave['separator'],
          length: series.length,
          start: series.start,
          suffix: series.suffix,
          yearlyRestart: series.yearlyRestart,
        }
      : {
          version: null,
          prefix: '',
          separator: '/',
          length: 3,
          start: 1,
          suffix: '',
          yearlyRestart: false,
        },
  );

  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PUT('/branches/{id}/numbering', {
          params: { path: { id: branchId } },
          body: form,
        }),
      ),
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ['numbering', branchId] });
    },
  });

  const set = (change: Partial<NumberSeriesSave>) => {
    setSaved(false);
    setForm((f) => ({ ...f, ...change }));
  };
  const problems = checkNumberFormat({
    ...form,
    prefix: form.prefix.trim(),
    suffix: form.suffix.trim(),
  });
  const problem = (field: string) => {
    const found = problems.find((p) => p.field === field);
    return found ? t(`numbering.problems.${found.code}`) : undefined;
  };
  const year = new Date().getFullYear();
  const suffixNow = hasYearToken(form.suffix)
    ? resolveSuffix(form.suffix, year)
    : form.suffix.trim();
  const example = problems.length === 0 ? formatReceiptNo(form, form.start, suffixNow) : '—';
  const fieldError =
    save.error instanceof ApiError ? save.error.fieldErrors() : ({} as Record<string, string>);

  return (
    <Card title={t('numbering.title')}>
      {series === null && <Alert kind="info">{t('numbering.none')}</Alert>}
      {series?.issuedAny && <p className="tl-muted">{t('numbering.issuedNote')}</p>}
      {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
      {saved && <Alert kind="success">{t('common.saved')}</Alert>}
      <div className="tl-grid">
        <TextField
          label={t('numbering.prefix')}
          value={form.prefix}
          onChange={(e) => set({ prefix: e.target.value })}
          error={problem('prefix') ?? (fieldError.prefix ? t('numbering.prefixTaken') : undefined)}
          dir="ltr"
        />
        <SelectField
          label={t('numbering.separator')}
          value={form.separator}
          onChange={(e) => set({ separator: e.target.value as NumberSeriesSave['separator'] })}
          options={SEPARATORS.map((s) => ({
            value: s,
            label: s === '' ? t('numbering.noSeparator') : s === ' ' ? t('numbering.space') : s,
          }))}
        />
        <TextField
          label={t('numbering.length')}
          type="number"
          min={1}
          max={10}
          value={form.length}
          onChange={(e) => set({ length: Number(e.target.value) })}
          error={problem('length')}
        />
        <TextField
          label={t('numbering.start')}
          type="number"
          min={1}
          value={form.start}
          onChange={(e) => set({ start: Number(e.target.value) })}
          error={problem('start') ?? (fieldError.start ? t('numbering.clash') : undefined)}
        />
        <TextField
          label={t('numbering.suffix')}
          hint={t('numbering.suffixHint')}
          value={form.suffix}
          onChange={(e) => set({ suffix: e.target.value })}
          error={problem('suffix')}
          dir="ltr"
        />
      </div>
      <Checkbox
        label={t('numbering.yearlyRestart')}
        checked={form.yearlyRestart}
        onChange={(e) => set({ yearlyRestart: e.target.checked })}
      />
      {problem('yearlyRestart') && <Alert kind="error">{problem('yearlyRestart')}</Alert>}
      <p>
        {t('numbering.example')}:{' '}
        <strong>
          <Ltr>{example}</Ltr>
        </strong>
        {series && (
          <>
            {' · '}
            {t('numbering.next')}: <Ltr>{series.nextReceiptNo}</Ltr>
          </>
        )}
      </p>
      <Button onClick={() => save.mutate()} disabled={save.isPending || problems.length > 0}>
        {t('common.save')}
      </Button>
    </Card>
  );
}
