import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, Ltr, TextField } from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';
import { can, useMe } from '../../app/me';
import { HandoverCard } from './HandoverCard';

/**
 * Delivery (TSD "Other screens"): search by receipt number or name, or scan
 * the receipt, pick the order, then tick the pieces and hand them over.
 * Lists orders with pieces Ready for delivery.
 */
export function DeliveryPage() {
  const { t } = useTranslation();
  const me = useMe();
  const [q, setQ] = useState('');
  const [orderId, setOrderId] = useState<string | null>(null);
  const ready = useQuery({
    refetchInterval: 5000,
    queryKey: ['work-items', 'delivery', q],
    queryFn: async () =>
      unwrap(
        await api.GET('/work-items', {
          params: {
            query: {
              queue: can(me.data, 'work.view_all', 'orders.view') ? 'all' : 'team',
              status: 'ready_for_delivery',
              ...(q.trim() ? { q: q.trim() } : {}),
            },
          },
        }),
      ),
  });
  // One row per order, with its number of ready pieces.
  const orders = new Map<string, { receiptNo: string; customer: string; count: number }>();
  for (const item of ready.data?.items ?? []) {
    const row = orders.get(item.order.id);
    if (row) row.count += 1;
    else
      orders.set(item.order.id, {
        receiptNo: item.order.receiptNo,
        customer: item.order.customerName,
        count: 1,
      });
  }

  return (
    <>
      <h1 className="page-title">{t('menu.delivery')}</h1>
      <TextField
        label={t('work.search')}
        value={q}
        onChange={(e) => (setQ(e.target.value), setOrderId(null))}
        placeholder={t('orders.searchHint')}
        autoFocus
      />
      {ready.error && <Alert kind="error">{errorText(ready.error)}</Alert>}
      {orderId ? (
        <>
          <Button variant="secondary" onClick={() => setOrderId(null)}>
            {t('common.back')}
          </Button>
          <HandoverCard orderId={orderId} />
        </>
      ) : (
        <Card>
          {orders.size === 0 && <p className="tl-muted">{t('work.nothingReady')}</p>}
          <table className="tl-table delivery-table">
            <tbody>
              {[...orders].map(([id, row]) => (
                <tr key={id}>
                  <td>
                    <Ltr>{row.receiptNo}</Ltr>
                  </td>
                  <td>{row.customer}</td>
                  <td>{t('work.readyCount', { count: row.count })}</td>
                  <td>
                    <Button onClick={() => setOrderId(id)}>{t('work.handover')}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
