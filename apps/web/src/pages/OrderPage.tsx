import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { OrderView, OrderWorkView, Payment, PaymentMethod } from '@tailor/contract';
import { formatAmount, formatDate } from '@tailor/receipts';
import {
  fieldLabel,
  formatMeasurement,
  type FieldValue,
  type FormVersionDefinition,
  type Language,
} from '@tailor/rules';
import { Alert, Badge, Button, Card, Ltr, SelectField, TextField } from '@tailor/ui';
import { ApiError, api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { can, useMe } from '../app/me';
import { PAYMENT_METHODS } from './OrderEditorPage';

/**
 * Order details (TSD "Other screens"): garments and pieces, then payments.
 * Only actions the user may take are shown. Users without payments.view get
 * the work view from the API, which has no amounts at all.
 */
export function OrderPage() {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const [params] = useSearchParams();
  const me = useMe();
  const order = useQuery({
    queryKey: ['orders', id],
    queryFn: async () => unwrap(await api.GET('/orders/{id}', { params: { path: { id: id! } } })),
  });
  const language: Language = i18n.language === 'ur' ? 'ur' : 'en';

  if (order.error) return <Alert kind="error">{errorText(order.error)}</Alert>;
  const o = order.data as OrderView | OrderWorkView | undefined;
  if (!o || !me.data) return null;
  if (o.status === 'draft')
    return (
      <Alert kind="info">
        {t('orders.isDraft')} <Link to={`/orders/${o.id}/edit`}>{t('orders.editDraft')}</Link>
      </Alert>
    );
  const full = o.view === 'full' ? o : null;

  return (
    <>
      <h1 className="page-title">
        {t('orders.receiptNo')} <Ltr>{o.receiptNo}</Ltr>
      </h1>
      {params.get('submitted') && (
        <Alert kind="success">{t('orders.submitted', { no: o.receiptNo })}</Alert>
      )}

      <Card
        actions={
          <div className="tl-row">
            {full && (
              <Link
                className="tl-button tl-button--secondary"
                to={`/orders/${o.id}/print/customer`}
              >
                {t('orders.printCustomer')}
              </Link>
            )}
            {can(me.data, 'orders.view', 'work.view_all') && (
              <Link className="tl-button tl-button--secondary" to={`/orders/${o.id}/print/tailor`}>
                {t('orders.printTailor')}
              </Link>
            )}
          </div>
        }
      >
        <table className="tl-table">
          <tbody>
            <Row label={t('orders.customer')}>
              <Link to={`/customers/${o.customer.id}`}>{o.customer.name}</Link> ·{' '}
              <Ltr>{o.customer.phone}</Ltr>
            </Row>
            <Row label={t('shell.branch')}>{o.branch.name}</Row>
            <Row label={t('orders.booked')}>
              <Ltr>{o.bookedAt && formatDate(o.bookedAt)}</Ltr>
            </Row>
            <Row label={t('orders.trialDate')}>
              <Ltr>{formatDate(o.trialDate)}</Ltr>
            </Row>
            <Row label={t('orders.deliveryDate')}>
              <Ltr>{formatDate(o.deliveryDate)}</Ltr>
            </Row>
            {o.revision > 1 && <Row label={t('orders.revision')}>{o.revision}</Row>}
            {o.notes && <Row label={t('orders.notes')}>{o.notes}</Row>}
          </tbody>
        </table>
      </Card>

      {o.lines.map((line, i) => (
        <GarmentCard
          key={line.id}
          line={line}
          charge={full?.lines[i]?.chargePerPiece}
          language={language}
        />
      ))}

      {full && <PaymentsCard order={full} />}
      {can(me.data, 'orders.delete') && <DeleteCard orderId={o.id} />}
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr>
      <th>{label}</th>
      <td>{children}</td>
    </tr>
  );
}

/** One garment line with its values and pieces. The form version gives the labels. */
function GarmentCard({
  line,
  charge,
  language,
}: {
  line: OrderWorkView['lines'][number];
  charge?: string;
  language: Language;
}) {
  const { t } = useTranslation();
  const version = useQuery({
    queryKey: ['form-versions', line.form.versionId],
    queryFn: async () =>
      unwrap(
        await api.GET('/form-versions/{id}', { params: { path: { id: line.form.versionId } } }),
      ),
    staleTime: Infinity,
  });
  const definition = version.data?.definition as unknown as FormVersionDefinition | undefined;
  const values = line.values as Record<string, FieldValue>;
  const name = (language === 'ur' && line.form.nameUr) || line.form.nameEn;

  return (
    <Card title={`${name} × ${line.quantity}`}>
      {charge && (
        <p>
          {t('orders.chargePerPiece')}: <Ltr>{formatAmount(charge)}</Ltr>
        </p>
      )}
      <div className="tl-row">
        {line.pieces.map((p) => (
          <Badge key={p.id} tone="beige">
            {t('orders.pieceOf', { n: p.pieceNo, count: p.quantity })} ·{' '}
            {t(`orders.pieceStatuses.${p.status}`)}
          </Badge>
        ))}
      </div>
      {definition && (
        <dl className="values-list">
          {definition.groups
            .flatMap((g) => g.fields)
            .filter((f) => values[f.key] !== undefined && f.type !== 'image')
            .map((f) => {
              const v = values[f.key]!;
              const option = (k: string) => {
                const found = f.options.find((o) => o.key === k);
                return found ? fieldLabel(found, language) : k;
              };
              const shown =
                typeof v === 'boolean'
                  ? t(v ? 'customers.yes' : 'customers.no')
                  : Array.isArray(v)
                    ? v.map(option).join(', ')
                    : typeof v === 'object'
                      ? formatMeasurement(v.value, v.unit)
                      : f.type === 'single_choice'
                        ? option(v)
                        : v;
              return (
                <div key={f.key}>
                  <dt>{fieldLabel(f, language)}</dt>
                  <dd>
                    <Ltr>{shown}</Ltr>
                  </dd>
                </div>
              );
            })}
        </dl>
      )}
      {line.instructions && (
        <p>
          <strong>{t('forms.instructions')}:</strong> {line.instructions}
        </p>
      )}
    </Card>
  );
}

/** Totals, the payment history and the money actions (PAY-2 to PAY-7). */
function PaymentsCard({ order }: { order: OrderView }) {
  const { t } = useTranslation();
  const me = useMe();
  const queryClient = useQueryClient();
  const payments = useQuery({
    queryKey: ['orders', order.id, 'payments'],
    queryFn: async () =>
      unwrap(await api.GET('/orders/{id}/payments', { params: { path: { id: order.id } } })),
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['orders', order.id] });
  };
  const balance = order.totals.balance;
  const refundDue = balance.startsWith('-');

  return (
    <Card title={t('orders.payment')}>
      <table className="tl-table totals">
        <tbody>
          <Row label={t('orders.charges')}>
            <Ltr>{formatAmount(order.totals.activeCharges)}</Ltr>
          </Row>
          <Row label={t('orders.discount')}>
            <Ltr>{formatAmount(order.totals.discountUsed)}</Ltr>
          </Row>
          <Row label={`${t('orders.total')} (${order.currency})`}>
            <Ltr>{formatAmount(order.totals.total)}</Ltr>
          </Row>
          <Row label={t('orders.paid')}>
            <Ltr>{formatAmount(order.totals.paid)}</Ltr>
          </Row>
          <tr className="is-strong">
            <th>{refundDue ? t('orders.refundDue') : t('orders.outstanding')}</th>
            <td>
              <Ltr>{formatAmount(refundDue ? balance.slice(1) : balance)}</Ltr>
            </td>
          </tr>
        </tbody>
      </table>

      <h3>{t('payments.history')}</h3>
      <table className="tl-table">
        <thead>
          <tr>
            <th>{t('payments.when')}</th>
            <th>{t('payments.type')}</th>
            <th>{t('payments.amount')}</th>
            <th>{t('payments.method')}</th>
            <th>{t('payments.by')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {payments.data?.items.map((p) => (
            <PaymentRow key={p.id} payment={p} onChanged={refresh} />
          ))}
        </tbody>
      </table>

      {can(me.data, 'payments.record') && !refundDue && balance !== '0.00' && (
        <MoneyForm kind="payment" orderId={order.id} limit={balance} onDone={refresh} />
      )}
      {can(me.data, 'payments.refund') && order.totals.paid !== '0.00' && (
        <MoneyForm kind="refund" orderId={order.id} limit={order.totals.paid} onDone={refresh} />
      )}
    </Card>
  );
}

function PaymentRow({ payment, onChanged }: { payment: Payment; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const me = useMe();
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  const [key] = useState(newIdempotencyKey);
  const reverse = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/payments/{id}/reverse', {
          params: { path: { id: payment.id }, header: { 'Idempotency-Key': key } },
          body: { reason },
        }),
      ),
    onSuccess: onChanged,
  });
  const canReverse =
    can(me.data, 'payments.reverse') && payment.type !== 'reversal' && !payment.reversedById;

  return (
    <tr className={payment.reversedById ? 'is-reversed' : undefined}>
      <td>
        <Ltr>{new Date(payment.at).toLocaleString()}</Ltr>
      </td>
      <td>
        {t(`payments.types.${payment.type}`)}
        {payment.reason && <span className="tl-muted"> · {payment.reason}</span>}
      </td>
      <td>
        <Ltr>{formatAmount(payment.amount)}</Ltr>
      </td>
      <td>
        {payment.method && t(`payments.methods.${payment.method}`)}
        {payment.reference && (
          <>
            {' · '}
            <Ltr>{payment.reference}</Ltr>
          </>
        )}
      </td>
      <td>{payment.userName}</td>
      <td>
        {canReverse && !open && (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {t('payments.reverse')}
          </Button>
        )}
        {open && (
          <div className="tl-row">
            <TextField
              label={t('payments.reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              variant="danger"
              disabled={reason.trim().length < 3 || reverse.isPending}
              onClick={() => reverse.mutate()}
            >
              {t('payments.reverse')}
            </Button>
          </div>
        )}
        {reverse.error && <Alert kind="error">{errorText(reverse.error)}</Alert>}
      </td>
    </tr>
  );
}

/** Take a payment (PAY-3 to PAY-5) or give a refund (PAY-6). */
function MoneyForm({
  kind,
  orderId,
  limit,
  onDone,
}: {
  kind: 'payment' | 'refund';
  orderId: string;
  limit: string;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const save = useMutation({
    mutationFn: async () => {
      const header = { 'Idempotency-Key': key };
      return kind === 'payment'
        ? unwrap(
            await api.POST('/orders/{id}/payments', {
              params: { path: { id: orderId }, header },
              body: { amount, method, reference: reference || null },
            }),
          )
        : unwrap(
            await api.POST('/orders/{id}/refunds', {
              params: { path: { id: orderId }, header },
              body: { amount, method, reference: reference || null, reason },
            }),
          );
    },
    onSuccess: async () => {
      setAmount('');
      setReference('');
      setReason('');
      setKey(newIdempotencyKey());
      await onDone();
    },
  });
  const tooHigh = save.error instanceof ApiError && save.error.code === 'AMOUNT_TOO_HIGH';

  return (
    <section className="money-form">
      <h3>{kind === 'payment' ? t('payments.take') : t('payments.refund')}</h3>
      {save.error && (
        <Alert kind="error">
          {errorText(save.error)}
          {tooHigh && (
            <>
              {' '}
              {t('payments.limit')}: <Ltr>{formatAmount(limit)}</Ltr>
            </>
          )}
        </Alert>
      )}
      <div className="tl-grid">
        <TextField
          label={t('payments.amount')}
          hint={`${t('payments.limit')}: ${formatAmount(limit)}`}
          value={amount}
          onChange={(e) => (setAmount(e.target.value), setKey(newIdempotencyKey()))}
          inputMode="decimal"
          dir="ltr"
        />
        <SelectField
          label={t('payments.method')}
          value={method}
          onChange={(e) => setMethod(e.target.value as PaymentMethod)}
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`payments.methods.${m}`) }))}
        />
        {method !== 'cash' && (
          <TextField
            label={t('payments.reference')}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        )}
        {kind === 'refund' && (
          <TextField
            label={t('payments.reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </div>
      <Button
        variant={kind === 'refund' ? 'danger' : 'primary'}
        disabled={!amount || save.isPending || (kind === 'refund' && reason.trim().length < 3)}
        onClick={() => save.mutate()}
      >
        {kind === 'payment' ? t('payments.record') : t('payments.refund')}
      </Button>
    </section>
  );
}

/** Hide a mistaken order (DEL-1). Payments must be reversed first (DEL-2). */
function DeleteCard({ orderId }: { orderId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/orders/{id}/delete', {
          params: { path: { id: orderId } },
          body: { reason },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      void navigate('/orders');
    },
  });
  return (
    <Card title={t('orders.delete')}>
      <p className="tl-muted">{t('orders.deleteHelp')}</p>
      {remove.error && <Alert kind="error">{errorText(remove.error)}</Alert>}
      <div className="tl-row">
        <TextField
          label={t('payments.reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button
          variant="danger"
          disabled={reason.trim().length < 3 || remove.isPending}
          onClick={() => remove.mutate()}
        >
          {t('orders.delete')}
        </Button>
      </div>
    </Card>
  );
}
