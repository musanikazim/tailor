import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, TextField } from '@tailor/ui';
import { api, ApiError, errorText, unwrap } from '../api/client';
import { useMe } from '../app/me';

/** The user's own account: password and notices. */
export function AccountPage() {
  const { t, i18n } = useTranslation();
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string }>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const notices = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: async () =>
      unwrap(await api.GET('/me/notifications', { params: { query: { limit: 50 } } })),
    enabled: me?.kind === 'shop',
  });

  const markRead = useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.POST('/me/notifications/{id}/read', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setMessage(undefined);
    setFieldErrors({});
    if (form.get('newPassword') !== form.get('confirmPassword')) {
      setFieldErrors({ confirmPassword: t('signIn.problems.MISMATCH') });
      return;
    }
    try {
      unwrap(
        await api.POST('/me/password', {
          body: {
            currentPassword: String(form.get('currentPassword')),
            newPassword: String(form.get('newPassword')),
          },
        }),
      );
      formElement.reset();
      setMessage({ kind: 'success', text: t('account.passwordChanged') });
    } catch (e) {
      setMessage({ kind: 'error', text: errorText(e) });
      if (e instanceof ApiError) {
        setFieldErrors(
          Object.fromEntries(
            Object.entries(e.fieldErrors()).map(([k, v]) => [
              k,
              t(`signIn.problems.${v}`, { defaultValue: v }),
            ]),
          ),
        );
      }
    }
  }

  if (!me) return null;
  const dateFormat = new Intl.DateTimeFormat(i18n.language === 'ur' ? 'ur-PK' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <>
      <h1 className="page-title">{t('menu.account')}</h1>

      {me.kind === 'shop' && (
        <Card title={t('account.notices')}>
          {notices.data?.items.length === 0 && <p className="tl-muted">{t('account.noNotices')}</p>}
          {notices.data?.items.map((n) => (
            <div
              key={n.id}
              className="tl-row"
              style={{
                justifyContent: 'space-between',
                borderBlockEnd: '1px solid var(--tl-border)',
                paddingBlock: '0.5rem',
              }}
            >
              <div>
                <strong>
                  {t(`notices.${n.kind}`, {
                    name: String(n.data.displayName ?? n.data.username ?? ''),
                  })}
                </strong>
                {Array.isArray(n.data.gained) && (
                  <div className="tl-muted tl-ltr">{(n.data.gained as string[]).join(', ')}</div>
                )}
                <div className="tl-muted">{dateFormat.format(new Date(n.createdAt))}</div>
              </div>
              {!n.readAt && (
                <Button variant="ghost" onClick={() => markRead.mutate(n.id)}>
                  {t('account.markRead')}
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}

      <Card title={t('account.changePassword')}>
        {message && <Alert kind={message.kind}>{message.text}</Alert>}
        <form onSubmit={changePassword} style={{ maxWidth: '24rem' }}>
          <TextField
            name="currentPassword"
            type="password"
            label={t('account.currentPassword')}
            autoComplete="current-password"
            required
            dir="ltr"
            error={fieldErrors.currentPassword}
          />
          <TextField
            name="newPassword"
            type="password"
            label={t('signIn.newPassword')}
            autoComplete="new-password"
            required
            dir="ltr"
            hint={t('signIn.passwordRule')}
            error={fieldErrors.newPassword}
          />
          <TextField
            name="confirmPassword"
            type="password"
            label={t('signIn.confirmPassword')}
            autoComplete="new-password"
            required
            dir="ltr"
            error={fieldErrors.confirmPassword}
          />
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Card>
    </>
  );
}
