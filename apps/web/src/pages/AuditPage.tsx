import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, Card, Ltr } from '@tailor/ui';
import { api, unwrap } from '../api/client';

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
      <Card>
        <div style={{ overflowX: 'auto' }}>
          <table className="tl-table">
            <thead>
              <tr>
                <th>{t('audit.when')}</th>
                <th>{t('audit.who')}</th>
                <th>{t('audit.action')}</th>
                <th>{t('audit.reason')}</th>
                <th>{t('audit.change')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{when.format(new Date(row.at))}</td>
                  <td>{row.userName ?? t('audit.system')}</td>
                  <td>
                    <Ltr>{row.action}</Ltr>
                  </td>
                  <td>{row.reason ?? ''}</td>
                  <td>
                    <details>
                      <summary>{t('audit.details')}</summary>
                      <pre
                        className="tl-ltr"
                        style={{ whiteSpace: 'pre-wrap', fontSize: '0.8rem' }}
                      >
                        {JSON.stringify({ old: row.oldValue, new: row.newValue }, null, 2)}
                      </pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {audit.hasNextPage && (
          <Button
            variant="secondary"
            onClick={() => void audit.fetchNextPage()}
            style={{ marginBlockStart: '1rem' }}
          >
            {t('common.more')}
          </Button>
        )}
      </Card>
    </>
  );
}
