import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import type { Customer } from '@tailor/contract';
import { Alert, Button, Card, Ltr, SelectField, TextField } from '@tailor/ui';
import { api, errorText, unwrap } from '../api/client';
import { can, useMe } from '../app/me';
import { CustomerForm } from './CustomerForm';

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
      <Card title={t('customers.history')}>
        <p className="tl-muted">{t('customers.historyLater')}</p>
      </Card>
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
