import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Branch } from '@tailor/contract';
import { Alert, Badge, Button, Card, Checkbox, Ltr, TextAreaField, TextField } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';
import { NumberingCard } from './NumberingCard';

/** Branches with their contacts and bank details (S11, SHP-2, SHP-3). */
export function BranchesPage() {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Branch | 'new' | null>(null);
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: async () => unwrap(await api.GET('/branches', { params: { query: { limit: 200 } } })),
  });

  if (editing)
    return (
      <BranchForm branch={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
    );

  return (
    <>
      <h1 className="page-title">{t('menu.branches')}</h1>
      <Card actions={<Button onClick={() => setEditing('new')}>{t('branches.new')}</Button>}>
        <table className="tl-table">
          <thead>
            <tr>
              <th>{t('branches.name')}</th>
              <th>{t('branches.address')}</th>
              <th>{t('branches.phones')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {branches.data?.items.map((branch) => (
              <tr key={branch.id}>
                <td>
                  <strong>{branch.name}</strong>
                  {branch.printBankDetails && (
                    <div>
                      <Badge tone="gold">{t('branches.printsBank')}</Badge>
                    </div>
                  )}
                </td>
                <td>{branch.address}</td>
                <td>
                  {branch.phones.map((p) => (
                    <div key={p}>
                      <Ltr>{p}</Ltr>
                    </div>
                  ))}
                </td>
                <td>
                  <Button variant="ghost" onClick={() => setEditing(branch)}>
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

function BranchForm({ branch, onDone }: { branch: Branch | null; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState(branch?.name ?? '');
  const [address, setAddress] = useState(branch?.address ?? '');
  const [phones, setPhones] = useState((branch?.phones ?? []).join(', '));
  const [email, setEmail] = useState(branch?.email ?? '');
  const [bankDetails, setBankDetails] = useState(branch?.bankDetails ?? '');
  const [printBankDetails, setPrintBankDetails] = useState(branch?.printBankDetails ?? false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        name,
        address,
        phones: phones
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
        email: email.trim() || null,
        bankDetails: bankDetails.trim() || null,
        printBankDetails,
      };
      if (branch) {
        return unwrap(
          await api.PATCH('/branches/{id}', {
            params: { path: { id: branch.id } },
            body: { ...body, version: branch.version },
          }),
        );
      }
      return unwrap(
        await api.POST('/branches', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body,
        }),
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      onDone();
    },
  });

  return (
    <>
      <h1 className="page-title">{branch ? t('branches.edit') : t('branches.new')}</h1>
      <Card>
        {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
        <div className="tl-grid">
          <TextField
            label={t('branches.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <TextField
            label={t('branches.email')}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            dir="ltr"
          />
          <TextField
            label={t('branches.phones')}
            hint={t('branches.phonesHint')}
            value={phones}
            onChange={(e) => setPhones(e.target.value)}
            dir="ltr"
          />
        </div>
        <TextAreaField
          label={t('branches.address')}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          required
        />
        <TextAreaField
          label={t('branches.bankDetails')}
          value={bankDetails}
          onChange={(e) => setBankDetails(e.target.value)}
        />
        <Checkbox
          label={t('branches.printBankDetails')}
          checked={printBankDetails}
          onChange={(e) => setPrintBankDetails(e.target.checked)}
        />
        <p className="tl-muted">{t('branches.printBankDetailsHint')}</p>
        <div className="tl-row">
          <Button
            onClick={() => save.mutate()}
            disabled={save.isPending || name.trim().length < 2 || address.trim().length < 2}
          >
            {t('common.save')}
          </Button>
          <Button variant="secondary" onClick={onDone}>
            {t('common.cancel')}
          </Button>
        </div>
      </Card>
      {branch && <NumberingCard branchId={branch.id} />}
    </>
  );
}
