import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatAmount } from '@tailor/receipts';
import { formatMoney, parseMoney, type Language } from '@tailor/rules';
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
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState('');
  const [choice, setChoice] = useState<{
    kind: 'credit' | 'discount';
    version: number;
    balance: string;
  } | null>(null);
  const [discount, setDiscount] = useState('');
  const mode =
    choice &&
    choice.version === handover.data?.version &&
    choice.balance === handover.data?.totals.balance
      ? choice.kind
      : null;
  const reset = () => {
    setChoice(null);
    setReason('');
    setDiscount('');
  };
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['orders', orderId] });
    await queryClient.invalidateQueries({ queryKey: ['work-items'] });
    await queryClient.invalidateQueries({ queryKey: ['orders', 'list'] });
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
            ...(mode === 'discount' ? { discount: discount.trim() } : {}),
            ...(mode && reason.trim() ? { reason: reason.trim() } : {}),
          },
        }),
      ),
    onSuccess: async () => {
      setTicked([]);
      reset();
      await refresh();
    },
  });

  const h = handover.data;
  if (!h) return null;

  if (ready.length === 0)
    return deliver.isSuccess && deliver.data.orderId === orderId ? (
      <Alert kind="success">
        <Ltr>{h.receiptNo}</Ltr> · {t(`orders.statuses.${h.status}`)}
      </Alert>
    ) : null;
  const balance = h.totals.balance;
  const owing = !balance.startsWith('-') && balance !== '0.00';
  const due = owing ? parseMoney(balance)! : 0n;
  const available = parseMoney(h.totals.activeCharges)! - parseMoney(h.totals.discountUsed)!;
  const maximum = available < due ? available : due;
  const mayDiscount = can(me.data, 'orders.edit.charges') && maximum > 0n;
  const extra = mode === 'discount' ? (parseMoney(discount) ?? 0n) : 0n;
  const invalid = mode === 'discount' && (extra <= 0n || extra > maximum);
  const credit = due > extra;
  const choose = (kind: 'credit' | 'discount') => {
    reset();
    setChoice({ kind, version: h.version, balance });
    if (kind === 'discount') setDiscount(formatMoney(maximum));
  };
  const balanceDue = deliver.error instanceof ApiError && deliver.error.code === 'BALANCE_DUE';

  return (
    <Card title={t('work.handover')}>
      <p>
        {t('orders.total')} <Ltr>{formatAmount(h.totals.total)}</Ltr> · {t('orders.paid')}{' '}
        <Ltr>{formatAmount(h.totals.paid)}</Ltr>
      </p>
      <p>
        {t('orders.outstanding')} ({h.currency}):{' '}
        <Ltr>{formatAmount(owing ? balance : '0.00')}</Ltr>
      </p>
      {owing && !h.mayDeliverWithBalance && !mayDiscount && (
        <Alert kind="info">{t('work.balanceFirst')}</Alert>
      )}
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
      {owing && !mode && can(me.data, 'payments.record') && (
        <MoneyForm
          kind="payment"
          orderId={orderId}
          limit={balance}
          onEditing={setEditing}
          onDone={refresh}
        />
      )}
      {owing && !mode && !editing && (
        <div className="tl-row">
          {mayDiscount && (
            <Button variant="secondary" onClick={() => choose('discount')}>
              {t('work.discountDelivery')}
            </Button>
          )}
          {h.mayDeliverWithBalance && (
            <Button variant="secondary" onClick={() => choose('credit')}>
              {t('work.credit')}
            </Button>
          )}
        </div>
      )}
      {mode && (
        <section className="piece-panel">
          {mode === 'discount' && (
            <>
              <TextField
                label={t('work.extraDiscount')}
                value={discount}
                dir="ltr"
                inputMode="decimal"
                onChange={(e) => setDiscount(e.target.value)}
              />
              {invalid ? (
                <Alert kind="error">
                  {t('work.discountLimit', { max: formatAmount(formatMoney(maximum)) })}
                </Alert>
              ) : (
                <p aria-live="polite">
                  {t('work.afterDiscount')} ({h.currency}):{' '}
                  <strong>
                    <Ltr>{formatAmount(formatMoney(due - extra))}</Ltr>
                  </strong>
                </p>
              )}
            </>
          )}
          {credit && !invalid && (
            <Alert kind="info">
              {t(h.mayDeliverWithBalance ? 'work.creditNote' : 'work.discountOnly')}
            </Alert>
          )}
          <TextField
            label={t(
              mode === 'credit'
                ? 'work.balanceReason'
                : credit
                  ? 'work.combinedReason'
                  : 'work.discountReason',
            )}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button variant="secondary" disabled={deliver.isPending} onClick={reset}>
            {t('common.cancel')}
          </Button>
        </section>
      )}
      {deliver.error && (
        <Alert kind="error">
          {balanceDue ? t('errors.BALANCE_DUE') : errorText(deliver.error)}
        </Alert>
      )}
      {(!owing || mode) && (
        <Button
          disabled={
            selected.length === 0 ||
            deliver.isPending ||
            (owing &&
              (!mode ||
                invalid ||
                (credit && !h.mayDeliverWithBalance) ||
                reason.trim().length < 3))
          }
          onClick={() => deliver.mutate()}
        >
          {t(
            mode === 'credit'
              ? 'work.confirmCredit'
              : mode === 'discount'
                ? credit
                  ? 'work.combined'
                  : 'work.discountAndDeliver'
                : ready.length === 1
                  ? 'work.deliverOne'
                  : 'work.handOver',
          )}
        </Button>
      )}
    </Card>
  );
}
