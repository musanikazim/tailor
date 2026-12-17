import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import type { Customer, HistoryOrder, Language } from '@tailor/contract';
import { Alert, Badge, Button, Card, Ltr, SelectField, TextField } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { can, useMe } from '../app/me';
import { BranchRequired } from './BranchRequired';
import { CustomerForm } from './CustomerForm';
import { ValuesList } from './ValuesList';

/** One customer: details, edit and merge (S4, CUS-6, CUS-8). */
export function CustomerPage() {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

  const customer = useQuery({
    queryKey: ['customers', id],
    queryFn: async () =>
      unwrap(await api.GET('/customers/{id}', { params: { path: { id: id! } } })),
  });
  const settings = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: async () => unwrap(await api.GET('/settings/shop')),
  });

  if (customer.error) return <Alert kind="error">{errorText(customer.error)}</Alert>;
  const c = customer.data;
  if (!c) return null;

  if (editing)
    return (
      <>
        <h1 className="page-title">{c.name}</h1>
        <CustomerForm
          customer={c}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: ['customers'] });
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </>
    );

  const row = (label: string, value: ReactNode) =>
    value ? (
      <tr>
        <th>{label}</th>
        <td>{value}</td>
      </tr>
    ) : null;

  return (
    <>
      <h1 className="page-title">{c.name}</h1>
      {c.mergedIntoId && (
        <Alert kind="info">
          {t('customers.mergedInto')}{' '}
          <Link to={`/customers/${c.mergedIntoId}`}>{t('customers.openMerged')}</Link>
        </Alert>
      )}
      <Card
        actions={
          !c.mergedIntoId &&
          can(me.data, 'customers.edit') && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              {t('common.edit')}
            </Button>
          )
        }
      >
        <table className="tl-table">
          <tbody>
            {row(t('customers.phone'), <Ltr>{c.phone}</Ltr>)}
            {row(t('customers.cnic'), c.cnic && <Ltr>{c.cnic}</Ltr>)}
            {row(
              t('customers.guardian'),
              c.guardianId && <Link to={`/customers/${c.guardianId}`}>{c.guardianName}</Link>,
            )}
            {row(t('customers.gender'), c.gender && t(`customers.genders.${c.gender}`))}
            {row(t('customers.email'), c.email && <Ltr>{c.email}</Ltr>)}
            {row(t('customers.address'), c.address)}
            {row(t('customers.notes'), c.notes)}
            {settings.data?.customerFields.map((f) =>
              row(i18n.language === 'ur' && f.labelUr ? f.labelUr : f.labelEn, c.custom[f.key]),
            )}
            {row(
              t('customers.messageConsent'),
              c.messageConsent ? t('customers.yes') : t('customers.no'),
            )}
          </tbody>
        </table>
      </Card>
      <History customerId={c.id} canCopy={!c.mergedIntoId && can(me.data, 'orders.create')} />
      {!c.mergedIntoId && can(me.data, 'customers.merge') && (
        <MergeCard
          target={c}
          onMerged={async () => {
            await queryClient.invalidateQueries({ queryKey: ['customers'] });
            void navigate(`/customers/${c.id}`);
          }}
        />
      )}
    </>
  );
}

