import { PreviousOrders } from './PreviousOrders';
import { GarmentCharge } from './GarmentCharge';
import { GarmentPreview } from './GarmentPreview';
import { CashChange, cashChange } from './CashChange';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useOutletContext, useParams } from 'react-router';
import type { CopySource, Customer, OrderDraft, OrderView, PaymentMethod } from '@tailor/contract';
import {
  checkFormValues,
  computeTotals,
  formatMoney,
  parseMoney,
  type FormCheck,
  type FormVersionDefinition,
  type Language,
  type MeasurementUnit,
} from '@tailor/rules';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Ltr,
  SelectField,
  TextAreaField,
  TextField,
} from '@tailor/ui';
import { ApiError, api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { can, useMe } from '../app/me';
import { BranchRequired } from './BranchRequired';
import i18n from '../i18n';
import { CustomerForm } from './CustomerForm';
import { FormFields } from './FormPreview';

type LineValues = NonNullable<OrderDraft['lines']>[number]['values'];

export const PAYMENT_METHODS: PaymentMethod[] = [
  'cash',
  'bank_transfer',
  'card',
  'mobile_wallet',
  'other',
];

/** One garment line while it is being typed. */
interface Line {
  /** Local key for React; not sent. */
  key: string;
  formId: string;
  versionId: string;
  nameEn: string;
  nameUr: string | null;
  definition: FormVersionDefinition;
  quantity: string;
  charge: string;
  values: Record<string, unknown>;
  instructions: string;
  /** Where copied values came from (ORD-8); null for a new garment. */
  copy: CopySource | null;
  /** The copied values are highlighted until someone presses "Values checked". */
  copyPending: boolean;
}

/**
 * New order and draft editing (S5, ORD-1 to ORD-6, TSD "New order").
 *
 * Totals are previewed with the same rules the server uses; the server
 * checks everything again. Submit saves the draft, then locks it and issues
 * the receipt number. Each attempt keeps its Idempotency-Key, so pressing
 * Submit twice, or retrying on a weak connection, creates one order.
 */
export function OrderEditorPage() {
  const { t, i18n } = useTranslation();
  const { id: draftId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  const language: Language = i18n.language === 'ur' ? 'ur' : 'en';

  const settings = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: async () => unwrap(await api.GET('/settings/shop')),
  });
  const forms = useQuery({
    queryKey: ['forms', 'usable'],
    refetchInterval: 30000,
    queryFn: async () =>
      unwrap(await api.GET('/forms', { params: { query: { usable: true, limit: 200 } } })),
  });
  const unit: MeasurementUnit = settings.data?.unit === 'cm' ? 'cm' : 'inch';

  const [orderId, setOrderId] = useState<string | null>(draftId ?? null);
  const [version, setVersion] = useState<number | null>(null);
  const [customer, setCustomer] = useState<Pick<Customer, 'id' | 'name' | 'phone'> | null>(null);
  const [trialDate, setTrialDate] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [discount, setDiscount] = useState('');
  const [advance, setAdvance] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [enteredLines, setLines] = useState<Line[]>([]);
  const [checks, setChecks] = useState<Record<string, FormCheck>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [savedNote, setSavedNote] = useState(false);
  // One key per intended change, reused if the same change is retried.
  const keys = useRef({ create: newIdempotencyKey(), submit: newIdempotencyKey() });

  // Editing a draft: load it and the form versions its lines use.
  const draft = useQuery({
    queryKey: ['orders', draftId],
    enabled: !!draftId,
    queryFn: async () =>
      unwrap(await api.GET('/orders/{id}', { params: { path: { id: draftId! } } })) as OrderView,
  });
  useEffect(() => {
    const order = draft.data;
    if (!order || version !== null) return;
    void (async () => {
      const loaded = await Promise.all(
        order.lines.map(async (line) => {
          const v = unwrap(
            await api.GET('/form-versions/{id}', { params: { path: { id: line.form.versionId } } }),
          );
          return {
            key: line.id,
            formId: line.form.formId,
            versionId: v.id,
            nameEn: v.nameEn,
            nameUr: v.nameUr,
            definition: v.definition as unknown as FormVersionDefinition,
            quantity: String(line.quantity),
            charge: line.chargePerPiece ?? '',
            values: line.values as Record<string, unknown>,
            instructions: line.instructions ?? '',
            copy: line.copy,
            copyPending: line.copy !== null,
          };
        }),
      );
      setLines(loaded);
      setCustomer(order.customer);
      setTrialDate(order.trialDate ?? '');
      setDeliveryDate(order.deliveryDate ?? '');
      setDiscount(order.discount === '0.00' ? '' : (order.discount ?? ''));
      setAdvance(order.advance?.amount ?? '');
      setMethod(order.advance?.method ?? 'cash');
      setReference(order.advance?.reference ?? '');
      setNotes(order.notes ?? '');
      setVersion(order.version);
    })();
  }, [draft.data, version]);

  // A change after a failed attempt is a new intended change.
  const touch = () => {
    keys.current = { create: newIdempotencyKey(), submit: newIdempotencyKey() };
    setConfirmed(false);
    setSavedNote(false);
  };
  const updateLine = (key: string, change: Partial<Line>) => {
    touch();
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
    setChecks((c) => ({ ...c, [key]: undefined as unknown as FormCheck }));
  };

  function addGarment(formId: string) {
    const form = forms.data?.items.find((f) => f.id === formId);
    if (!form?.published) return;
    touch();
    setLines((all) => [
      ...all,
      {
        key: crypto.randomUUID(),
        formId,
        versionId: form.published!.id,
        nameEn: form.published!.nameEn,
        nameUr: form.published!.nameUr,
        definition: form.published!.definition as unknown as FormVersionDefinition,
        quantity: '1',
        charge: form.defaultCharge ?? '',
        values: {},
        instructions: '',
        copy: null,
        copyPending: false,
      },
    ]);
  }

  const lines = useMemo(
    () =>
      enteredLines.map((line) => {
        const price = forms.data?.items.find((f) => f.id === line.formId)?.defaultCharge;
        return price !== undefined && line.charge !== price ? { ...line, charge: price } : line;
      }),
    [enteredLines, forms.data],
  );

  // Preview of the totals with the shared rules (PAY-1, PAY-2).
  const preview = useMemo(() => {
    const pieces = lines.flatMap((l) =>
      Array.from({ length: Math.max(0, Number(l.quantity) || 0) }, () => ({
        charge: parseMoney(l.charge || '0') ?? 0n,
        cancelled: false,
        keptCancelCharge: 0n,
      })),
    );
    const totals = computeTotals({
      pieces,
      alterationCharges: [],
      discount: parseMoney(discount || '0') ?? 0n,
      entries: [],
    });
    const paidNow = parseMoney(advance || '0') ?? 0n;
    const change = cashChange(method === 'cash', advance, formatMoney(totals.total));
    return { ...totals, change, afterAdvance: change ? 0n : totals.total - paidNow };
  }, [lines, discount, advance, method]);

  const branchId = useOutletContext<string | null>();
  const missingBranch = !orderId && !branchId;
  function body(): Omit<OrderDraft, 'branchId'> {
    return {
      customerId: customer!.id,
      trialDate: trialDate || null,
      deliveryDate: deliveryDate || null,
      discount: discount || '0',
      advance:
        advance && preview.change?.applied !== '0.00'
          ? {
              amount: preview.change?.applied ?? advance,
              method,
              reference: method === 'cash' ? null : reference || null,
            }
          : null,
      notes: notes || null,
      lines: lines.map((l) => ({
        formVersionId: l.versionId,
        quantity: Number(l.quantity) || 1,
        chargePerPiece: l.charge || '0',
        values: l.values as LineValues,
        instructions: l.instructions || null,
        // Tells the server the copied values are not checked yet.
        ...(l.copyPending && l.copy ? { copiedFromLineId: l.copy.fromLineId } : {}),
      })),
    };
  }

  /** Creates the draft, or saves changes to it. Returns its ID and version. */
  async function saveDraft(): Promise<{ id: string; version: number }> {
    const data = body();
    if (!orderId) {
      if (!branchId) throw new Error(t('orders.branchRequired'));
      const created = unwrap(
        await api.POST('/orders', {
          params: { header: { 'Idempotency-Key': keys.current.create } },
          body: { ...data, branchId },
        }),
      );
      setOrderId(created.id);
      setVersion(created.version);
      return created;
    }

    const saved = unwrap(
      await api.PATCH('/orders/{id}', {
        params: { path: { id: orderId } },
        body: { ...data, version: version! },
      }),
    );
    setVersion(saved.version);
    return saved;
  }

  async function run(submit: boolean) {
    setError(null);
    if (submit) {
      if (lines.some((l) => l.copyPending)) return setError(new Error('copy'));
      // Check every garment first, as the server will (FRM-6, FRM-7).
      const results = Object.fromEntries(
        lines.map((l) => [l.key, checkFormValues(l.definition, l.values)]),
      );
      setChecks(results);
      const all = Object.values(results);
      if (all.some((c) => c.errors.length > 0)) return setError(new Error('fix'));
      if (all.some((c) => c.warnings.length > 0) && !confirmed) return;
    }
    setBusy(true);
    try {
      const saved = await saveDraft();
      if (!submit) {
        setSavedNote(true);
        await queryClient.invalidateQueries({ queryKey: ['orders'] });
        return;
      }
      const done = unwrap(
        await api.POST('/orders/{id}/submit', {
          params: { path: { id: saved.id }, header: { 'Idempotency-Key': keys.current.submit } },
          body: { version: saved.version },
        }),
      );
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      void navigate(`/orders/${done.id}?submitted=1`);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  if (!me.data) return null;
  if (draftId && draft.error) return <Alert kind="error">{errorText(draft.error)}</Alert>;
  const warnings = Object.values(checks).some(
    (c) => c && c.errors.length === 0 && c.warnings.length > 0,
  );
  const fieldErrors = error instanceof ApiError ? (error.problem.errors ?? []) : [];

  return (
    <>
      <h1 className="page-title">{draftId ? t('orders.editDraft') : t('menu.newOrder')}</h1>

      {missingBranch && <BranchRequired />}
      <CustomerPicker customer={customer} onPick={(c) => (touch(), setCustomer(c))} />

      {customer && branchId && !orderId && can(me.data, 'customers.view') && (
        <PreviousOrders
          key={customer.id + branchId}
          customerId={customer.id}
          branchId={branchId}
          dirty={!!(lines.length || notes || advance || discount || deliveryDate || trialDate)}
        />
      )}
      <div className="order-layout">
        <div>
          {lines.map((line, i) => (
            <Card
              key={line.key}
              title={`${language === 'ur' && line.nameUr ? line.nameUr : line.nameEn}`}
              actions={
                <Button
                  variant="secondary"
                  onClick={() => (
                    touch(),
                    setLines((all) => all.filter((l) => l.key !== line.key))
                  )}
                >
                  {t('orders.removeGarment')}
                </Button>
              }
            >
              <div className="tl-grid">
                <TextField
                  label={t('orders.quantity')}
                  value={line.quantity}
                  onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                  inputMode="numeric"
                  dir="ltr"
                  error={fieldErrorFor(fieldErrors, `lines/${i}/quantity`)}
                />
                <TextField
                  label={t('orders.chargePerPiece')}
                  readOnly={
                    forms.data?.items.find((f) => f.id === line.formId)?.defaultCharge !== undefined
                  }
                  hint={
                    forms.data?.items.find((f) => f.id === line.formId)?.defaultCharge !== undefined
                      ? t('prices.discount')
                      : undefined
                  }
                  value={line.charge}
                  onChange={(e) => updateLine(line.key, { charge: e.target.value })}
                  inputMode="decimal"
                  dir="ltr"
                  error={fieldErrorFor(fieldErrors, `lines/${i}/chargePerPiece`)}
                />
              </div>
              {can(me.data, 'forms.manage', 'orders.edit.charges') &&
                forms.data?.items
                  .filter((f) => f.id === line.formId)
                  .map((f) => <GarmentCharge key={f.id} form={f} />)}
              {line.copyPending && line.copy && (
                <CopyNotice
                  copy={line.copy}
                  onUse={(values) => updateLine(line.key, { values })}
                  onChecked={() => updateLine(line.key, { copyPending: false })}
                />
              )}
              <div className="garment-layout">
                <div
                  onKeyDown={enterMovesOn}
                  className={line.copyPending ? 'copied-values' : undefined}
                >
                  <FormFields
                    definition={line.definition}
                    language={language}
                    unit={unit}
                    values={line.values}
                    onChange={(key, value) =>
                      updateLine(line.key, { values: { ...line.values, [key]: value } })
                    }
                    check={checks[line.key]}
                  />
                </div>
                <GarmentPreview
                  name={line.nameEn}
                  language={language}
                  definition={line.definition}
                  values={line.values}
                  unit={unit}
                />
              </div>
              <TextAreaField
                label={t('forms.instructions')}
                value={line.instructions}
                onChange={(e) => updateLine(line.key, { instructions: e.target.value })}
              />
            </Card>
          ))}

          <Card title={t('orders.addGarment')}>
            <SelectField
              label={t('orders.garment')}
              value=""
              onChange={(e) => addGarment(e.target.value)}
              options={[
                { value: '', label: '—' },
                ...(forms.data?.items ?? [])
                  .filter((f) => f.published)
                  .map((f) => ({
                    value: f.id,
                    label: language === 'ur' && f.nameUr ? f.nameUr : f.nameEn,
                  })),
              ]}
            />
          </Card>

          <Card title={t('orders.datesAndNotes')}>
            <div className="tl-grid">
              <TextField
                label={t('orders.trialDate')}
                type="date"
                value={trialDate}
                onChange={(e) => (touch(), setTrialDate(e.target.value))}
                error={fieldErrorFor(fieldErrors, 'trialDate')}
              />
              <TextField
                label={`${t('orders.deliveryDate')} *`}
                type="date"
                value={deliveryDate}
                onChange={(e) => (touch(), setDeliveryDate(e.target.value))}
                error={fieldErrorFor(fieldErrors, 'deliveryDate')}
              />
            </div>
            <TextAreaField
              label={t('orders.notes')}
              value={notes}
              onChange={(e) => (touch(), setNotes(e.target.value))}
            />
          </Card>
        </div>

        <aside>
          <Card title={t('orders.payment')}>
            <TextField
              label={t('orders.discount')}
              value={discount}
              onChange={(e) => (touch(), setDiscount(e.target.value))}
              inputMode="decimal"
              dir="ltr"
              error={fieldErrorFor(fieldErrors, 'discount')}
            />
            <table className="tl-table totals">
              <tbody>
                <tr>
                  <th>{t('orders.charges')}</th>
                  <td>
                    <Ltr>{formatMoney(preview.activeCharges)}</Ltr>
                  </td>
                </tr>
                <tr>
                  <th>{t('orders.discount')}</th>
                  <td>
                    <Ltr>{formatMoney(preview.discountUsed)}</Ltr>
                  </td>
                </tr>
                <tr className="is-strong">
                  <th>{t('orders.total')}</th>
                  <td>
                    <Ltr>{formatMoney(preview.total)}</Ltr>
                  </td>
                </tr>
              </tbody>
            </table>
            {can(me.data, 'payments.record') && (
              <>
                <div className="tl-grid">
                  <TextField
                    label={t('orders.advance')}
                    hint={method === 'cash' ? t('payments.cashHint') : undefined}
                    value={advance}
                    onChange={(e) => (touch(), setAdvance(e.target.value))}
                    inputMode="decimal"
                    dir="ltr"
                    error={fieldErrorFor(fieldErrors, 'advance/amount')}
                  />
                  <SelectField
                    label={t('payments.method')}
                    value={method}
                    onChange={(e) => (touch(), setMethod(e.target.value as PaymentMethod))}
                    options={PAYMENT_METHODS.map((m) => ({
                      value: m,
                      label: t(`payments.methods.${m}`),
                    }))}
                  />
                </div>
                {method !== 'cash' && (
                  <TextField
                    label={t('payments.reference')}
                    value={reference}
                    onChange={(e) => (touch(), setReference(e.target.value))}
                    error={fieldErrorFor(fieldErrors, 'advance/reference')}
                  />
                )}
              </>
            )}
            <CashChange value={preview.change} />
            <p className="totals__balance">
              {t('orders.outstanding')}: <Ltr>{formatMoney(preview.afterAdvance)}</Ltr>
            </p>
          </Card>

          {error ? (
            <Alert kind="error">
              {error instanceof ApiError
                ? errorText(error)
                : error instanceof Error && error.message === 'copy'
                  ? t('orders.copy.checkFirst')
                  : t('forms.fixErrors')}
              {fieldErrors.length > 0 && (
                <ul>
                  {fieldErrors.map((e) => (
                    <li key={e.field}>
                      <Ltr>{e.field}</Ltr>:{' '}
                      {t(`orders.fieldErrors.${e.message}`, { defaultValue: e.message })}
                    </li>
                  ))}
                </ul>
              )}
            </Alert>
          ) : null}
          {warnings && (
            <Alert kind="info">
              {t('forms.outsideLimits')}
              <Checkbox
                label={t('forms.confirmValues')}
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
            </Alert>
          )}
          {savedNote && <Alert kind="success">{t('orders.draftSaved')}</Alert>}
          <div className="tl-row order-actions">
            <Button
              variant="secondary"
              disabled={busy || missingBranch || !customer}
              onClick={() => void run(false)}
            >
              {t('orders.saveDraft')}
            </Button>
            {can(me.data, 'orders.submit') && (
              <Button
                disabled={busy || missingBranch || !customer || lines.length === 0}
                onClick={() => void run(true)}
              >
                {t('orders.submit')}
              </Button>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}

/** Enter moves to the next input, so measurements can be typed without the mouse. */
/**
 * Shown on a copied garment until its values are checked (ORD-8). When the
 * old pieces were altered, the altered values are filled in first and the
 * original ones can be chosen instead (ORD-10).
 */
function CopyNotice({
  copy,
  onUse,
  onChecked,
}: {
  copy: CopySource;
  onUse: (values: Record<string, unknown>) => void;
  onChecked: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Alert kind="info">
      {t('orders.copy.notice', { receipt: copy.fromReceiptNo ?? '' })}
      <div className="tl-row">
        {copy.alteredValues && (
          <>
            <Button variant="secondary" onClick={() => onUse(copy.alteredValues!)}>
              {t('orders.copy.useAltered')}
            </Button>
            <Button variant="secondary" onClick={() => onUse(copy.originalValues)}>
              {t('orders.copy.useOriginal')}
            </Button>
          </>
        )}
        <Button onClick={onChecked}>{t('orders.copy.checked')}</Button>
      </div>
    </Alert>
  );
}

function enterMovesOn(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
  event.preventDefault();
  const inputs = [...event.currentTarget.querySelectorAll<HTMLElement>('input, select')];
  inputs[inputs.indexOf(event.target) + 1]?.focus();
}

/** Screen text for a field error from the server, shown beside the field. */
function fieldErrorFor(
  errors: { field: string; message: string }[],
  field: string,
): string | undefined {
  const found = errors.find((e) => e.field === field);
  return found
    ? i18n.t(`orders.fieldErrors.${found.message}`, { defaultValue: found.message })
    : undefined;
}

/**
 * Find the customer by phone or name. Everyone sharing a phone number is
 * listed, so the right family member is picked by name (CUS-3, acceptance test 8).
 */
function CustomerPicker({
  customer,
  onPick,
}: {
  customer: Pick<Customer, 'id' | 'name' | 'phone'> | null;
  onPick: (c: Pick<Customer, 'id' | 'name' | 'phone'> | null) => void;
}) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const found = useQuery({
    queryKey: ['customers', 'search', q.trim()],
    queryFn: async () =>
      unwrap(await api.GET('/customers', { params: { query: { q: q.trim(), limit: 20 } } })),
    enabled: q.trim().length > 1,
  });

  if (adding)
    return (
      <Card title={t('customers.new')}>
        <CustomerForm
          customer={null}
          initialPhone={/\d/.test(q) ? q : ''}
          onSaved={(c) => {
            setAdding(false);
            onPick(c);
          }}
          onCancel={() => setAdding(false)}
        />
      </Card>
    );

  return (
    <Card title={t('orders.customer')}>
      {customer ? (
        <div className="tl-row" style={{ justifyContent: 'space-between' }}>
          <strong>
            {customer.name} · <Ltr>{customer.phone}</Ltr>
          </strong>
          <Button variant="secondary" onClick={() => onPick(null)}>
            {t('orders.changeCustomer')}
          </Button>
        </div>
      ) : (
        <>
          <div className="tl-row">
            <TextField
              label={t('customers.search')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
            <Button variant="secondary" onClick={() => setAdding(true)}>
              {t('customers.new')}
            </Button>
          </div>
          <ul className="pick-list">
            {(found.data?.items ?? []).map((c) => (
              <li key={c.id}>
                <button type="button" className="pick-list__item" onClick={() => onPick(c)}>
                  {c.name} · <Ltr>{c.phone}</Ltr>
                  {c.guardianName && <span className="tl-muted"> · {c.guardianName}</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
