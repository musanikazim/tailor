import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { ShopSettings, ShopSettingsUpdate } from '@tailor/contract';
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
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';

type Form = Omit<ShopSettings, 'code' | 'version'>;

/** Shop settings (S11, SHP-1, SHP-4 to SHP-6, ACC-2, ACC-4). */
export function ShopSettingsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: async () => unwrap(await api.GET('/settings/shop')),
  });
  // Only the fields the user changed are kept here; the rest come from the server.
  const [changes, setChanges] = useState<Partial<Form>>({});
  const [saved, setSaved] = useState(false);
  const form: Form | undefined = settings.data
    ? { ...withoutKeys(settings.data), ...changes }
    : undefined;

  const logo = useQuery({
    queryKey: ['file-link', form?.logoFileId],
    queryFn: async () =>
      unwrap(await api.GET('/files/{id}/link', { params: { path: { id: form!.logoFileId! } } })),
    enabled: !!form?.logoFileId,
    staleTime: 4 * 60_000,
  });

  const save = useMutation({
    mutationFn: async () => {
      const body: ShopSettingsUpdate = {
        ...form!,
        receiptFooter: form!.receiptFooter,
        version: settings.data!.version,
      };
      return unwrap(await api.PATCH('/settings/shop', { body }));
    },
    onSuccess: async () => {
      setSaved(true);
      setChanges({});
      await queryClient.invalidateQueries({ queryKey: ['settings', 'shop'] });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append('purpose', 'logo');
      body.append('file', file);
      const result = unwrap(
        await api.POST('/files', {
          params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
          // The generated type describes the fields; the browser sends them as multipart form data.
          body: body as never,
          bodySerializer: (b) => b as unknown as FormData,
        }),
      );
      setChanges((c) => ({ ...c, logoFileId: result.id }));
    },
  });

  if (!form || !settings.data) return null;
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setSaved(false);
    setChanges((c) => ({ ...c, [key]: value }));
  };
  const languages = [
    { value: 'en', label: 'English' },
    { value: 'ur', label: 'اردو' },
  ];
  const error = save.error ?? upload.error;

  return (
    <>
      <h1 className="page-title">{t('menu.shopSettings')}</h1>
      {error && <Alert kind="error">{errorText(error)}</Alert>}
      {saved && <Alert kind="success">{t('common.saved')}</Alert>}

      <Card title={t('shop.identity')}>
        <p className="tl-muted">
          {t('shop.code')}: <Ltr>{settings.data.code}</Ltr>
        </p>
        <div className="tl-grid">
          <TextField
            label={t('shop.name')}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
          <div className="tl-field">
            <span className="tl-field__label">{t('shop.logo')}</span>
            {logo.data && (
              <img
                src={logo.data.url}
                alt={t('shop.logo')}
                style={{ maxHeight: '4rem', maxWidth: '12rem' }}
              />
            )}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])}
            />
            <span className="tl-field__hint">{t('shop.logoHint')}</span>
          </div>
        </div>
      </Card>

      <Card title={t('shop.formats')}>
        <div className="tl-grid">
          <TextField
            label={t('shop.currency')}
            value={form.currency}
            onChange={(e) => set('currency', e.target.value.toUpperCase())}
            maxLength={3}
            dir="ltr"
          />
          <TextField
            label={t('shop.timezone')}
            value={form.timezone}
            onChange={(e) => set('timezone', e.target.value)}
            dir="ltr"
          />
          <SelectField
            label={t('shop.dateFormat')}
            value={form.dateFormat}
            onChange={(e) => set('dateFormat', e.target.value as Form['dateFormat'])}
            options={['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].map((v) => ({
              value: v,
              label: v,
            }))}
          />
          <SelectField
            label={t('shop.unit')}
            value={form.unit}
            onChange={(e) => set('unit', e.target.value as Form['unit'])}
            options={[
              { value: 'inch', label: t('shop.units.inch') },
              { value: 'cm', label: t('shop.units.cm') },
            ]}
          />
        </div>
      </Card>

      <Card title={t('shop.languages')}>
        <div className="tl-grid">
          <SelectField
            label={t('shop.defaultLanguage')}
            hint={t('shop.defaultLanguageHint')}
            value={form.defaultLanguage}
            onChange={(e) => set('defaultLanguage', e.target.value as Form['defaultLanguage'])}
            options={languages}
          />
          <SelectField
            label={t('shop.customerReceiptLanguage')}
            value={form.customerReceiptLanguage}
            onChange={(e) =>
              set('customerReceiptLanguage', e.target.value as Form['defaultLanguage'])
            }
            options={languages}
          />
          <SelectField
            label={t('shop.tailorReceiptLanguage')}
            value={form.tailorReceiptLanguage}
            onChange={(e) =>
              set('tailorReceiptLanguage', e.target.value as Form['defaultLanguage'])
            }
            options={languages}
          />
        </div>
        <TextAreaField
          label={t('shop.receiptFooter')}
          value={form.receiptFooter}
          onChange={(e) => set('receiptFooter', e.target.value)}
          maxLength={500}
        />
      </Card>

      <Card title={t('shop.signIn')}>
        <Checkbox
          label={t('shop.twoStepRequired')}
          checked={form.twoStepRequired}
          onChange={(e) => set('twoStepRequired', e.target.checked)}
        />
        <p className="tl-muted">{t('shop.twoStepHint')}</p>
        <div className="tl-grid">
          <TextField
            type="number"
            min={3}
            max={20}
            label={t('shop.maxFailedAttempts')}
            value={form.lockout.maxFailedAttempts}
            onChange={(e) =>
              set('lockout', { ...form.lockout, maxFailedAttempts: Number(e.target.value) })
            }
          />
          <TextField
            type="number"
            min={1}
            max={1440}
            label={t('shop.lockMinutes')}
            value={form.lockout.lockMinutes}
            onChange={(e) =>
              set('lockout', { ...form.lockout, lockMinutes: Number(e.target.value) })
            }
          />
        </div>
      </Card>

      <Card title={t('shop.customerFields')}>
        <p className="tl-muted">{t('shop.customerFieldsHint')}</p>
        {form.customerFields.map((field, i) => {
          const change = (patch: Partial<typeof field>) =>
            set(
              'customerFields',
              form.customerFields.map((f, j) => (j === i ? { ...f, ...patch } : f)),
            );
          return (
            <div className="tl-row" key={i}>
              <TextField
                label={t('fields.key')}
                value={field.key}
                onChange={(e) =>
                  change({ key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })
                }
                dir="ltr"
              />
              <TextField
                label={t('fields.labelEn')}
                value={field.labelEn}
                onChange={(e) => change({ labelEn: e.target.value })}
                dir="ltr"
              />
              <TextField
                label={t('fields.labelUr')}
                value={field.labelUr ?? ''}
                onChange={(e) => change({ labelUr: e.target.value || null })}
                dir="rtl"
                lang="ur"
              />
              <Button
                variant="ghost"
                onClick={() =>
                  set(
                    'customerFields',
                    form.customerFields.filter((_, j) => j !== i),
                  )
                }
              >
                {t('common.delete')}
              </Button>
            </div>
          );
        })}
        <Button
          variant="secondary"
          onClick={() =>
            set('customerFields', [...form.customerFields, { key: '', labelEn: '', labelUr: null }])
          }
        >
          {t('shop.addCustomerField')}
        </Button>
      </Card>

      <Button onClick={() => save.mutate()} disabled={save.isPending}>
        {t('common.save')}
      </Button>
    </>
  );
}

/** The editable part of the settings: everything except the code and version. */
function withoutKeys(settings: ShopSettings): Form {
  const { code: _code, version: _version, ...rest } = settings;
  return rest;
}