/** Pick a duplicate of this customer and merge it in (CUS-8). */
function MergeCard({ target, onMerged }: { target: Customer; onMerged: () => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState(target.phone);
  const [sourceId, setSourceId] = useState('');
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);

  const found = useQuery({
    queryKey: ['customers', 'search', q.trim()],
    queryFn: async () =>
      unwrap(await api.GET('/customers', { params: { query: { q: q.trim(), limit: 20 } } })),
    enabled: q.trim().length > 1,
  });
  const candidates = (found.data?.items ?? []).filter((c) => c.id !== target.id);

  const merge = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/customers/{id}/merge', {
          params: { path: { id: target.id } },
          body: { sourceId, reason },
        }),
      ),
    onSuccess: () => {
      setDone(true);
      setSourceId('');
      setReason('');
      onMerged();
    },
  });

  return (
    <Card title={t('customers.merge')}>
      <p className="tl-muted">{t('customers.mergeHelp', { name: target.name })}</p>
      {merge.error && <Alert kind="error">{errorText(merge.error)}</Alert>}
      {done && <Alert kind="success">{t('customers.merged')}</Alert>}
      <div className="tl-grid">
        <TextField label={t('customers.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField
          label={t('customers.duplicate')}
          value={sourceId}
          onChange={(e) => setSourceId(e.target.value)}
          options={[
            { value: '', label: '—' },
            ...candidates.map((c) => ({ value: c.id, label: `${c.name} (${c.phone})` })),
          ]}
        />
        <TextField
          label={t('customers.mergeReason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      <Button
        variant="danger"
        onClick={() => merge.mutate()}
        disabled={!sourceId || reason.trim().length < 3 || merge.isPending}
      >
        {t('customers.mergeButton')}
      </Button>
    </Card>
  );
}

/**
 * Every order of the customer in every branch, newest first, with the labels
 * of the form version used at the time and the alterations (CUS-6). Orders of
 * other branches show measurements and dates only (CUS-7). Each garment can
 * be copied into a new order, as the same garment or another (ORD-8, ORD-9).
 */
function History({ customerId, canCopy }: { customerId: string; canCopy: boolean }) {
  const { t, i18n } = useTranslation();
  const language: Language = i18n.language === 'ur' ? 'ur' : 'en';
  const history = useQuery({
    queryKey: ['customers', customerId, 'history'],
    queryFn: async () =>
      unwrap(
        await api.GET('/customers/{id}/history', {
          params: { path: { id: customerId }, query: { limit: 50 } },
        }),
      ),
  });
  const orders = history.data?.items ?? [];

  return (
    <Card title={t('customers.history')}>
      {history.error && <Alert kind="error">{errorText(history.error)}</Alert>}
      {history.data && orders.length === 0 && (
        <p className="tl-muted">{t('customers.noHistory')}</p>
      )}
      {orders.map((order) => (
        <section key={order.id} className="history-order">
          <h3>
            {order.canOpen ? (
              <Link to={`/orders/${order.id}`}>
                <Ltr>{order.receiptNo}</Ltr>
              </Link>
            ) : (
              <Ltr>{order.receiptNo}</Ltr>
            )}{' '}
            · {order.branch.name} · <Ltr>{order.bookedAt?.slice(0, 10)}</Ltr>{' '}
            <Badge tone="beige">{t(`orders.statuses.${order.status}`)}</Badge>
          </h3>
          {order.lines.map((line) => (
            <HistoryLine
              key={line.id}
              order={order}
              line={line}
              language={language}
              canCopy={canCopy}
            />
          ))}
        </section>
      ))}
    </Card>
  );
}

function HistoryLine({
  order,
  line,
  language,
  canCopy,
}: {
  order: HistoryOrder;
  line: HistoryOrder['lines'][number];
  language: Language;
  canCopy: boolean;
}) {
  const { t } = useTranslation();
  const branchId = useOutletContext<string | null>();
  const navigate = useNavigate();
  const [target, setTarget] = useState(line.form.formId);
  const [key] = useState(newIdempotencyKey);
  const forms = useQuery({
    queryKey: ['forms', 'usable'],
    queryFn: async () =>
      unwrap(await api.GET('/forms', { params: { query: { usable: true, limit: 200 } } })),
    enabled: canCopy,
  });
  const copy = useMutation({
    mutationFn: async (targetBranch: string) =>
      unwrap(
        await api.POST('/orders/{id}/copy', {
          params: { path: { id: order.id }, header: { 'Idempotency-Key': `${key}-${target}` } },
          body: {
            branchId: targetBranch,
            lines: [
              {
                lineId: line.id,
                ...(target !== line.form.formId ? { formId: target } : {}),
              },
            ],
          },
        }),
      ),
    onSuccess: (draft) => void navigate(`/orders/${draft.id}/edit`),
  });
  const name = language === 'ur' && line.form.nameUr ? line.form.nameUr : line.form.nameEn;
  const changed = [...new Set(line.alterations.flatMap((a) => Object.keys(a.changes)))];

  return (
    <div className="history-line">
      <h4>
        {name} × {line.quantity}
      </h4>
      <ValuesList
        versionId={line.form.versionId}
        values={line.alteredValues ?? line.values}
        language={language}
        changed={changed}
      />
      {line.alterations.length > 0 && (
        <ul className="tl-muted">
          {line.alterations.map((a) => (
            <li key={a.id}>
              <Ltr>{a.createdAt.slice(0, 10)}</Ltr> ·{' '}
              {t('orders.pieceOf', { n: a.pieceNo, count: line.quantity })}: {a.requestText}
            </li>
          ))}
        </ul>
      )}
      {canCopy && !branchId && <BranchRequired />}
      {canCopy && branchId && (
        <div className="tl-row">
          <SelectField
            label={t('orders.copy.as')}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            options={(forms.data?.items ?? []).map((f) => ({
              value: f.id,
              label: language === 'ur' && f.nameUr ? f.nameUr : f.nameEn,
            }))}
          />
          <Button
            variant="secondary"
            onClick={() => copy.mutate(branchId)}
            disabled={copy.isPending}
          >
            {t('orders.copy.button')}
          </Button>
        </div>
      )}
      {copy.error && <Alert kind="error">{errorText(copy.error)}</Alert>}
    </div>
  );
}
