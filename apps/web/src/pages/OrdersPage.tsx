import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Alert, Badge, Card, Ltr, TextField } from '@tailor/ui';
import { formatDate } from '@tailor/receipts';
import { api, errorText, unwrap } from '../api/client';

/**
 * Orders of the user's branches, newest first. Search by receipt number,
 * whatever separator or zeros are typed, or by customer name or phone.
 * The list shows no amounts.
 */
export function OrdersPage() {
  const { t, i18n } = useTranslation();
  // The scan page sends a typed receipt number here as ?q=.
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const orders = useQuery({
    queryKey: ['orders', 'list', q.trim()],
    queryFn: async () =>
      unwrap(
        await api.GET('/orders', { params: { query: { q: q.trim() || undefined, limit: 100 } } }),
      ),
  });

  return (
    <>
      <h1 className="page-title">{t('menu.orders')}</h1>
      <Card>
        <TextField
          label={t('orders.search')}
          hint={t('orders.searchHint')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {orders.error && <Alert kind="error">{errorText(orders.error)}</Alert>}
        <table className="tl-table">
          <thead>
            <tr>
              <th>{t('orders.receiptNo')}</th>
              <th>{t('orders.customer')}</th>
              <th>{t('orders.garments')}</th>
              <th>{t('orders.deliveryDate')}</th>
              <th>{t('orders.status')}</th>
            </tr>
          </thead>
          <tbody>
            {orders.data?.items.map((o) => (
              <tr key={o.id}>
                <td>
                  <Link to={o.status === 'draft' ? `/orders/${o.id}/edit` : `/orders/${o.id}`}>
                    {o.receiptNo ? <Ltr>{o.receiptNo}</Ltr> : t('orders.draft')}
                  </Link>
                </td>
                <td>
                  {o.customer.name} · <Ltr>{o.customer.phone}</Ltr>
                </td>
                <td>
                  {o.garments
                    .map(
                      (g) =>
                        `${i18n.language === 'ur' && g.nameUr ? g.nameUr : g.nameEn} × ${g.quantity}`,
                    )
                    .join(', ')}
                </td>
                <td>
                  <Ltr>{formatDate(o.deliveryDate)}</Ltr>
                </td>
                <td>
                  <Badge tone={o.status === 'draft' ? 'beige' : 'gold'}>
                    {t(`orders.statuses.${o.status}`)}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders.data?.items.length === 0 && <p className="tl-muted">{t('orders.none')}</p>}
      </Card>
    </>
  );
}
