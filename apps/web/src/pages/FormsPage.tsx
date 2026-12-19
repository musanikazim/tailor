import { GarmentCharge } from './GarmentCharge';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Alert, Badge, Button, Card, SelectField, TextField } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';

export function useForms() {
  return useQuery({
    queryKey: ['forms'],
    queryFn: async () => unwrap(await api.GET('/forms', { params: { query: { limit: 200 } } })),
  });
}

/** Garment forms: list, create and copy (S12, FRM-1). */
export function FormsPage() {
  const { t, i18n } = useTranslation();
  const forms = useForms();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [nameEn, setNameEn] = useState('');
  const [copyFromId, setCopyFromId] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/forms', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: { nameEn, ...(copyFromId ? { copyFromId } : {}) },
        }),
      ),
    onSuccess: async (form) => {
      setIdempotencyKey(newIdempotencyKey());
      await queryClient.invalidateQueries({ queryKey: ['forms'] });
      void navigate(`/settings/forms/${form.id}`);
    },
  });

  const name = (f: { nameEn: string; nameUr: string | null }) =>
    i18n.language === 'ur' && f.nameUr ? f.nameUr : f.nameEn;

  return (
    <>
      <h1 className="page-title">{t('menu.forms')}</h1>
      <Card>
        <table className="tl-table">
          <thead>
            <tr>
              <th>{t('forms.name')}</th>
              <th>{t('forms.status')}</th>
              <th>{t('prices.default')}</th>
            </tr>
          </thead>
          <tbody>
            {forms.data?.items.map((f) => (
              <tr key={f.id}>
                <td>
                  <Link to={`/settings/forms/${f.id}`}>{name(f)}</Link>
                </td>
                <td>
                  {f.published ? (
                    <Badge tone="gold">
                      {t('forms.publishedVersion', { n: f.published.versionNo })}
                    </Badge>
                  ) : (
                    <Badge>{t('forms.notPublished')}</Badge>
                  )}{' '}
                  {f.published && f.hasDraftChanges && (
                    <Badge tone="peach">{t('forms.draftChanges')}</Badge>
                  )}{' '}
                  {!f.active && <Badge tone="red">{t('forms.off')}</Badge>}
                </td>
                <td>
                  <GarmentCharge form={f} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={t('forms.new')}>
        {create.error && <Alert kind="error">{errorText(create.error)}</Alert>}
        <div className="tl-grid">
          <TextField
            label={t('forms.nameEn')}
            value={nameEn}
            onChange={(e) => setNameEn(e.target.value)}
            dir="ltr"
          />
          <SelectField
            label={t('forms.copyFrom')}
            value={copyFromId}
            onChange={(e) => setCopyFromId(e.target.value)}
            options={[
              { value: '', label: t('forms.startEmpty') },
              ...(forms.data?.items ?? []).map((f) => ({ value: f.id, label: name(f) })),
            ]}
          />
        </div>
        <Button
          onClick={() => create.mutate()}
          disabled={nameEn.trim().length < 2 || create.isPending}
        >
          {t('common.create')}
        </Button>
      </Card>
    </>
  );
}
