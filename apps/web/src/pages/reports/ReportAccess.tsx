import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Alert, Button } from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';
import { can, useMe } from '../../app/me';

const required = ['dashboard.view', 'reports.view', 'payments.view'] as const;

/** ACC-9/10. Apply the same audited permission change as the user editor. */
export function ReportAccess() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const client = useQueryClient();
  const grant = useMutation({
    mutationFn: async () => {
      if (!me || !can(me, 'users.manage')) return;
      const params = { path: { id: me.user.id } };
      const user = unwrap(await api.GET('/users/{id}', { params }));
      const permissions = [
        ...new Set([...user.permissions, ...required.filter((key) => !can(me, key))]),
      ];
      unwrap(
        await api.PATCH('/users/{id}', { params, body: { version: user.version, permissions } }),
      );
    },
    onSuccess: async () => {
      await Promise.all(
        ['users', 'me', 'dashboard'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
  if (!can(me, 'users.manage') || required.every((key) => can(me, key))) return null;
  return (
    <details className="report-access">
      <summary>{t('dashboard.access')}</summary>
      <p>{t('dashboard.accessHint')}</p>
      {grant.error && <Alert kind="error">{errorText(grant.error)}</Alert>}
      <Button disabled={grant.isPending} onClick={() => grant.mutate()}>
        {t('dashboard.enable')}
      </Button>
    </details>
  );
}
