import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatAmount } from '@tailor/receipts';
import type { Language } from '@tailor/rules';
import { Alert, Button, Card, Checkbox, Ltr, TextField } from '@tailor/ui';
import { ApiError, api, errorText, unwrap } from '../../api/client';
import { can, useMe } from '../../app/me';
import { MoneyForm } from '../OrderPage';

/**
 * Hand over pieces (TSD "Delivery": tick the pieces, take the balance, hand
 * over). Shop owner's decision C5: the whole balance is due at the first
 * pickup. Users who may deliver with a balance give a reason instead.
 */
export function HandoverCard({ orderId }: { orderId: string }) {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const language: Language = i18n.language === 'ur' ? 'ur' : 'en';
  const queryClient = useQueryClient();
  const handover = useQuery({
    queryKey: ['orders', orderId, 'handover'],
    refetchInterval: 5000,
    queryFn: async () =>
      unwrap(await api.GET('/orders/{id}/handover', { params: { path: { id: orderId } } })),
  });
  const [ticked, setTicked] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['orders', orderId] });
    await queryClient.invalidateQueries({ queryKey: ['work-items'] });
  };
  const ready = handover.data?.pieces.filter((p) => p.status === 'ready_for_delivery') ?? [];
  const selected =
    ready.length === 1 ? [ready[0]!.id] : ticked.filter((id) => ready.some((p) => p.id === id));
  const deliver = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/orders/{id}/deliveries', {
          params: { path: { id: orderId } },
          body: {
            version: handover.data!.version,
            pieceIds: selected,
            ...(reason.trim() ? { reason: reason.trim() } : {}),
          },
        }),
      ),
    onSuccess: async () => {
      setTicked([]);
      setReason('');
      await refresh();
    },
  });

  const h = handover.data;
  if (!h) return null;

  if (ready.length === 0) return null;
  const balance = h.totals.balance;
  const owing = !balance.startsWith('-') && balance !== '0.00';
  const balanceDue = deliver.error instanceof ApiError && deliver.error.code === 'BALANCE_DUE';

  return (
    <Card title={t('work.handover')}>
      <p>
        {t('orders.outstanding')} ({h.currency}):{' '}
        <Ltr>{formatAmount(owing ? balance : '0.00')}</Ltr>
      </p>
      {owing && !h.mayDeliverWithBalance && <Alert kind="info">{t('work.balanceFirst')}</Alert>}
      {ready.map((p) => {
        const name = (language === 'ur' && p.form.nameUr) || p.form.nameEn;
        if (ready.length === 1)
          return (
            <p key={p.id}>
              <strong>{name}</strong> · {t('orders.pieceOf', { n: p.pieceNo, count: p.quantity })}
            </p>
          );
        return (
          <Checkbox
            key={p.id}
            label={`${name} · ${t('orders.pieceOf', { n: p.pieceNo, count: p.quantity })}`}
            checked={ticked.includes(p.id)}
            onChange={(e) =>
              setTicked((list) =>
                e.target.checked ? [...list, p.id] : list.filter((x) => x !== p.id),
              )
            }
          />
        );
      })}
      {owing && can(me.data, 'payments.record') && (
        <MoneyForm kind="payment" orderId={orderId} limit={balance} onDone={refresh} />
      )}
      {owing && h.mayDeliverWithBalance && (
        <TextField
          label={t('work.balanceReason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      )}
      {deliver.error && (
        <Alert kind="error">
          {balanceDue ? t('errors.BALANCE_DUE') : errorText(deliver.error)}
        </Alert>
      )}
      <Button
        disabled={
          selected.length === 0 ||
          deliver.isPending ||
          (owing && (!h.mayDeliverWithBalance || reason.trim().length < 3))
        }
        onClick={() => deliver.mutate()}
      >
        {t(ready.length === 1 ? 'work.deliverOne' : 'work.handOver')}
      </Button>
    </Card>
  );
}
