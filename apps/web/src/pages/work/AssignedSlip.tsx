import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Dialog, Ltr } from '@tailor/ui';
import { formatDate } from '@tailor/receipts';
import { api, unwrap, errorText } from '../../api/client';
import { LinkedImage } from '../FormImage';

export function FabricCheck({ file, note }: { file: string | null; note: string | null }) {
  const [large, setLarge] = useState(false);
  const { t } = useTranslation();
  if (!file && !note) return null;
  return (
    <div className="cloth-check">
      {file && (
        <>
          <button type="button" onClick={() => setLarge(true)}>
            <LinkedImage id={file} label={t('orders.fabric.photo')} />
            <span>{t('staff.enlarge')}</span>
          </button>
          {large && (
            <Dialog open title={t('orders.fabric.photo')} onClose={() => setLarge(false)}>
              <div className="cloth-large">
                <LinkedImage id={file} label={t('orders.fabric.photo')} />
              </div>
              <Button onClick={() => setLarge(false)}>{t('common.back')}</Button>
            </Dialog>
          )}
        </>
      )}
      {note && <p>{note}</p>}
    </div>
  );
}

export function AssignedSlip({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const lang = i18n.language === 'ur' ? 'ur' : 'en';
  const { data, error } = useQuery({
    queryKey: ['work-items', 'slip', id, lang],
    enabled: open,
    gcTime: 0,
    retry: false,
    queryFn: async () =>
      unwrap(await api.GET('/work-items/{id}/slip', { params: { path: { id }, query: { lang } } })),
  });
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t('staff.slip')}
      </Button>
      {open && (
        <Dialog open title={t('staff.slip')} onClose={() => setOpen(false)}>
          {error ? (
            <Alert kind="error">{errorText(error)}</Alert>
          ) : !data ? (
            <p>…</p>
          ) : (
            <>
              <strong>
                {data.shop.name} · {data.shop.branchName}
              </strong>
              <p>
                {t('orders.receiptNo')} <Ltr>{data.receiptNo}</Ltr>
              </p>
              {data.garments.map((g, i) => (
                <section key={i}>
                  <h3>
                    {g.name} · {g.pieces.join(', ')}
                  </h3>
                  {(g.trialDate || data.trialDate) && (
                    <p>
                      {t('orders.trialDate')} <Ltr>{formatDate(g.trialDate ?? data.trialDate)}</Ltr>
                    </p>
                  )}
                  <p>
                    {t('orders.deliveryDate')}{' '}
                    <Ltr>{formatDate(g.deliveryDate ?? data.deliveryDate)}</Ltr>
                  </p>
                  <FabricCheck file={data.fabricFileId} note={data.fabricNote} />
                  {g.groups.map((group, j) => (
                    <div key={j}>
                      <strong>{group.title}</strong>
                      <dl className="values-list">
                        {group.items.map((row, k) => (
                          <div key={k} className={row.changed ? 'is-changed' : ''}>
                            <dt>{row.label}</dt>
                            <dd>
                              {row.imageFileId ? (
                                <LinkedImage id={row.imageFileId} label={row.label} />
                              ) : (
                                row.value
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                  {g.instructions && (
                    <p>
                      {t('forms.instructions')} · {g.instructions}
                    </p>
                  )}
                  {g.alteration && (
                    <p>
                      {t('work.alteration')} · {g.alteration.requestText}
                    </p>
                  )}
                </section>
              ))}
            </>
          )}
          <Button onClick={() => setOpen(false)}>{t('common.back')}</Button>
        </Dialog>
      )}
    </>
  );
}
