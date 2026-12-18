import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatAmount } from '@tailor/receipts';
import { Alert, Button } from '@tailor/ui';
import { api, errorText, unwrap } from '../api/client';

const fields = [
  'receiptNo',
  'name',
  'username',
  'amount',
  'balance',
  'total',
  'paid',
  'keptCharge',
  'status',
  'code',
  'prefix',
  'suffix',
  'address',
  'email',
  'revision',
  'versionNo',
  'printCount',
  'note',
  'fabricReturned',
  'enabled',
  'allBranches',
  'permissions',
  'gained',
] as const;
const money = ['amount', 'balance', 'total', 'paid', 'keptCharge'];

function AuditChanges({ before, after }: { before: unknown; after: unknown }) {
  const { t } = useTranslation();
  function value(data: unknown, key: string): string {
    if (!data || typeof data !== 'object') return '';
    const v = (data as Record<string, unknown>)[key];
    if (typeof v === 'boolean') return t(v ? 'customers.yes' : 'customers.no');
    if (Array.isArray(v) && ['permissions', 'gained'].includes(key))
      return v
        .map((k) => t('permissions.' + k, { defaultValue: '' }))
        .filter(Boolean)
        .join(' · ');
    if (typeof v === 'number') return String(v);
    if (typeof v !== 'string') return '';
    if (money.includes(key)) return formatAmount(v);
    if (key === 'status')
      return t(['users.statuses.' + v, 'orders.pieceStatuses.' + v, 'orders.statuses.' + v], {
        defaultValue: '',
      });
    return v;
  }
  return (
    <dl className="audit-values">
      {fields.map((key) => {
        const from = value(before, key),
          to = value(after, key);
        if ((!from && !to) || (from === to && key !== 'name' && key !== 'username')) return null;
        return (
          <div key={key}>
            <dt>{t('auditLabels.' + key)}</dt>
            <dd>
              {from && from !== to ? (
                <>
                  <small>{t('auditLabels.before')}</small> <bdi>{from}</bdi> ·{' '}
                  <small>{t('auditLabels.after')}</small>{' '}
                </>
              ) : null}
              <bdi>{to || '—'}</bdi>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Audit log, newest first (SEC-3). */
export function AuditPage() {
  const { t, i18n } = useTranslation();
  const audit = useInfiniteQuery({
    queryKey: ['audit'],
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET('/audit', {
          params: { query: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const when = new Intl.DateTimeFormat(i18n.language === 'ur' ? 'ur-PK' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
  const rows = audit.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <h1 className="page-title">{t('menu.audit')}</h1>
      {audit.error && <Alert kind="error">{errorText(audit.error)}</Alert>}
      {audit.isSuccess && !rows.length && <p>{t('auditLabels.empty')}</p>}
      <ol className="audit-list">
        {rows.map((row) => (
          <li key={row.id}>
            <div>
              <h2>
                {t('auditLabels.' + row.action.replaceAll('.', '_'), {
                  defaultValue: t('auditLabels.other'),
                })}
              </h2>
              <bdi>{row.userName ?? t('audit.system')}</bdi>
              <time dateTime={row.at}>{when.format(new Date(row.at))}</time>
            </div>
            <div>
              <AuditChanges before={row.oldValue} after={row.newValue} />
              {row.reason && (
                <p>
                  {t('audit.reason')} · <bdi>{row.reason}</bdi>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      {audit.hasNextPage && (
        <Button
          variant="secondary"
          disabled={audit.isFetchingNextPage}
          onClick={() => void audit.fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      )}
    </>
  );
}
