import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Customer, CustomerCreate } from '@tailor/contract';
import { normalizePhone } from '@tailor/rules';
import { Alert, Button, Card, Checkbox, SelectField, TextAreaField, TextField } from '@tailor/ui';
import { api, ApiError, errorText, newIdempotencyKey, unwrap } from '../api/client';

type Values = Required<Omit<CustomerCreate, 'id' | 'cnic' | 'guardianId' | 'gender'>> & {
  cnic: string;
  guardianId: string;
  gender: '' | 'male' | 'female' | 'other';
};

function initialValues(customer: Customer | null, phone: string): Values {
  return {
    name: customer?.name ?? '',
    phone: customer?.phone ?? phone,
    // A masked CNIC is never sent back; the box stays empty unless it is changed.
    cnic: customer && !customer.cnicMasked ? (customer.cnic ?? '') : '',
    guardianId: customer?.guardianId ?? '',
    gender: customer?.gender ?? '',
    email: customer?.email ?? '',
    address: customer?.address ?? '',
    notes: customer?.notes ?? '',
    messageConsent: customer?.messageConsent ?? false,
    custom: customer?.custom ?? {},
  };
}

/**
 * New or existing customer (CUS-1 to CUS-4). Typing a phone number lists
 * everyone already registered on it, so staff can pick one or add another
 * person on the same number.
 */
export function CustomerForm({
  customer,
  initialPhone = '',
  onSaved,
  onCancel,
}: {
  customer: Customer | null;
  initialPhone?: string;
  onSaved: (customer: Customer) => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [values, setValues] = useState(() => initialValues(customer, initialPhone));
  const [idempotencyKey] = useState(newIdempotencyKey);
  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const settings = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: async () => unwrap(await api.GET('/settings/shop')),
  });
  // Everyone on this number, for CUS-2 and to choose a guardian.
  const phone = normalizePhone(values.phone);
  const samePhone = useQuery({
    queryKey: ['customers', 'phone', phone],
    queryFn: async () =>
      unwrap(await api.GET('/customers', { params: { query: { q: phone!, limit: 20 } } })),
    enabled: !!phone,
  });
  const others = (samePhone.data?.items ?? []).filter((c) => c.id !== customer?.id);

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        name: values.name,
        phone: values.phone,
        guardianId: values.guardianId || null,
        gender: values.gender || null,
        email: values.email || null,
        address: values.address || null,
        notes: values.notes || null,
        messageConsent: values.messageConsent,
        custom: values.custom,
        // Leave the CNIC alone when the box was not touched on a masked record.
        ...(values.cnic || !customer?.cnicMasked ? { cnic: values.cnic || null } : {}),
      };
      if (customer)
        return unwrap(
          await api.PATCH('/customers/{id}', {
            params: { path: { id: customer.id } },
            body: { ...body, version: customer.version },
          }),
        );
      return unwrap(
        await api.POST('/customers', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body,
        }),
      );
    },
    onSuccess: onSaved,
  });

  const problem = save.error instanceof ApiError ? save.error : null;
  const fieldErrors = problem?.fieldErrors() ?? {};
  const fieldError = (field: string) =>
    fieldErrors[field]
      ? t(`customers.errors.${fieldErrors[field]}`, { defaultValue: fieldErrors[field] })
      : undefined;
  const label = (en: string, ur: string | null) => (i18n.language === 'ur' && ur ? ur : en);

  return (
    <Card>
      {save.error && (
        <Alert kind="error">
          {problem?.code === 'CNIC_EXISTS' && problem.problem.existing
            ? t('customers.cnicExists', { name: problem.problem.existing.name })
            : errorText(save.error)}
        </Alert>
      )}
      <div className="tl-grid">
        <TextField
          label={t('customers.phone')}
          value={values.phone}
          onChange={(e) => set('phone', e.target.value)}
          error={fieldError('phone')}
          inputMode="tel"
          dir="ltr"
          required
        />
        <TextField
          label={t('customers.name')}
          value={values.name}
          onChange={(e) => set('name', e.target.value)}
          required
        />
      </div>

      {others.length > 0 && (
        <Alert kind="info">
          <strong>{t('customers.samePhone')}</strong>
          <ul>
            {others.map((c) => (
              <li key={c.id}>
                <Link to={`/customers/${c.id}`}>{c.name}</Link>
              </li>
            ))}
          </ul>
          {!customer && <span>{t('customers.samePhoneHelp')}</span>}
        </Alert>
      )}

      <div className="tl-grid">
        <TextField
          label={t('customers.cnic')}
          value={values.cnic}
          onChange={(e) => set('cnic', e.target.value)}
          placeholder={customer?.cnicMasked ? (customer.cnic ?? '') : '12345-1234567-1'}
          hint={customer?.cnicMasked ? t('customers.cnicMaskedHint') : undefined}
          error={fieldError('cnic')}
          dir="ltr"
        />
        <SelectField
          label={t('customers.guardian')}
          value={values.guardianId}
          onChange={(e) => set('guardianId', e.target.value)}
          options={[
            { value: '', label: t('customers.noGuardian') },
            ...others.map((c) => ({ value: c.id, label: c.name })),
            ...(customer?.guardianId && !others.some((c) => c.id === customer.guardianId)
              ? [{ value: customer.guardianId, label: customer.guardianName ?? '' }]
              : []),
          ]}
          hint={t('customers.guardianHint')}
          error={fieldError('guardianId')}
        />
        <SelectField
          label={t('customers.gender')}
          value={values.gender}
          onChange={(e) => set('gender', e.target.value as Values['gender'])}
          options={[
            { value: '', label: '—' },
            { value: 'male', label: t('customers.genders.male') },
            { value: 'female', label: t('customers.genders.female') },
            { value: 'other', label: t('customers.genders.other') },
          ]}
        />
        <TextField
          label={t('customers.email')}
          type="email"
          value={values.email ?? ''}
          onChange={(e) => set('email', e.target.value)}
          dir="ltr"
        />
        <TextField
          label={t('customers.address')}
          value={values.address ?? ''}
          onChange={(e) => set('address', e.target.value)}
        />
        {settings.data?.customerFields.map((field) => (
          <TextField
            key={field.key}
            label={label(field.labelEn, field.labelUr)}
            value={values.custom[field.key] ?? ''}
            onChange={(e) => set('custom', { ...values.custom, [field.key]: e.target.value })}
          />
        ))}
      </div>
      <TextAreaField
        label={t('customers.notes')}
        value={values.notes ?? ''}
        onChange={(e) => set('notes', e.target.value)}
      />
      <Checkbox
        label={t('customers.messageConsent')}
        checked={values.messageConsent}
        onChange={(e) => set('messageConsent', e.target.checked)}
      />
      <div className="tl-row">
        <Button
          onClick={() => save.mutate()}
          disabled={save.isPending || values.name.trim().length < 2 || !values.phone.trim()}
        >
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </Card>
  );
}
