import { PhotoButton } from './GarmentPreview';
import { CashChange, cashChange } from './CashChange';
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import type { OrderView, OrderWorkView, Payment, PaymentMethod } from '@tailor/contract';
import { formatAmount, formatDate } from '@tailor/receipts';
import type { Language } from '@tailor/rules';
import { Alert, Badge, Button, Card, Checkbox, Ltr, SelectField, TextField } from '@tailor/ui';
import { ApiError, api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { can, useMe } from '../app/me';
import { BranchRequired } from './BranchRequired';
import { PAYMENT_METHODS } from './OrderEditorPage';
import { MessageList } from './messages/MessageList';
import { ValuesList } from './ValuesList';
import { HandoverCard } from './work/HandoverCard';
import { PieceActions, StatusBadge, stageName } from './work/pieces';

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
    refetchInterval: 5000,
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
        {t('orders.receiptNo')} <Ltr>{o.receiptNo}</Ltr>{' '}
        <Badge tone={o.status === 'ready' ? 'gold' : 'beige'}>
          {t(`orders.statuses.${o.status}`)}
        </Badge>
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
            {can(
              me.data,
              'orders.edit.details',
              'orders.edit.measurements',
              'orders.edit.charges',
            ) && (
              <Link className="tl-button tl-button--secondary" to={`/orders/${o.id}/revise`}>
                {t('orders.editOrder')}
              </Link>
            )}
            {can(me.data, 'orders.create') && <CopyButton orderId={o.id} />}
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
          branchId={o.branch.id}
          charge={full?.lines[i]?.chargePerPiece}
          language={language}
        />
      ))}

      {can(me.data, 'work.update_status') && full && <HandoverCard orderId={o.id} />}
      {full && <PaymentsCard order={full} />}
      <HistoryCard orderId={o.id} />
      <Card title={t('messages.title')}>
        <MessageList orderId={o.id} />
      </Card>
      {can(me.data, 'orders.cancel') && <CancelOrderCard order={o} />}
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

/**
 * One garment line: its values, then each piece with its status, due date and
 * the actions the user may take (TSD "Order details": only permitted actions).
 */
