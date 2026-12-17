import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { PlatformShop } from '@tailor/contract';
import { Alert, Badge, Button, Card, Dialog, Ltr, TextField } from '@tailor/ui';
import { api, errorText, unwrap } from '../api/client';

/** Platform console (S14, ACC-12): create, activate and block shops. */
export function PlatformShopsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [changing, setChanging] = useState<{
    shop: PlatformShop;
    action: 'block' | 'activate' | 'reset';
  }>();
  const [secret, setSecret] = useState<{ username: string; password: string }>();

  const shops = useQuery({
    queryKey: ['platform', 'shops'],
    queryFn: async () =>
      unwrap(await api.GET('/platform/shops', { params: { query: { limit: 200 } } })),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['platform', 'shops'] });

  const create = useMutation({
    mutationFn: async (form: FormData) =>
      unwrap(
        await api.POST('/platform/shops', {
          body: {
            code: String(form.get('code')).trim(),
            name: String(form.get('name')).trim(),
            superAdmin: {
              username: String(form.get('username')).trim(),
              displayName: String(form.get('displayName')).trim(),
            },
          },
        }),
      ),
    onSuccess: async (result) => {
      setCreating(false);
      setSecret({
        username: result.superAdmin.username,
        password: result.superAdmin.temporaryPassword,
      });
      await refresh();
    },
  });

  const change = useMutation({
    mutationFn: async (form: FormData) => {
      const { shop, action } = changing!;
      const reason = String(form.get('reason')).trim();
      const path = { params: { path: { id: shop.id } } };
      if (action === 'block')
        unwrap(await api.POST('/platform/shops/{id}/block', { ...path, body: { reason } }));
      if (action === 'activate')
        unwrap(await api.POST('/platform/shops/{id}/activate', { ...path, body: { reason } }));
      if (action === 'reset') {
        const username = String(form.get('username')).trim();
        const result = unwrap(
          await api.POST('/platform/shops/{id}/super-admin-password-reset', {
            ...path,
            body: { username, reason },
          }),
        );
        setSecret({ username, password: result.temporaryPassword });
      }
    },
    onSuccess: async () => {
      setChanging(undefined);
      await refresh();
    },
  });

  const submit =
    (mutation: { mutate: (f: FormData) => void }) => (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      mutation.mutate(new FormData(event.currentTarget));
    };

  return (
    <>
      <h1 className="page-title">{t('menu.shops')}</h1>
      <Card actions={<Button onClick={() => setCreating(true)}>{t('platform.newShop')}</Button>}>
        <table className="tl-table">
          <thead>
            <tr>
              <th>{t('platform.code')}</th>
              <th>{t('platform.name')}</th>
              <th>{t('platform.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shops.data?.items.map((shop) => (
              <tr key={shop.id}>
                <td>
                  <Ltr>{shop.code}</Ltr>
                </td>
                <td>{shop.name}</td>
                <td>
                  <Badge tone={shop.status === 'active' ? 'gold' : 'red'}>
                    {t(`platform.statuses.${shop.status}`)}
                  </Badge>
                </td>
                <td>
                  <div className="tl-row">
                    {shop.status === 'active' ? (
                      <Button
                        variant="ghost"
                        onClick={() => setChanging({ shop, action: 'block' })}
                      >
                        {t('platform.block')}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        onClick={() => setChanging({ shop, action: 'activate' })}
                      >
                        {t('platform.activate')}
                      </Button>
                    )}
                    <Button variant="ghost" onClick={() => setChanging({ shop, action: 'reset' })}>
                      {t('platform.resetSuperAdmin')}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Dialog open={creating} onClose={() => setCreating(false)} title={t('platform.newShop')}>
        {create.error && <Alert kind="error">{errorText(create.error)}</Alert>}
        <form onSubmit={submit(create)}>
          <TextField
            name="code"
            label={t('platform.code')}
            hint={t('platform.codeHint')}
            required
            dir="ltr"
            pattern="[A-Za-z0-9-]{2,20}"
          />
          <TextField name="name" label={t('platform.name')} required />
          <TextField name="displayName" label={t('platform.superAdminName')} required />
          <TextField name="username" label={t('platform.superAdminUsername')} required dir="ltr" />
          <div className="tl-row">
            <Button type="submit" disabled={create.isPending}>
              {t('common.create')}
            </Button>
            <Button variant="secondary" onClick={() => setCreating(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={!!changing}
        onClose={() => setChanging(undefined)}
        title={
          changing ? t(`platform.confirm.${changing.action}`, { name: changing.shop.name }) : ''
        }
      >
        {change.error && <Alert kind="error">{errorText(change.error)}</Alert>}
        <form onSubmit={submit(change)}>
          {changing?.action === 'reset' && (
            <TextField
              name="username"
              label={t('platform.superAdminUsername')}
              required
              dir="ltr"
            />
          )}
          <TextField name="reason" label={t('platform.reason')} required minLength={3} />
          <div className="tl-row">
            <Button
              type="submit"
              variant={changing?.action === 'block' ? 'danger' : 'primary'}
              disabled={change.isPending}
            >
              {t('common.confirm')}
            </Button>
            <Button variant="secondary" onClick={() => setChanging(undefined)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={!!secret}
        onClose={() => setSecret(undefined)}
        title={t('users.temporaryPassword')}
      >
        <p>{t('platform.passwordHelp', { username: secret?.username })}</p>
        <p>
          <span className="tl-secret">{secret?.password}</span>
        </p>
        {secret && <CopyPassword key={secret.username} password={secret.password} />}
        <form method="dialog">
          <Button type="submit">{t('common.done')}</Button>
        </form>
      </Dialog>
    </>
  );
}

function CopyPassword({ password }: { password: string }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'copied' | 'manual'>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }
  return (
    <div>
      <Button type="button" variant="secondary" onClick={copy}>
        {t('platform.copyPassword')}
      </Button>
      <p role="status">{status && t(`platform.${status}`)}</p>
    </div>
  );
}
