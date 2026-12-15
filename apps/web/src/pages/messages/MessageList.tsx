import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Message, MessageStatus } from '@tailor/contract';
import { Alert, Badge, Button, Ltr, type BadgeTone } from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';
import { can } from '../../app/can';
import { useMe } from '../../app/me';

const TONES: Record<MessageStatus, BadgeTone> = {
  queued: 'beige',
  sent: 'gold',
  delivered: 'plum',
  failed: 'red',
};

/**
 * Messages with their status, newest first, and a Resend button (MSG-5).
 * Used on the Messages screen and, for one order, on the order page.
 */
export function MessageList({ orderId, status }: { orderId?: string; status?: MessageStatus }) {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const queryClient = useQueryClient();
  const messages = useInfiniteQuery({
    queryKey: ['messages', orderId ?? 'all', status ?? 'all'],
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET('/messages', {
          params: {
            query: {
              limit: 50,
              ...(orderId ? { orderId } : {}),
              ...(status ? { status } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Messages are written by the worker a moment after the change that caused
    // them, and their status changes by itself: look again every few seconds.
    refetchInterval: (query) =>
      query.state.data?.pages.some((p) => p.items.some((m) => m.status === 'queued'))
        ? 3_000
        : 15_000,
  });
  const resend = useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.POST('/messages/{id}/resend', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['messages'] }),
  });
  const when = new Intl.DateTimeFormat(i18n.language === 'ur' ? 'ur-PK' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const rows: Message[] = messages.data?.pages.flatMap((p) => p.items) ?? [];
  const mayResend = can(me.data, 'messages.manage', 'orders.create');

  if (messages.error) return <Alert kind="error">{errorText(messages.error)}</Alert>;
  if (messages.data && rows.length === 0) return <p>{t('messages.none')}</p>;
  return (
    <>
      {resend.error ? <Alert kind="error">{errorText(resend.error)}</Alert> : null}
      <div style={{ overflowX: 'auto' }}>
        <table className="tl-table message-table">
          <thead>
            <tr>
              <th>{t('messages.when')}</th>
              <th>{t('messages.to')}</th>
              <th>{t('messages.wording')}</th>
              <th>{t('reports.columns.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} data-message-event={m.event}>
                <td>{when.format(new Date(m.createdAt))}</td>
                <td>
                  {t(`messages.channels.${m.channel}`)} <Ltr>{m.recipient}</Ltr>
                </td>
                <td>
                  <strong>{t(`messages.events.${m.event}`)}</strong>
                  <div dir={m.language === 'ur' ? 'rtl' : 'ltr'}>{m.body}</div>
                  {m.error ? <div className="tl-hint">{m.error}</div> : null}
                </td>
                <td>
                  <Badge tone={TONES[m.status]}>{t(`messages.statuses.${m.status}`)}</Badge>
                </td>
                <td>
                  {mayResend && m.status !== 'queued' && (
                    <Button variant="secondary" onClick={() => resend.mutate(m.id)}>
                      {t('messages.resend')}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {messages.hasNextPage && (
        <Button variant="secondary" onClick={() => void messages.fetchNextPage()}>
          {t('common.more')}
        </Button>
      )}
    </>
  );
}
