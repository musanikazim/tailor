import { useState, useRef, useEffect } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Dialog, Ltr, TextField } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';

export function PreviousOrders({
  customerId,
  branchId,
  dirty,
}: {
  customerId: string;
  branchId: string;
  dirty: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [show, setShow] = useState(false);
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState('');
  const navigate = useNavigate();
  const client = useQueryClient();
  const keys = useRef(new Map<string, string>());
  const history = useInfiniteQuery({
    queryKey: ['customers', customerId, 'copy-history'],
    enabled: show,
    gcTime: 0,
    initialPageParam: '',
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET('/customers/{id}/history', {
          params: {
            path: { id: customerId },
            query: pageParam ? { cursor: pageParam, limit: 50 } : { limit: 5 },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const { hasNextPage, isFetching, fetchNextPage, isError } = history;
  useEffect(() => {
    if (all && hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [all, hasNextPage, isFetching, isError, fetchNextPage]);
  const copy = useMutation({
    mutationFn: async (id: string) => {
      const key = keys.current.get(id) ?? newIdempotencyKey();
      keys.current.set(id, key);
      return unwrap(
        await api.POST('/orders/{id}/copy', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body: { branchId },
        }),
      );
    },
  });
  const rows = history.data?.pages.flatMap((page) => page.items) ?? [];
  function list(full: boolean) {
    return (
      <div className="prior-list">
        {(full ? rows : rows.slice(0, 5)).map((order) => {
          const garments = order.lines
            .map(
              (l) =>
                (i18n.language === 'ur' && l.form.nameUr ? l.form.nameUr : l.form.nameEn) +
                ' × ' +
                l.quantity,
            )
            .join(', ');
          if (
            full &&
            ![order.receiptNo, garments]
              .join(' ')
              .toLowerCase()
              .includes(search.trim().toLowerCase())
          )
            return null;
          return (
            <button
              key={order.id}
              type="button"
              disabled={copy.isPending}
              onClick={() => {
                if (dirty && !window.confirm(t('previousOrders.replace'))) return;
                copy.mutate(order.id, {
                  onSuccess: (draft) => {
                    void client.invalidateQueries({ queryKey: ['orders', 'list'] });
                    void navigate('/orders/' + draft.id + '/edit');
                  },
                });
              }}
            >
              <strong>
                <Ltr>{order.receiptNo}</Ltr>
              </strong>
              <span>{garments}</span>
              <small>
                {order.branch.name} · <Ltr>{order.bookedAt?.slice(0, 10)}</Ltr>
              </small>
            </button>
          );
        })}
        {isFetching && <p role="status">{t('previousOrders.loading')}</p>}
        {(copy.error || history.error) && (
          <Alert kind="error">{errorText(copy.error || history.error)}</Alert>
        )}
      </div>
    );
  }
  return (
    <section className="prior-orders">
      <Button variant="secondary" aria-expanded={show} onClick={() => setShow(!show)}>
        {t('previousOrders.copy')}
      </Button>
      {show && (
        <>
          {history.data && !rows.length && <p>{t('customers.noHistory')}</p>}
          {list(false)}
          {history.data?.pages[0]?.nextCursor && (
            <Button
              variant="secondary"
              onClick={() => {
                setSearch('');
                setAll(true);
              }}
            >
              {t('common.more')}
            </Button>
          )}
          {all && (
            <Dialog open title={t('customers.history')} onClose={() => setAll(false)}>
              <TextField
                label={t('previousOrders.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {list(true)}
              <Button variant="secondary" onClick={() => setAll(false)}>
                {t('common.back')}
              </Button>
            </Dialog>
          )}
        </>
      )}
    </section>
  );
}
