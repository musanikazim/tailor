import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { User } from '@tailor/contract';
import { Alert, Badge, Button, Card, Checkbox, Dialog, SelectField, TextField } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { PermissionPicker } from './PermissionPicker';
import { CopyPassword } from './CopyPassword';

/** Users, their roles, extra permissions and branches (S10, ACC-3, ACC-5 to ACC-7). */
export function UsersPage() {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const users = useQuery({
    queryKey: ['users'],
    queryFn: async () => unwrap(await api.GET('/users', { params: { query: { limit: 200 } } })),
  });

  if (editing)
    return <UserForm user={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />;

  return (
    <>
      <h1 className="page-title">{t('menu.users')}</h1>
      <Card actions={<Button onClick={() => setEditing('new')}>{t('users.new')}</Button>}>
        <div style={{ overflowX: 'auto' }}>
          <table className="tl-table">
            <thead>
              <tr>
                <th>{t('users.name')}</th>
                <th>{t('users.username')}</th>
                <th>{t('users.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.data?.items.map((user) => (
                <tr key={user.id}>
                  <td>{user.displayName}</td>
                  <td className="tl-ltr">{user.username}</td>
                  <td>
                    <div className="tl-row">
                      <Badge tone={user.status === 'active' ? 'gold' : 'red'}>
                        {t(`users.statuses.${user.status}`)}
                      </Badge>
                      {user.lockedUntil && <Badge tone="red">{t('users.locked')}</Badge>}
                      {user.mustChangePassword && <Badge>{t('users.mustChange')}</Badge>}
                    </div>
                  </td>
                  <td>
                    <Button variant="ghost" onClick={() => setEditing(user)}>
                      {t('common.edit')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function UserForm({ user, onDone }: { user: User | null; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: async () => unwrap(await api.GET('/roles', { params: { query: { limit: 200 } } })),
  });
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: async () => unwrap(await api.GET('/branches', { params: { query: { limit: 200 } } })),
  });

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [status, setStatus] = useState<User['status']>(user?.status ?? 'active');
  const [roleIds, setRoleIds] = useState<string[]>(user?.roleIds ?? []);
  const [branchIds, setBranchIds] = useState<string[]>(user?.branchIds ?? []);
  const [allBranches, setAllBranches] = useState(user?.allBranches ?? false);
  const [permissions, setPermissions] = useState<string[]>(user?.permissions ?? []);
  const [password, setPassword] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [idempotencyKey] = useState(newIdempotencyKey);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['users'] });

  const save = useMutation({
    mutationFn: async () => {
      const body = { displayName, roleIds, branchIds, allBranches, permissions };
      if (user) {
        return unwrap(
          await api.PATCH('/users/{id}', {
            params: { path: { id: user.id } },
            body: { ...body, status, version: user.version },
          }),
        );
      }
      const created = unwrap(
        await api.POST('/users', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: { ...body, username },
        }),
      );
      setPassword(created.temporaryPassword);
      return created.user;
    },
    onSuccess: async () => {
      await refresh();
      if (user) onDone();
    },
  });

  const action = useMutation({
    mutationFn: async (kind: 'password-reset' | 'unlock' | 'two-step-reset') => {
      const params = { params: { path: { id: user!.id } } };
      if (kind === 'password-reset') {
        setPassword(unwrap(await api.POST('/users/{id}/password-reset', params)).temporaryPassword);
      } else if (kind === 'unlock') {
        unwrap(await api.POST('/users/{id}/unlock', params));
        setNotice(t('users.unlocked'));
      } else {
        unwrap(await api.POST('/users/{id}/two-step-reset', params));
        setNotice(t('users.twoStepCleared'));
      }
    },
    onSuccess: refresh,
  });

  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...list, id] : list.filter((x) => x !== id);
  const error = save.error ?? action.error;

  return (
    <>
      <h1 className="page-title">{user ? t('users.edit') : t('users.new')}</h1>
      <Card>
        {error && <Alert kind="error">{errorText(error)}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}
        <div className="tl-grid">
          <TextField
            label={t('users.name')}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
          <TextField
            label={t('users.username')}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={!!user}
            required
            dir="ltr"
          />
          {user && (
            <SelectField
              label={t('users.status')}
              value={status}
              onChange={(e) => setStatus(e.target.value as User['status'])}
              options={[
                { value: 'active', label: t('users.statuses.active') },
                { value: 'blocked', label: t('users.statuses.blocked') },
              ]}
            />
          )}
        </div>

        <h2 className="tl-card__title">{t('users.roles')}</h2>
        <div className="tl-grid" style={{ marginBlockEnd: '1rem' }}>
          {roles.data?.items.map((role) => (
            <Checkbox
              key={role.id}
              label={role.name}
              checked={roleIds.includes(role.id)}
              onChange={(e) => setRoleIds(toggle(roleIds, role.id, e.target.checked))}
            />
          ))}
        </div>

        <h2 className="tl-card__title">{t('users.branches')}</h2>
        <Checkbox
          label={t('users.allBranches')}
          checked={allBranches}
          onChange={(e) => setAllBranches(e.target.checked)}
        />
        {!allBranches && branchIds.length === 0 && (
          <Alert kind="info">{t('orders.noBranchWarning')}</Alert>
        )}
        {!allBranches && (
          <div className="tl-grid" style={{ marginBlock: '0.5rem 1rem' }}>
            {branches.data?.items.map((branch) => (
              <Checkbox
                key={branch.id}
                label={branch.name}
                checked={branchIds.includes(branch.id)}
                onChange={(e) => setBranchIds(toggle(branchIds, branch.id, e.target.checked))}
              />
            ))}
          </div>
        )}

        <details style={{ marginBlock: '1rem' }}>
          <summary>{t('users.extraPermissions')}</summary>
          <p className="tl-muted">{t('users.extraPermissionsHelp')}</p>
          <PermissionPicker value={permissions} onChange={setPermissions} />
        </details>

        <div className="tl-row">
          <Button
            onClick={() => save.mutate()}
            disabled={save.isPending || displayName.trim().length < 2 || username.trim().length < 2}
          >
            {t('common.save')}
          </Button>
          <Button variant="secondary" onClick={onDone}>
            {t('common.back')}
          </Button>
          {user && (
            <>
              <Button variant="ghost" onClick={() => action.mutate('password-reset')}>
                {t('users.resetPassword')}
              </Button>
              {user.lockedUntil && (
                <Button variant="ghost" onClick={() => action.mutate('unlock')}>
                  {t('users.unlock')}
                </Button>
              )}
              {user.twoStepEnabled && (
                <Button variant="ghost" onClick={() => action.mutate('two-step-reset')}>
                  {t('users.resetTwoStep')}
                </Button>
              )}
            </>
          )}
        </div>
      </Card>

      <Dialog
        open={!!password}
        title={t('users.temporaryPassword')}
        onClose={() => {
          setPassword(undefined);
          if (!user) onDone();
        }}
      >
        <p>{t('users.temporaryPasswordHelp')}</p>
        <p>
          <span className="tl-secret">{password}</span>
        </p>
        {password && <CopyPassword password={password} />}
        <form method="dialog">
          <Button type="submit">{t('common.done')}</Button>
        </form>
      </Dialog>
    </>
  );
}
