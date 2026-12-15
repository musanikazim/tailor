import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, SelectField, TextField } from '@tailor/ui';
import { api, unwrap } from '../../api/client';

export interface ReportQuery {
  from?: string;
  to?: string;
  branchId?: string;
  formId?: string;
}

/** Today as YYYY-MM-DD on this device. The server works in the shop's time zone. */
function isoDay(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** The quick periods of REP-1: today, previous day, this month, this year. */
export function periods(): { key: string; from: string; to: string }[] {
  const now = new Date();
  const today = isoDay(now);
  const yesterday = isoDay(new Date(now.getTime() - 86_400_000));
  return [
    { key: 'today', from: today, to: today },
    { key: 'yesterday', from: yesterday, to: yesterday },
    { key: 'month', from: `${today.slice(0, 8)}01`, to: today },
    { key: 'year', from: `${today.slice(0, 5)}01-01`, to: today },
  ];
}

/** Query string of a report or dashboard link, leaving out empty filters. */
export function toSearch(query: ReportQuery): string {
  const params = new URLSearchParams(
    Object.entries(query).filter((e): e is [string, string] => !!e[1]),
  );
  const text = params.toString();
  return text ? `?${text}` : '';
}

/**
 * Period, branch and garment filters shared by the dashboard and the reports
 * (BRD: "All reports filter by branch, date and garment type").
 */
export function ReportFilters({
  value,
  onChange,
  garments = true,
}: {
  value: ReportQuery;
  onChange: (next: ReportQuery) => void;
  garments?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const branches = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: async () => unwrap(await api.GET('/branches', { params: { query: { limit: 200 } } })),
  });
  const forms = useQuery({
    queryKey: ['forms', 'all'],
    enabled: garments,
    queryFn: async () => unwrap(await api.GET('/forms', { params: { query: { limit: 200 } } })),
  });
  const set = (patch: ReportQuery) => onChange({ ...value, ...patch });

  return (
    <div className="report-filters no-print">
      <div className="tl-row">
        {periods().map((p) => (
          <Button
            key={p.key}
            variant={value.from === p.from && value.to === p.to ? 'primary' : 'secondary'}
            onClick={() => set({ from: p.from, to: p.to })}
          >
            {t(`reports.periods.${p.key}`)}
          </Button>
        ))}
      </div>
      <div className="tl-row">
        <TextField
          type="date"
          label={t('reports.from')}
          value={value.from ?? ''}
          onChange={(e) => set({ from: e.target.value || undefined })}
        />
        <TextField
          type="date"
          label={t('reports.to')}
          value={value.to ?? ''}
          onChange={(e) => set({ to: e.target.value || undefined })}
        />
        <SelectField
          label={t('reports.branch')}
          value={value.branchId ?? ''}
          onChange={(e) => set({ branchId: e.target.value || undefined })}
          options={[
            { value: '', label: t('reports.allBranches') },
            ...(branches.data?.items ?? []).map((b) => ({ value: b.id, label: b.name })),
          ]}
        />
        {garments && (
          <SelectField
            label={t('reports.garment')}
            value={value.formId ?? ''}
            onChange={(e) => set({ formId: e.target.value || undefined })}
            options={[
              { value: '', label: t('reports.allGarments') },
              ...(forms.data?.items ?? []).map((f) => ({
                value: f.id,
                label: (i18n.language === 'ur' && f.nameUr) || f.nameEn,
              })),
            ]}
          />
        )}
      </div>
    </div>
  );
}
