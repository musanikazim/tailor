import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { NavLink, useParams, useSearchParams } from 'react-router';
import type { Report, ReportName } from '@tailor/contract';
import { Alert, Button, Card, Ltr } from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';
import { saveFile } from '../../api/files';
import { can } from '../../app/can';
import { useMe } from '../../app/me';
import { ReportFilters, toSearch, type ReportQuery } from './filters';

const NAMES: ReportName[] = [
  'activity',
  'order-status',
  'payments',
  'outstanding',
  'delivery',
  'cancelled',
  'stitching',
];
/** These two are about money only and need payments.view. */
const MONEY_ONLY: ReportName[] = ['payments', 'outstanding'];
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Reports REP-1 to REP-7: view, print, or save as Excel or PDF. */
export function ReportPage() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const { name = 'activity' } = useParams() as { name?: ReportName };
  const [params, setParams] = useSearchParams();
  const query: ReportQuery = Object.fromEntries(params);
  const [error, setError] = useState<unknown>(null);
  const report = useQuery({
    queryKey: ['reports', name, query],
    // Without an Accept header the answer is JSON; binary answers are asked for in download().
    queryFn: async () =>
      unwrap(await api.GET('/reports/{name}', { params: { path: { name }, query } })) as Report,
  });
  const names = NAMES.filter((n) => !MONEY_ONLY.includes(n) || can(me.data, 'payments.view'));
  const r = report.data;

  async function download(accept: string, extension: string) {
    setError(null);
    try {
      const result = await api.GET('/reports/{name}', {
        params: { path: { name }, query: { ...query, lang: i18n.language === 'ur' ? 'ur' : 'en' } },
        headers: { Accept: accept },
        parseAs: 'blob',
      });
      saveFile(unwrap(result) as unknown as Blob, `${name}-${r?.from}-${r?.to}.${extension}`);
    } catch (e) {
      setError(e);
    }
  }

  return (
    <>
      <h1 className="page-title">{t('reports.title')}</h1>
      <nav className="report-tabs no-print" aria-label={t('reports.title')}>
        {names.map((n) => (
          <NavLink
            className={name === n ? 'selected' : ''}
            key={n}
            to={`/reports/${n}${toSearch(query)}`}
          >
            {t(`reports.names.${n}`)}
          </NavLink>
        ))}
      </nav>
      <ReportFilters
        value={{ ...query, from: query.from ?? r?.from, to: query.to ?? r?.to }}
        onChange={(next) => setParams(toSearch(next))}
      />
      {report.error ? <Alert kind="error">{errorText(report.error)}</Alert> : null}
      {error ? <Alert kind="error">{errorText(error)}</Alert> : null}
      {r && (
        <Card
          title={`${t(`reports.names.${r.name}`)}`}
          actions={
            <div className="tl-row no-print">
              <Button variant="secondary" onClick={() => window.print()}>
                {t('reports.print')}
              </Button>
              {can(me.data, 'reports.export') && (
                <>
                  <Button variant="secondary" onClick={() => void download(XLSX, 'xlsx')}>
                    {t('reports.excel')}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void download('application/pdf', 'pdf')}
                  >
                    {t('reports.pdf')}
                  </Button>
                </>
              )}
            </div>
          }
        >
          <p className="tl-hint">
            {r.name === 'outstanding' ? (
              t('reports.datesIgnored')
            ) : (
              <Ltr>
                {r.from} – {r.to}
              </Ltr>
            )}
          </p>
          <ReportTable report={r} />
        </Card>
      )}
    </>
  );
}

function ReportTable({ report }: { report: Report }) {
  const { t } = useTranslation();
  if (report.rows.length === 0) return <p>{t('reports.empty')}</p>;
  const numeric = (type: string) => type === 'number' || type === 'money';
  const text = (key: string, type: string, value: unknown): string => {
    if (value === null || value === undefined) return '';
    if (type === 'yesno') return value ? t('reports.yes') : t('reports.no');
    const lists: Record<string, string> = {
      status: 'orders.statuses',
      type: 'payments.types',
      method: 'payments.methods',
      kind: 'reports.kinds',
    };
    return lists[key] ? t(`${lists[key]}.${String(value)}`) : String(value);
  };
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="tl-table report-table">
        <thead>
          <tr>
            {report.columns.map((c) => (
              <th key={c.key} className={numeric(c.type) ? 'is-number' : undefined}>
                {t(`reports.columns.${c.key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row, i) => (
            <tr key={i}>
              {report.columns.map((c) =>
                numeric(c.type) || c.type === 'date' ? (
                  <td key={c.key} className={numeric(c.type) ? 'is-number' : undefined}>
                    <Ltr>{text(c.key, c.type, row[c.key])}</Ltr>
                  </td>
                ) : (
                  <td key={c.key}>{text(c.key, c.type, row[c.key])}</td>
                ),
              )}
            </tr>
          ))}
          {Object.keys(report.totals).length > 0 && (
            <tr className="report-total">
              {report.columns.map((c, i) => (
                <td key={c.key} className={numeric(c.type) ? 'is-number' : undefined}>
                  {report.totals[c.key] !== undefined ? (
                    <Ltr>{String(report.totals[c.key])}</Ltr>
                  ) : i === 0 ? (
                    t('reports.total')
                  ) : (
                    ''
                  )}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
