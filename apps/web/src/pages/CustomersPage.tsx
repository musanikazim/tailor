import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Button, Card, Ltr, TextField } from '@tailor/ui';
import { api, unwrap } from '../api/client';
import { can, useMe } from '../app/me';
import { CustomerForm } from './CustomerForm';

/** Customer search and registration (S3, CUS-1, CUS-2, CUS-5). */
export function CustomersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const search = q.trim();

  const customers = useQuery({
    queryKey: ['customers', 'search', search],
    queryFn: async () =>
      unwrap(
        await api.GET('/customers', {
          params: { query: { ...(search ? { q: search } : {}), limit: 50 } },
        }),
      ),
  });

  if (adding)
    return (
      <>
        <h1 className="page-title">{t('customers.new')}</h1>
        <CustomerForm
          customer={null}
          // A number typed in the search box starts the new record.
          initialPhone={/^[+\d\s-]+$/.test(search) ? search : ''}
          onSaved={async (customer) => {
            await queryClient.invalidateQueries({ queryKey: ['customers'] });
            void navigate(`/customers/${customer.id}`);
          }}
          onCancel={() => setAdding(false)}
        />
      </>
    );

  return (
    <>
      <h1 className="page-title">{t('menu.customers')}</h1>
      <Card
        actions={
          can(me.data, 'customers.create') && (
            <Button onClick={() => setAdding(true)}>{t('customers.new')}</Button>
          )
        }
      >
        <TextField
          label={t('customers.search')}
          hint={t('customers.searchHint')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          type="search"
          autoFocus
        />
        <table className="tl-table">
          <thead>
            <tr>
              <th>{t('customers.name')}</th>
              <th>{t('customers.phone')}</th>
              <th>{t('customers.cnic')}</th>
              <th>{t('customers.guardian')}</th>
            </tr>
          </thead>
          <tbody>
            {customers.data?.items.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link to={`/customers/${c.id}`}>{c.name}</Link>
                </td>
                <td>
                  <Ltr>{c.phone}</Ltr>
                </td>
                <td>{c.cnic && <Ltr>{c.cnic}</Ltr>}</td>
                <td>{c.guardianName}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {customers.data?.items.length === 0 && <p className="tl-muted">{t('customers.none')}</p>}
      </Card>
    </>
  );
}
