import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Stage, StageSave } from '@tailor/contract';
import type { Language } from '@tailor/rules';
import { Alert, Button, Card, Checkbox, SelectField, TextField } from '@tailor/ui';
import { api, errorText, unwrap } from '../api/client';
import { stageName } from './work/pieces';

type Row = StageSave['stages'][number] & { key?: string; builtIn: boolean };

/**
 * Work stages (Proposal "Optional stages", decision C1): a default person or
 * role for each stage, the trial switched on or off, and added stages such as
 * cutting or embroidery placed before or after stitching. Stages are never
 * deleted, only switched off.
 */
export function StagesPage() {
  const { t } = useTranslation();
  const stages = useQuery({
    queryKey: ['workflow-stages'],
    queryFn: async () => unwrap(await api.GET('/workflow-stages')),
  });
  if (stages.error) return <Alert kind="error">{errorText(stages.error)}</Alert>;
  if (!stages.data) return null;
  // Keyed by version, so the form starts again from the saved list after each save.
  const key = stages.data.items.map((s) => `${s.id}:${s.version}`).join(',');
  return (
    <>
      <h1 className="page-title">{t('menu.stages')}</h1>
      <StagesForm key={key} saved={stages.data.items} />
    </>
  );
}

function toRow(s: Stage): Row {
  return {
    id: s.id,
    version: s.version,
    key: s.key,
    builtIn: s.builtIn,
    enabled: s.enabled,
    defaultUserId: s.defaultUserId,
    defaultRoleId: s.defaultRoleId,
    ...(s.builtIn
      ? {}
      : { nameEn: s.nameEn ?? '', nameUr: s.nameUr, position: s.position ?? 'after_stitching' }),
  };
}

function StagesForm({ saved }: { saved: Stage[] }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language as Language;
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[]>(saved.map(toRow));
  const people = useQuery({
    queryKey: ['assignees', 'all'],
    queryFn: async () => unwrap(await api.GET('/assignees')),
  });
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PUT('/workflow-stages', {
          body: { stages: rows.map(({ key: _key, builtIn: _builtIn, ...row }) => row) },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workflow-stages'] }),
  });
  const update = (i: number, change: Partial<Row>) =>
    setRows((all) => all.map((r, j) => (j === i ? { ...r, ...change } : r)));
  const moveRow = (i: number, by: -1 | 1) =>
    setRows((all) => {
      const next = [...all];
      const [row] = next.splice(i, 1);
      next.splice(i + by, 0, row!);
      return next;
    });

  return (
    <Card>
      <p className="tl-muted">{t('stages.help')}</p>
      {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
      {save.isSuccess && <Alert kind="success">{t('common.saved')}</Alert>}
      {rows.map((row, i) => (
        <section key={row.id ?? `new-${i}`} className="stage-row">
          <div className="tl-row">
            <strong>
              {row.builtIn
                ? stageName(
                    { id: row.id!, key: row.key!, builtIn: true, nameEn: null, nameUr: null },
                    t,
                    language,
                  )
                : row.nameEn || t('stages.newStage')}
            </strong>
            {!row.builtIn && (
              <>
                <Button variant="secondary" disabled={i === 0} onClick={() => moveRow(i, -1)}>
                  {t('stages.up')}
                </Button>
                <Button
                  variant="secondary"
                  disabled={i === rows.length - 1}
                  onClick={() => moveRow(i, 1)}
                >
                  {t('stages.down')}
                </Button>
              </>
            )}
          </div>
          <div className="tl-grid">
            {!row.builtIn && (
              <>
                <TextField
                  label={t('stages.nameEn')}
                  value={row.nameEn ?? ''}
                  onChange={(e) => update(i, { nameEn: e.target.value })}
                />
                <TextField
                  label={t('stages.nameUr')}
                  value={row.nameUr ?? ''}
                  dir="rtl"
                  onChange={(e) => update(i, { nameUr: e.target.value || null })}
                />
                <SelectField
                  label={t('stages.position')}
                  value={row.position}
                  onChange={(e) =>
                    update(i, {
                      position: e.target.value as 'before_stitching' | 'after_stitching',
                    })
                  }
                  options={[
                    { value: 'before_stitching', label: t('stages.before_stitching') },
                    { value: 'after_stitching', label: t('stages.after_stitching') },
                  ]}
                />
              </>
            )}
            {['stitching', 'trial', 'delivery'].includes(row.key ?? '') ? (
              <p>{t('work.shared')}</p>
            ) : (
              <SelectField
                label={t('stages.defaultUser')}
                value={row.defaultUserId ?? ''}
                onChange={(e) => update(i, { defaultUserId: e.target.value || null })}
                options={[
                  { value: '', label: t('stages.nobody') },
                  ...(people.data?.users ?? []).map((u) => ({ value: u.id, label: u.name })),
                ]}
              />
            )}
            <SelectField
              label={t('stages.defaultRole')}
              value={row.defaultRoleId ?? ''}
              onChange={(e) => update(i, { defaultRoleId: e.target.value || null })}
              options={[
                { value: '', label: t('stages.nobody') },
                ...(people.data?.roles ?? []).map((r) => ({ value: r.id, label: r.name })),
              ]}
            />
          </div>
          {(!row.builtIn || row.key === 'trial') && (
            <Checkbox
              label={t('stages.enabled')}
              checked={row.enabled}
              onChange={(e) => update(i, { enabled: e.target.checked })}
            />
          )}
        </section>
      ))}
      <div className="tl-row">
        <Button
          variant="secondary"
          onClick={() =>
            setRows((all) => [
              ...all,
              {
                builtIn: false,
                nameEn: '',
                nameUr: null,
                position: 'after_stitching',
                enabled: true,
                defaultUserId: null,
                defaultRoleId: null,
              },
            ])
          }
        >
          {t('stages.add')}
        </Button>
        <Button disabled={save.isPending} onClick={() => save.mutate()}>
          {t('common.save')}
        </Button>
      </div>
    </Card>
  );
}
