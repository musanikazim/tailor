import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext } from 'react-router';
import { Alert, Button, Badge, Card, Ltr, SelectField, TextField } from '@tailor/ui';
import { formatDate } from '@tailor/receipts';
import { api, errorText, unwrap } from '../../api/client';
import { useMe } from '../../app/me';
import { BranchRequired } from '../BranchRequired';

const queues = ['mine', 'unassigned', 'completed'] as const;
export function TailorDashboard() {
  const branchId = useOutletContext<string | null>();
  return branchId ? <BranchWork key={branchId} branchId={branchId} /> : <BranchRequired />;
}

function BranchWork({ branchId }: { branchId: string }) {
  const { t, i18n } = useTranslation();
  const { data: me } = useMe();
  const [queue, setQueue] = useState<(typeof queues)[number]>('mine');
  const [offset, setOffset] = useState(0);
  const [period, setPeriod] = useState<'month' | 'last30' | 'all' | 'custom'>('month');
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const invalid = period === 'custom' && (!from || !to || from > to);

  const { data, error } = useQuery({
    queryKey: ['work-items', 'overview', me?.user.id, branchId, queue, offset, period, from, to],
    enabled: !invalid,
    queryFn: async () =>
      unwrap(
        await api.GET('/work-items/overview', {
          params: {
            query: {
              branchId,
              queue,
              offset,
              period,
              ...(period === 'custom' ? { from, to } : {}),
            },
          },
        }),
      ),
    gcTime: 0,
    refetchInterval: 10000,
  });
  const total = data?.[queue].pieces ?? 0;
  return (
    <>
      <h1 className="page-title">
        {t('dashboard.title')} · {me?.branches.find((b) => b.id === branchId)?.name}
      </h1>
      <div className="work-stats">
        {queues.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={queue === k}
            onClick={() => {
              setQueue(k);
              setOffset(0);
              if (invalid) setPeriod('month');
            }}
          >
            <strong>{t('tailorStats.' + k)}</strong>
            <span>
              <b>{data?.[k].orders ?? '…'}</b> {t('menu.orders')}
            </span>
            <span>{t('tailorStats.pieces', { n: data?.[k].pieces ?? '…' })}</span>
            <small>{t('tailorStats.' + (k === 'completed' ? period : 'current'))}</small>
          </button>
        ))}
      </div>
      <Card title={t('tailorStats.' + queue)}>
        {queue === 'completed' && (
          <div className="tl-row">
            <SelectField
              label={t('tailorStats.period')}
              value={period}
              onChange={(e) => {
                setOffset(0);
                setPeriod(e.target.value as typeof period);
              }}
              options={['month', 'last30', 'all', 'custom'].map((value) => ({
                value,
                label: t('tailorStats.' + value),
              }))}
            />
            {period === 'custom' && (
              <>
                <TextField
                  label={t('tailorStats.from')}
                  type="date"
                  value={from}
                  onChange={(e) => {
                    setOffset(0);
                    setFrom(e.target.value);
                  }}
                />
                <TextField
                  label={t('tailorStats.to')}
                  type="date"
                  value={to}
                  onChange={(e) => {
                    setOffset(0);
                    setTo(e.target.value);
                  }}
                />
                {invalid && <p>{t('tailorStats.range')}</p>}
              </>
            )}
          </div>
        )}
        {error && <Alert kind="error">{errorText(error)}</Alert>}
        {data && !total && <p>{t('tailorStats.empty')}</p>}
        {data?.items.map((row) => {
          const content = (
            <>
              <span>
                <strong>
                  <Ltr>{row.receiptNo}</Ltr>
                </strong>
                <br />
                {row.customerName}
              </span>
              <span>
                {i18n.language === 'ur' && row.nameUr ? row.nameUr : row.nameEn} ·{' '}
                <bdi>
                  {row.pieceNo}/{row.quantity}
                </bdi>
              </span>
              <span>
                {row.completedAt ? t('tailorStats.finished') : t('tailorStats.due')}{' '}
                <Ltr>
                  {row.completedAt
                    ? new Intl.DateTimeFormat(i18n.language === 'ur' ? 'ur-PK' : 'en-GB', {
                        timeZone: data.timezone,
                      }).format(new Date(row.completedAt))
                    : formatDate(row.dueDate)}
                </Ltr>
              </span>
              <Badge tone="beige">{t('orders.pieceStatuses.' + row.status)}</Badge>
            </>
          );
          return queue === 'completed' ? (
            <div key={row.id} className="work-record">
              {content}
            </div>
          ) : (
            <Link
              key={row.id}
              className="work-record"
              to={
                '/work?' +
                new URLSearchParams({
                  queue: queue === 'unassigned' ? 'team' : queue,
                  q: row.receiptNo,
                })
              }
            >
              {content}
            </Link>
          );
        })}
        {(offset > 0 || total > 12) && (
          <div className="tl-row">
            <Button
              disabled={offset === 0}
              variant="secondary"
              onClick={() => setOffset(offset - 12)}
            >
              {t('common.back')}
            </Button>
            <span>
              {offset + 1}–{Math.min(total, offset + 12)} / {total}
            </span>
            <Button disabled={offset + 12 >= total} onClick={() => setOffset(offset + 12)}>
              {t('tailorStats.next')}
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
