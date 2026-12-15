import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { Form, FormLayout } from '@tailor/contract';
import {
  buildVersion,
  fieldLabel,
  FormLayoutError,
  type FieldDefinition,
  type Language,
  type MeasurementUnit,
} from '@tailor/rules';
import { Alert, Badge, Button, Card, Checkbox, SelectField, TextField } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { useFields } from './FieldsPage';
import { FormPreview } from './FormPreview';

/** Form builder: layout on one side, live preview in English and Urdu on the other (S12). */
export function FormBuilderPage() {
  const { id } = useParams();
  const form = useQuery({
    queryKey: ['forms', id],
    queryFn: async () => unwrap(await api.GET('/forms/{id}', { params: { path: { id: id! } } })),
  });
  // Kept here, because the editor below starts again after every save.
  const [notice, setNotice] = useState<string>();
  if (form.error) return <Alert kind="error">{errorText(form.error)}</Alert>;
  // Keyed by version, so the editor starts again from what was saved.
  return form.data ? (
    <Builder key={form.data.version} form={form.data} notice={notice} setNotice={setNotice} />
  ) : null;
}

type Group = FormLayout['groups'][number];

function Builder({
  form,
  notice,
  setNotice,
}: {
  form: Form;
  notice: string | undefined;
  setNotice: (notice: string | undefined) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const fields = useFields();
  const settings = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: async () => unwrap(await api.GET('/settings/shop')),
  });
  const [nameEn, setNameEn] = useState(form.nameEn);
  const [nameUr, setNameUr] = useState(form.nameUr ?? '');
  const [active, setActive] = useState(form.active);
  const [groups, setGroups] = useState<Group[]>(form.layout.groups);
  const [previewLanguage, setPreviewLanguage] = useState<Language>(i18n.language as Language);
  const [publishKey, setPublishKey] = useState(newIdempotencyKey);

  const library = useMemo(
    () => (fields.data?.items ?? []) as unknown as FieldDefinition[],
    [fields.data],
  );
  const used = new Set(groups.flatMap((g) => g.fields.map((f) => f.key)));
  const available = library.filter((f) => !f.hidden && !used.has(f.key));
  const changed =
    nameEn !== form.nameEn ||
    (nameUr || null) !== form.nameUr ||
    active !== form.active ||
    JSON.stringify(groups) !== JSON.stringify(form.layout.groups);

  // The preview is built with the same rules as publishing, so problems show here first.
  let preview: ReturnType<typeof buildVersion> | null = null;
  let previewProblem: string | null = null;
  try {
    preview = buildVersion({ groups }, library);
  } catch (error) {
    if (!(error instanceof FormLayoutError)) throw error;
    previewProblem = t(`forms.layoutErrors.${error.code}`, { key: error.key });
  }

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['forms'] });
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH('/forms/{id}', {
          params: { path: { id: form.id } },
          body: {
            version: form.version,
            nameEn,
            nameUr: nameUr || null,
            active,
            layout: { groups },
          },
        }),
      ),
    onSuccess: async () => {
      setNotice(t('common.saved'));
      await invalidate();
    },
  });
  const publish = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/forms/{id}/versions', {
          params: { path: { id: form.id }, header: { 'Idempotency-Key': publishKey } },
          body: { version: form.version },
        }),
      ),
    onSuccess: async (version) => {
      setPublishKey(newIdempotencyKey());
      setNotice(t('forms.publishedNotice', { n: version.versionNo }));
      await invalidate();
    },
  });

  const updateGroup = (i: number, change: Partial<Group>) =>
    setGroups(groups.map((g, j) => (j === i ? { ...g, ...change } : g)));
  const move = <T,>(list: T[], from: number, to: number) => {
    if (to < 0 || to >= list.length) return list;
    const copy = [...list];
    const [item] = copy.splice(from, 1);
    copy.splice(to, 0, item!);
    return copy;
  };
  const label = (key: string) => {
    const f = library.find((x) => x.key === key);
    return f ? fieldLabel(f, i18n.language as Language) : key;
  };
  const unit: MeasurementUnit = settings.data?.unit === 'cm' ? 'cm' : 'inch';
  const error = save.error ?? publish.error;

  return (
    <>
      <h1 className="page-title">
        {form.nameEn}{' '}
        {form.published ? (
          <Badge tone="gold">{t('forms.publishedVersion', { n: form.published.versionNo })}</Badge>
        ) : (
          <Badge>{t('forms.notPublished')}</Badge>
        )}
      </h1>
      {error && <Alert kind="error">{errorText(error)}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      <div className="builder">
        <div>
          <Card title={t('forms.details')}>
            <div className="tl-grid">
              <TextField
                label={t('forms.nameEn')}
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                dir="ltr"
              />
              <TextField
                label={t('forms.nameUr')}
                value={nameUr}
                onChange={(e) => setNameUr(e.target.value)}
                dir="rtl"
                lang="ur"
              />
            </div>
            <Checkbox
              label={t('forms.active')}
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
          </Card>

          {groups.map((group, gi) => (
            <Card
              key={gi}
              title={group.titleEn || t('forms.group')}
              actions={
                <>
                  <Button
                    variant="ghost"
                    onClick={() => setGroups(move(groups, gi, gi - 1))}
                    aria-label={t('forms.moveUp')}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setGroups(move(groups, gi, gi + 1))}
                    aria-label={t('forms.moveDown')}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setGroups(groups.filter((_, j) => j !== gi))}
                  >
                    {t('common.delete')}
                  </Button>
                </>
              }
            >
              <div className="tl-grid">
                <TextField
                  label={t('forms.groupTitleEn')}
                  value={group.titleEn}
                  onChange={(e) => updateGroup(gi, { titleEn: e.target.value })}
                  dir="ltr"
                />
                <TextField
                  label={t('forms.groupTitleUr')}
                  value={group.titleUr ?? ''}
                  onChange={(e) => updateGroup(gi, { titleUr: e.target.value || null })}
                  dir="rtl"
                  lang="ur"
                />
              </div>
              <table className="tl-table">
                <tbody>
                  {group.fields.map((f, fi) => (
                    <tr key={f.key}>
                      <td>{label(f.key)}</td>
                      <td>
                        <Checkbox
                          label={t('forms.required')}
                          checked={f.required}
                          onChange={(e) =>
                            updateGroup(gi, {
                              fields: group.fields.map((x, j) =>
                                j === fi ? { ...x, required: e.target.checked } : x,
                              ),
                            })
                          }
                        />
                      </td>
                      <td>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            updateGroup(gi, { fields: move(group.fields, fi, fi - 1) })
                          }
                          aria-label={t('forms.moveUp')}
                        >
                          ↑
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            updateGroup(gi, { fields: move(group.fields, fi, fi + 1) })
                          }
                          aria-label={t('forms.moveDown')}
                        >
                          ↓
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            updateGroup(gi, { fields: group.fields.filter((_, j) => j !== fi) })
                          }
                        >
                          {t('forms.remove')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <SelectField
                label={t('forms.addField')}
                value=""
                onChange={(e) =>
                  e.target.value &&
                  updateGroup(gi, {
                    fields: [...group.fields, { key: e.target.value, required: false }],
                  })
                }
                options={[
                  { value: '', label: '—' },
                  ...available.map((f) => ({
                    value: f.key,
                    label: `${fieldLabel(f, i18n.language as Language)} (${f.key})`,
                  })),
                ]}
              />
            </Card>
          ))}
          <Button
            variant="secondary"
            onClick={() => setGroups([...groups, { titleEn: '', titleUr: null, fields: [] }])}
          >
            {t('forms.addGroup')}
          </Button>
          <div className="tl-row" style={{ marginBlockStart: '1rem' }}>
            <Button onClick={() => save.mutate()} disabled={!changed || save.isPending}>
              {t('forms.saveDraft')}
            </Button>
            <Button
              onClick={() => publish.mutate()}
              disabled={changed || !form.hasDraftChanges || !!previewProblem || publish.isPending}
              title={changed ? t('forms.saveFirst') : undefined}
            >
              {t('forms.publish')}
            </Button>
          </div>
        </div>

        <Card
          title={t('forms.preview')}
          actions={
            <SelectField
              label={t('forms.previewLanguage')}
              value={previewLanguage}
              onChange={(e) => setPreviewLanguage(e.target.value as Language)}
              options={[
                { value: 'en', label: 'English' },
                { value: 'ur', label: 'اردو' },
              ]}
            />
          }
        >
          {previewProblem && <Alert kind="info">{previewProblem}</Alert>}
          {preview && <FormPreview definition={preview} language={previewLanguage} unit={unit} />}
        </Card>
      </div>
    </>
  );
}
