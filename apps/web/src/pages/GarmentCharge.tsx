import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Form } from '@tailor/contract';
import { Alert, Button, Dialog, TextField } from '@tailor/ui';
import { api, errorText, unwrap } from '../api/client';
import { parseMoney } from '@tailor/rules';

export function GarmentCharge({ form }: { form: Form }) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState<{ price: string; version: number } | null>(null);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async ({ price, version }: { price: string; version: number }) =>
      unwrap(
        await api.PATCH('/forms/{id}/charge', {
          params: { path: { id: form.id } },
          body: { version, defaultCharge: price.trim() || null },
        }),
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['forms'] });
      setDraft(null);
    },
  });
  const name = i18n.language === 'ur' && form.nameUr ? form.nameUr : form.nameEn;
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          save.reset();
          setDraft({ price: form.defaultCharge ?? '', version: form.version });
        }}
      >
        {t('prices.set')} · {name} {form.defaultCharge && <bdi>{form.defaultCharge}</bdi>}
      </Button>
      {draft && (
        <Dialog open title={name} onClose={() => setDraft(null)}>
          <TextField
            label={t('prices.default')}
            hint={t('prices.hint')}
            dir="ltr"
            inputMode="decimal"
            value={draft.price}
            onChange={(e) => setDraft({ ...draft, price: e.target.value })}
          />
          {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
          <div className="tl-row">
            <Button
              disabled={
                save.isPending || (!!draft.price.trim() && parseMoney(draft.price) === null)
              }
              onClick={() => save.mutate(draft)}
            >
              {t('common.save')}
            </Button>
            <Button variant="secondary" onClick={() => setDraft(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