function GarmentCard({
  line,
  branchId,
  charge,
  language,
}: {
  line: OrderWorkView['lines'][number];
  branchId: string;
  charge?: string;
  language: Language;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const queryClient = useQueryClient();
  const name = (language === 'ur' && line.form.nameUr) || line.form.nameEn;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['orders'] });

  return (
    <Card title={`${name} × ${line.quantity}`}>
      {charge && (
        <p>
          {t('orders.chargePerPiece')}: <Ltr>{formatAmount(charge)}</Ltr>
        </p>
      )}
      <ValuesList versionId={line.form.versionId} values={line.values} language={language} />
      {line.instructions && (
        <p>
          <strong>{t('forms.instructions')}:</strong> {line.instructions}
        </p>
      )}
      {line.pieces.map((p) => (
        <section key={p.id} className="piece-row">
          <div className="tl-row">
            <strong>{t('orders.pieceOf', { n: p.pieceNo, count: p.quantity })}</strong>
            <StatusBadge piece={p} />
            {p.late && <Badge tone="red">{t('work.late')}</Badge>}
            {p.dueDate && (
              <span className="tl-muted">
                {t('work.due')}: <Ltr>{formatDate(p.dueDate)}</Ltr>
              </span>
            )}
            {p.stage && p.status !== 'in_stage' && (
              <span className="tl-muted">{stageName(p.stage, t, language)}</span>
            )}
            {p.assigneeName && (
              <span className="tl-muted">
                · {t('work.assignee')}: {p.assigneeName}
              </span>
            )}
            {p.stitchedBy && (
              <span className="tl-muted">
                · {t('work.stitchedBy')}: {p.stitchedBy}
              </span>
            )}
          </div>
          {p.cancelReason && (
            <p className="tl-muted">
              {t('work.cancelled')}: {p.cancelReason}
            </p>
          )}
          {p.alterations.length > 0 && (
            <ul className="alteration-list">
              {p.alterations.map((a) => (
                <li key={a.id}>
                  <strong>{a.requestText}</strong> · {t('work.due')}{' '}
                  <Ltr>{formatDate(a.dueDate)}</Ltr>
                  {a.completedAt ? ` · ${t('work.done')}` : ` · ${t('work.open')}`}
                  {Object.keys(a.changes).length > 0 && (
                    <ValuesList
                      versionId={line.form.versionId}
                      values={a.changes}
                      language={language}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          <FabricPhoto name={line.form.nameEn} values={line.values} piece={p} onChanged={refresh} />
          <PieceActions
            piece={p}
            values={line.values}
            versionId={line.form.versionId}
            branchId={branchId}
            showMoney={can(me.data, 'payments.view')}
            onChanged={refresh}
          />
        </section>
      ))}
    </Card>
  );
}

/**
 * The piece's fabric photo and note (ORD-3). The photo opens through a
 * private link that stops working after five minutes (SEC-4). On a phone the
 * camera opens directly.
 */
function FabricPhoto({
  name,
  values,
  piece,
  onChanged,
}: {
  name: string;
  values: Record<string, unknown>;
  piece: OrderView['lines'][number]['pieces'][number];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const [note, setNote] = useState(piece.fabricNote ?? '');
  const link = useQuery({
    queryKey: ['file-link', piece.fabricFileId],
    queryFn: async () =>
      unwrap(await api.GET('/files/{id}/link', { params: { path: { id: piece.fabricFileId! } } })),
    enabled: !!piece.fabricFileId,
    staleTime: 4 * 60_000,
  });
  const editable =
    (can(me.data, 'orders.create') || can(me.data, 'orders.edit.details')) &&
    !piece.everDelivered &&
    piece.status !== 'cancelled';
  const save = useMutation({
    mutationFn: async (input: { file?: File; clear?: boolean }) => {
      let fileId = input.clear ? null : piece.fabricFileId;
      if (input.file) {
        const body = new FormData();
        body.append('purpose', 'fabric');
        body.append('file', input.file);
        fileId = unwrap(
          await api.POST('/files', {
            params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
            // The generated type describes the fields; the browser sends them as multipart form data.
            body: body as never,
            bodySerializer: (b) => b as unknown as FormData,
          }),
        ).id;
      }
      return unwrap(
        await api.PUT('/work-items/{id}/fabric', {
          params: { path: { id: piece.id } },
          body: { version: piece.version, fileId, note: note.trim() || null },
        }),
      );
    },
    onSuccess: onChanged,
  });

  if (!piece.fabricFileId && !piece.fabricNote && !editable) return null;
  return (
    <div className="fabric">
      {link.data && <PhotoButton name={name} values={values} fabric={link.data.url} />}
      {link.data && (
        <img className="fabric__photo" src={link.data.url} alt={t('orders.fabric.photo')} />
      )}
      {!editable && piece.fabricNote && <p className="tl-muted">{piece.fabricNote}</p>}
      {editable && (
        <div className="tl-row">
          <TextField
            label={t('orders.fabric.note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== (piece.fabricNote ?? '') && save.mutate({})}
          />
          <label className="tl-button tl-button--secondary">
            {piece.fabricFileId ? t('orders.fabric.replace') : t('orders.fabric.add')}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) save.mutate({ file });
              }}
            />
          </label>
          {piece.fabricFileId && (
            <Button variant="ghost" onClick={() => save.mutate({ clear: true })}>
              {t('orders.fabric.remove')}
            </Button>
          )}
        </div>
      )}
      {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
    </div>
  );
}

/** Starts a new draft from this order, every garment copied (ORD-8, acceptance test 9). */
function CopyButton({ orderId }: { orderId: string }) {
  const { t } = useTranslation();
  const branchId = useOutletContext<string | null>();
  const navigate = useNavigate();
  const [key] = useState(newIdempotencyKey);
  const copy = useMutation({
    mutationFn: async (targetBranch: string) =>
      unwrap(
        await api.POST('/orders/{id}/copy', {
          params: { path: { id: orderId }, header: { 'Idempotency-Key': key } },
          body: { branchId: targetBranch },
        }),
      ),
    onSuccess: (draft) => void navigate(`/orders/${draft.id}/edit`),
  });
  if (!branchId) return <BranchRequired />;
  return (
    <>
      <Button variant="secondary" onClick={() => copy.mutate(branchId)} disabled={copy.isPending}>
        {t('orders.copy.button')}
      </Button>
      {copy.error && <Alert kind="error">{errorText(copy.error)}</Alert>}
    </>
  );
}

/** Revisions (ORD-7) and every status change with who made it (WRK-3). */
function HistoryCard({ orderId }: { orderId: string }) {
  const { t, i18n } = useTranslation();
  const language: Language = i18n.language === 'ur' ? 'ur' : 'en';
  const revisions = useQuery({
    queryKey: ['orders', orderId, 'revisions'],
    queryFn: async () =>
      unwrap(await api.GET('/orders/{id}/revisions', { params: { path: { id: orderId } } })),
  });
  const events = useQuery({
    queryKey: ['orders', orderId, 'events'],
    refetchInterval: 5000,
    queryFn: async () =>
      unwrap(await api.GET('/orders/{id}/events', { params: { path: { id: orderId } } })),
  });
  return (
    <Card title={t('work.history')}>
      {revisions.data && revisions.data.items.length > 1 && (
        <>
          <h3>{t('orders.revisions')}</h3>
          <ul>
            {revisions.data.items.slice(1).map((r) => (
              <li key={r.revision}>
                {t('orders.revision')} {r.revision}: {r.reason} ·{' '}
                {r.parts.map((part) => t(`orders.parts.${part}`)).join(', ')} · {r.userName} ·{' '}
                <Ltr>{new Date(r.at).toLocaleString()}</Ltr>
              </li>
            ))}
          </ul>
        </>
      )}
      <table className="tl-table">
        <tbody>
          {events.data?.items.map((e) => (
            <tr key={e.id}>
              <td>
                <Ltr>{new Date(e.at).toLocaleString()}</Ltr>
              </td>
              <td>
                {t(`work.actions.${e.action}`, { defaultValue: e.action })} →{' '}
                {e.toStatus === 'in_stage' && e.stage
                  ? stageName(e.stage, t, language)
                  : t(`orders.pieceStatuses.${e.toStatus}`)}
                {e.reason && <span className="tl-muted"> · {e.reason}</span>}
              </td>
              <td>
                {e.userName}
                {e.stitchedBy && (
                  <span className="tl-muted">
                    {' '}
                    · {t('work.stitchedBy')}: {e.stitchedBy}
                  </span>
                )}
                {e.action === 'assign' && (
                  <span className="tl-muted"> · {e.assigneeName ?? t('work.unassigned')}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** CAN-1: cancel every piece still in work, with what the shop keeps of each started one. */
function CancelOrderCard({ order }: { order: OrderView | OrderWorkView }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [fabricReturned, setFabricReturned] = useState(false);
  const [kept, setKept] = useState<Record<string, string>>({});
  const pieces = order.lines.flatMap((l) =>
    l.pieces.filter((p) => p.allowed.includes('cancel')).map((p) => ({ ...p, line: l })),
  );
  const started = pieces.filter((p) => (p.heldFromStatus ?? p.status) !== 'assigned');
  const cancel = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/orders/{id}/cancel', {
          params: { path: { id: order.id } },
          body: {
            version: order.version,
            reason,
            fabricReturned,
            keptCharges: started.map((p) => ({ pieceId: p.id, amount: kept[p.id] ?? '' })),
          },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });
  if (pieces.length === 0) return null;
  const showMoney = order.view === 'full';
  return (
    <Card title={t('work.cancelOrder')}>
      {!open ? (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t('work.cancelOrder')}
        </Button>
      ) : (
        <>
          <p className="tl-muted">{t('work.cancelOrderHelp')}</p>
          {cancel.error && <Alert kind="error">{errorText(cancel.error)}</Alert>}
          <TextField
            label={t('payments.reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Checkbox
            label={t('work.fabricReturned')}
            checked={fabricReturned}
            onChange={(e) => setFabricReturned(e.target.checked)}
          />
          {showMoney &&
            started.map((p) => (
              <TextField
                key={p.id}
                label={`${t('work.keptCharge')} · ${p.line.form.nameEn} ${t('orders.pieceOf', { n: p.pieceNo, count: p.quantity })}`}
                value={kept[p.id] ?? ''}
                inputMode="decimal"
                dir="ltr"
                onChange={(e) => setKept((k) => ({ ...k, [p.id]: e.target.value }))}
              />
            ))}
          <Button
            variant="danger"
            disabled={
              reason.trim().length < 3 ||
              cancel.isPending ||
              (started.length > 0 && (!showMoney || started.some((p) => !kept[p.id])))
            }
            onClick={() => cancel.mutate()}
          >
            {t('work.cancelOrder')}
          </Button>
        </>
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
export function MoneyForm({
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
  const cash = kind === 'payment' && method === 'cash';
  const change = cashChange(cash, amount, limit);
  const save = useMutation({
    mutationFn: async () => {
      const header = { 'Idempotency-Key': key };
      return kind === 'payment'
        ? unwrap(
            await api.POST('/orders/{id}/payments', {
              params: { path: { id: orderId }, header },
              body: {
                amount: change?.applied ?? amount,
                method,
                reference: cash ? null : reference || null,
              },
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
          hint={`${cash ? t('payments.cashHint') + ' ' : ''}${t('payments.limit')}: ${formatAmount(limit)}`}
          value={amount}
          onChange={(e) => (setAmount(e.target.value), setKey(newIdempotencyKey()))}
          inputMode="decimal"
          dir="ltr"
        />
        <SelectField
          label={t('payments.method')}
          value={method}
          onChange={(e) => {
            setMethod(e.target.value as PaymentMethod);
            setKey(newIdempotencyKey());
          }}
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
      <CashChange value={change} />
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
