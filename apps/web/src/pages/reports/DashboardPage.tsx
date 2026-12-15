import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { Dashboard } from '@tailor/contract';
import { Alert, Card, Ltr } from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';
import { ReportFilters, toSearch, type ReportQuery } from './filters';

type CountKey = keyof Dashboard['counts'];
type AmountKey = keyof NonNullable<Dashboard['amounts']>;

/** Where each figure leads: the report or list behind it (TSD "Other screens"). */
const COUNT_LINKS: Record<CountKey, string> = {
  totalOrders: '/reports/order-status',
  pendingOrders: '/reports/delivery',
  underStitching: '/work?queue=all',
  awaitingTrial: '/work?queue=all',
  completed: '/reports/stitching',
  readyForDelivery: '/delivery',
  delivered: '/reports/delivery',
  latePieces: '/work?queue=all',
  trialsToday: '/work?queue=all',
};
/** Figures about pieces in the workshop now; the period does not apply. */
const NOW: CountKey[] = [
  'pendingOrders',
  'underStitching',
  'awaitingTrial',
  'readyForDelivery',
  'latePieces',
  'trialsToday',
];
const AMOUNT_LINKS: Record<AmountKey, string> = {
  totalOrderValue: '/reports/order-status',
  advancePayments: '/reports/payments',
  totalPaymentsReceived: '/reports/payments',
  outstanding: '/reports/outstanding',
};

/** Dashboard (BRD "Dashboard"). Every figure opens the report it comes from. */
export function DashboardPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const query: ReportQuery = Object.fromEntries(params);
  const dashboard = useQuery({
    queryKey: ['dashboard', query],
    queryFn: async () => unwrap(await api.GET('/dashboard', { params: { query } })),
  });
  const d = dashboard.data;
  const filters: ReportQuery = { ...query, from: query.from ?? d?.from, to: query.to ?? d?.to };
  const linkFor = (path: string) =>
    path.startsWith('/reports') ? `${path}${toSearch(filters)}` : path;

  return (
    <>
      <h1 className="page-title">{t('dashboard.title')}</h1>
      <ReportFilters value={filters} onChange={(next) => setParams(toSearch(next))} />
      {dashboard.error ? <Alert kind="error">{errorText(dashboard.error)}</Alert> : null}
      {d && (
        <div className="figure-grid">
          {(Object.keys(COUNT_LINKS) as CountKey[]).map((key) => (
            <Link key={key} to={linkFor(COUNT_LINKS[key])} className="figure" data-figure={key}>
              <span className="figure-label">
                {t(`dashboard.figures.${key}`)}
                {NOW.includes(key) ? ` (${t('dashboard.now')})` : ''}
              </span>
              <span className="figure-value">
                <Ltr>{d.counts[key]}</Ltr>
              </span>
            </Link>
          ))}
          {d.amounts &&
            (Object.keys(AMOUNT_LINKS) as AmountKey[]).map((key) => (
              <Link key={key} to={linkFor(AMOUNT_LINKS[key])} className="figure" data-figure={key}>
                <span className="figure-label">{t(`dashboard.figures.${key}`)}</span>
                <span className="figure-value">
                  <Ltr>{d.amounts![key]}</Ltr>
                </span>
              </Link>
            ))}
        </div>
      )}
      {d && (
        <Card>
          <p className="tl-hint">
            <Ltr>
              {d.from} – {d.to}
            </Ltr>
          </p>
        </Card>
      )}
    </>
  );
}
