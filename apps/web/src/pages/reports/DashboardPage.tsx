import { ReportAccess } from './ReportAccess';
import { can, useMe } from '../../app/me';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { Dashboard } from '@tailor/contract';
import { Alert, Ltr } from '@tailor/ui';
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
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const query: ReportQuery = Object.fromEntries(params);
  const dashboard = useQuery({
    queryKey: ['dashboard', query],
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
    queryFn: async () => unwrap(await api.GET('/dashboard', { params: { query } })),
  });
  const d = dashboard.data;
  const filters: ReportQuery = { ...query, from: query.from ?? d?.from, to: query.to ?? d?.to };
  const linkFor = (path: string) =>
    path.startsWith('/reports') ? `${path}${toSearch(filters)}` : path;

  const collections = d?.collections;
  function figure(key: string, path: string, children: ReactNode) {
    const allowed = path.startsWith('/reports')
      ? can(me, 'reports.view')
      : path.startsWith('/work')
        ? can(me, 'work.view_all')
        : can(me, 'work.update_status') && can(me, 'payments.view');
    return allowed ? (
      <Link key={key} to={path} className="figure" data-figure={key}>
        {children}
      </Link>
    ) : (
      <div key={key} className="figure" data-figure={key}>
        {children}
      </div>
    );
  }

  return (
    <>
      <h1 className="page-title">{t('dashboard.title')}</h1>
      <ReportAccess />
      {collections && (
        <section className="collection-grid">
          {(['dayNet', 'monthNet'] as const).map((key) => {
            const to = collections.today;
            const from = key === 'dayNet' ? to : to.slice(0, 8) + '01';
            return figure(
              key,
              '/reports/payments' + toSearch({ ...query, from, to }),
              <>
                <strong>{t('dashboard.' + key)}</strong>
                <span className="figure-value">
                  <Ltr>{collections[key]}</Ltr>
                </span>
                <small>
                  <Ltr>{from === to ? to : from + ' – ' + to}</Ltr>
                </small>
              </>,
            );
          })}
        </section>
      )}
      {collections && <p className="tl-hint">{t('dashboard.netHint')}</p>}
      <ReportFilters value={filters} onChange={(next) => setParams(toSearch(next))} />
      {dashboard.error && <Alert kind="error">{errorText(dashboard.error)}</Alert>}
      {d && (
        <>
          <h2 className="tl-card__title">{t('dashboard.now')}</h2>
          <div className="figure-grid">
            {NOW.map((key) =>
              figure(
                key,
                linkFor(COUNT_LINKS[key]),
                <>
                  <span className="figure-label">{t('dashboard.figures.' + key)}</span>
                  <span className="figure-value">
                    <Ltr>{d.counts[key]}</Ltr>
                  </span>
                </>,
              ),
            )}
          </div>
          <h2 className="tl-card__title">
            <Ltr>
              {d.from} – {d.to}
            </Ltr>
          </h2>
          <div className="figure-grid">
            {(Object.keys(COUNT_LINKS) as CountKey[])
              .filter((key) => !NOW.includes(key))
              .map((key) =>
                figure(
                  key,
                  linkFor(COUNT_LINKS[key]),
                  <>
                    <span className="figure-label">{t('dashboard.figures.' + key)}</span>
                    <span className="figure-value">
                      <Ltr>{d.counts[key]}</Ltr>
                    </span>
                  </>,
                ),
              )}
            {d.amounts &&
              (Object.keys(AMOUNT_LINKS) as AmountKey[]).map((key) =>
                figure(
                  key,
                  linkFor(AMOUNT_LINKS[key]),
                  <>
                    <span className="figure-label">{t('dashboard.figures.' + key)}</span>
                    <span className="figure-value">
                      <Ltr>{d.amounts![key]}</Ltr>
                    </span>
                  </>,
                ),
              )}
          </div>
        </>
      )}
    </>
  );
}
