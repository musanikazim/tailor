import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Role } from '@tailor/contract';
import { Alert, Button, Card, TextAreaField, TextField } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { PermissionPicker } from './PermissionPicker';

/** Roles and their permissions (S10, ACC-5). */
export function RolesPage() {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: async () => unwrap(await api.GET('/roles', { params: { query: { limit: 200 } } })),
  });

  if (editing)
    return <RoleForm role={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />;

  return (
    <>
      <h1 className="page-title">{t('menu.roles')}</h1>
      <Card actions={<Button onClick={() => setEditing('new')}>{t('roles.new')}</Button>}>
        <table className="tl-table">
          <thead>
            <tr>
              <th>{t('roles.name')}</th>
              <th>{t('roles.permissionCount')}</th>
              <th>{t('roles.users')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {roles.data?.items.map((role) => (
              <tr key={role.id}>
                <td>
                  <strong>{role.name}</strong>
                  {role.description && <div className="tl-muted">{role.description}</div>}
                </td>
                <td className="tl-ltr">{role.permissions.length}</td>
                <td className="tl-ltr">{role.userCount}</td>
                <td>
                  <Button variant="ghost" onClick={() => setEditing(role)}>
                    {t('common.edit')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function RoleForm({ role, onDone }: { role: Role | null; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [permissions, setPermissions] = useState<string[]>(role?.permissions ?? []);
  // One key per create action, kept if the user presses Save again after an error.
  const [idempotencyKey] = useState(newIdempotencyKey);

  const save = useMutation({
    mutationFn: async () => {
      const body = { name, description: description || null, permissions };
      if (role) {
        return unwrap(
          await api.PATCH('/roles/{id}', {
            params: { path: { id: role.id } },
            body: { ...body, version: role.version },
          }),
        );
      }
      return unwrap(
        await api.POST('/roles', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body,
        }),
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['roles'] });
      onDone();
    },
  });

  const remove = useMutation({
    mutationFn: async () =>
      unwrap(await api.DELETE('/roles/{id}', { params: { path: { id: role!.id } } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['roles'] });
      onDone();
    },
  });

  const error = save.error ?? remove.error;

  return (
    <>
      <h1 className="page-title">{role ? t('roles.edit') : t('roles.new')}</h1>
      <Card>
        {error && <Alert kind="error">{errorText(error)}</Alert>}
        <div className="tl-grid">
          <TextField
            label={t('roles.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <TextAreaField
            label={t('roles.description')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <h2 className="tl-card__title">{t('roles.permissions')}</h2>
        <PermissionPicker value={permissions} onChange={setPermissions} />
        <div className="tl-row">
          <Button onClick={() => save.mutate()} disabled={save.isPending || name.trim().length < 2}>
            {t('common.save')}
          </Button>
          <Button variant="secondary" onClick={onDone}>
            {t('common.cancel')}
          </Button>
          {role && role.userCount === 0 && (
            <Button variant="danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
              {t('common.delete')}
            </Button>
          )}
        </div>
      </Card>
    </>
  );
}
