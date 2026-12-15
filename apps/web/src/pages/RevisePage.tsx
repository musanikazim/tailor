import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import type { OrderRevise, OrderView, OrderWorkView } from '@tailor/contract';
import { formatAmount } from '@tailor/receipts';
import type { Language } from '@tailor/rules';
import { Alert, Button, Card, Ltr, TextAreaField, TextField } from '@tailor/ui';
import { api, errorText, unwrap } from '../api/client';
import { can, useMe } from '../app/me';
import { FormFields } from './FormPreview';
import { useFormVersion } from './ValuesList';

type LineChange = NonNullable<OrderRevise['lines']>[number];

/**
 * Edit a submitted order (ORD-7). Only the parts the user may change are
 * open: details, measurements or charges. A reason is required, and saving
 * makes a new revision; the tailor's slip shows its number.
 */
export function RevisePage() {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const language: Language = i18n.language === 'ur' ? 'ur' : 'en';
  const order = useQuery({
    queryKey: ['orders', id],
    queryFn: async () => unwrap(await api.GET('/orders/{id}', { params: { path: { id: id! } } })),
  });
  const [changes, setChanges] = useState<Omit<OrderRevise, 'version' | 'reason' | 'lines'>>({});
  const [lines, setLines] = useState<Record<string, LineChange>>({});
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: async (o: OrderView | OrderWorkView) =>
      unwrap(
        await api.PATCH('/orders/{id}', {
          params: { path: { id: o.id } },
          body: {
            version: o.version,
            reason,
            ...changes,
            ...(Object.keys(lines).length ? { lines: Object.values(lines) } : {}),
          },
        }),
      ),
    onSuccess: async (o) => {
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      void navigate(`/orders/${o.id}`);
    },
  });

  const o = order.data as OrderView | OrderWorkView | undefined;
  if (order.error) return <Alert kind="error">{errorText(order.error)}</Alert>;
  if (!o || !me.data) return null;
  const details = can(me.data, 'orders.edit.details');
  const measurements = can(me.data, 'orders.edit.measurements');
  const charges = can(me.data, 'orders.edit.charges') && o.view === 'full';
  const setLine = (lineId: string, change: Partial<LineChange>) =>
    setLines((all) => ({ ...all, [lineId]: { ...all[lineId], ...change, id: lineId } }));

  return (
    <>
      <h1 className="page-title">
        {t('orders.editOrder')} <Ltr>{o.receiptNo}</Ltr>
      </h1>
      <Alert kind="info">{t('orders.reviseHelp')}</Alert>
      {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}

      <Card title={t('orders.datesAndNotes')}>
        <div className="tl-grid">
          <TextField
            label={t('orders.trialDate')}
            type="date"
            disabled={!details}
            defaultValue={o.trialDate ?? ''}
            onChange={(e) => setChanges((c) => ({ ...c, trialDate: e.target.value || null }))}
          />
          <TextField
            label={t('orders.deliveryDate')}
            type="date"
            disabled={!details}
            defaultValue={o.deliveryDate ?? ''}
            onChange={(e) => setChanges((c) => ({ ...c, deliveryDate: e.target.value || null }))}
          />
          {charges && (
            <TextField
              label={t('orders.discount')}
              inputMode="decimal"
              dir="ltr"
              defaultValue={(o as OrderView).discount}
              onChange={(e) => setChanges((c) => ({ ...c, discount: e.target.value }))}
            />
          )}
        </div>
        <TextAreaField
          label={t('orders.notes')}
          disabled={!details}
          defaultValue={o.notes ?? ''}
          onChange={(e) => setChanges((c) => ({ ...c, notes: e.target.value || null }))}
        />
      </Card>

      {o.lines.map((line, i) => (
        <LineCard
          key={line.id}
          line={line}
          charge={o.view === 'full' ? o.lines[i]!.chargePerPiece : undefined}
          language={language}
          canDetails={details}
          canMeasurements={measurements}
          canCharges={charges}
          onChange={(change) => setLine(line.id, change)}
        />
      ))}

      <Card>
        <TextField
          label={t('payments.reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button
          disabled={reason.trim().length < 3 || save.isPending}
          onClick={() => save.mutate(o)}
        >
          {t('orders.saveRevision')}
        </Button>
      </Card>
    </>
  );
}

function LineCard({
  line,
  charge,
  language,
  canDetails,
  canMeasurements,
  canCharges,
  onChange,
}: {
  line: OrderWorkView['lines'][number];
  charge?: string;
  language: Language;
  canDetails: boolean;
  canMeasurements: boolean;
  canCharges: boolean;
  onChange: (change: Partial<LineChange>) => void;
}) {
  const { t } = useTranslation();
  const definition = useFormVersion(line.form.versionId).data;
  const settings = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: async () => unwrap(await api.GET('/settings/shop')),
  });
  const [values, setValues] = useState<Record<string, unknown>>(line.values);
  const handedOver = line.pieces.some((p) => p.everDelivered);
  const name = (language === 'ur' && line.form.nameUr) || line.form.nameEn;

  return (
    <Card title={`${name} × ${line.quantity}`}>
      {handedOver && <Alert kind="info">{t('orders.handedOverNote')}</Alert>}
      <div className="tl-grid">
        {canCharges && (
          <>
            <TextField
              label={t('orders.chargePerPiece')}
              hint={charge && formatAmount(charge)}
              inputMode="decimal"
              dir="ltr"
              disabled={handedOver}
              defaultValue={charge}
              onChange={(e) => onChange({ chargePerPiece: e.target.value })}
            />
            <TextField
              label={t('orders.quantity')}
              hint={t('orders.quantityUpOnly')}
              type="number"
              min={line.quantity}
              defaultValue={line.quantity}
              onChange={(e) => onChange({ quantity: Number(e.target.value) })}
            />
          </>
        )}
      </div>
      <TextAreaField
        label={t('forms.instructions')}
        disabled={!canDetails}
        defaultValue={line.instructions ?? ''}
        onChange={(e) => onChange({ instructions: e.target.value || null })}
      />
      {definition && canMeasurements && !handedOver && (
        <FormFields
          definition={definition}
          language={language}
          unit={settings.data?.unit === 'cm' ? 'cm' : 'inch'}
          values={values}
          onChange={(key, value) => {
            const next = { ...values, [key]: value };
            setValues(next);
            onChange({
              values: Object.fromEntries(
                Object.entries(next).filter(([, v]) => v !== '' && v !== undefined),
              ) as never,
            });
          }}
        />
      )}
    </Card>
  );
}
