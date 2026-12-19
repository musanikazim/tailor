import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Dialog, SelectField, TextField } from '@tailor/ui';
import { formatAmount, formatDate } from '@tailor/receipts';
import { formatMoney, parseMoney } from '@tailor/rules';
import type { components } from '@tailor/contract';
import { api, unwrap, errorText, newIdempotencyKey, ApiError } from '../api/client';
import { useMe, can } from '../app/me';

type Report = components['schemas']['WageReport'];
type Change = components['schemas']['WageChange'];
type Action = 'rates' | 'day' | 'payment' | 'adjust';
const columns = ['opening', 'earned', 'paid', 'closing'] as const;
const label = (f: Report['forms'][number], lang: string) =>
  lang === 'ur' && f.nameUr ? f.nameUr : f.nameEn;
function total(rows: Report['employees'], key: (typeof columns)[number]) {
  return formatMoney(rows.reduce((a, r) => a + BigInt(r[key].replace('.', '')), 0n));
}

export function WagesPage() {
  const { data: me } = useMe();
  const manage = can(me, 'wages.manage');
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState('');
  const [employeeId, setEmployee] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [saved, setSaved] = useState(false);
  const { data, error } = useQuery({
    queryKey: ['wages', me?.user.id, month, employeeId],
    gcTime: 0,
    refetchInterval: 30000,
    queryFn: async () =>
      unwrap(
        await api.GET('/wages', {
          params: { query: { ...(employeeId ? { employeeId } : {}), ...(month ? { month } : {}) } },
        }),
      ),
  });
  if (error) return <Alert kind="error">{errorText(error)}</Alert>;
  if (!data) return <p>…</p>;
  const person = data.employees.find((u) => u.id === data.employeeId);
  const plan = data.plan;
  const select = (id: string) => {
    setEmployee(id);
    setSaved(false);
  };
  return (
    <>
      <h1 className="page-title">{t(manage ? 'menu.wages' : 'menu.myWages')}</h1>
      <div className="tl-row wage-filters">
        <TextField
          label={t('staff.month')}
          type="month"
          value={data.month}
          onChange={(e) => {
            setMonth(e.target.value);
            setSaved(false);
          }}
        />
        {manage && (
          <SelectField
            label={t('staff.employee')}
            value={employeeId}
            options={[
              { value: '', label: t('staff.all') },
              ...data.employees.map((u) => ({ value: u.id, label: u.name })),
            ]}
            onChange={(e) => select(e.target.value)}
          />
        )}
        {manage && person && (
          <Button variant="secondary" onClick={() => select('')}>
            {t('staff.all')}
          </Button>
        )}
      </div>
      <div className="wage-summary">
        {columns.map((key) => (
          <div key={key}>
            <span>{t('staff.' + key)}</span>
            <strong dir="ltr">
              {data.currency} {formatAmount(person ? person[key] : total(data.employees, key))}
            </strong>
          </div>
        ))}
      </div>
      {!person ? (
        <Card title={t('staff.summary')}>
          <div className="wage-staff">
            {data.employees.map((u) => (
              <button key={u.id} type="button" onClick={() => select(u.id)}>
                <strong>{u.name}</strong>
                {columns.map((key) => (
                  <span key={key}>
                    {t('staff.' + key)} <bdi dir="ltr">{formatAmount(u[key])}</bdi>
                  </span>
                ))}
              </button>
            ))}
          </div>
        </Card>
      ) : (
        <>
          <Card title={person.name}>
            {saved && <Alert kind="success">{t('common.saved')}</Alert>}
            <div className="wage-rates">
              {!plan ? (
                <p>{t('staff.noPlan')}</p>
              ) : (
                <>
                  <strong>
                    {t('staff.' + plan.kind)} · {t('staff.effective')}{' '}
                    <bdi>{formatDate(plan.date)}</bdi>
                  </strong>
                  {plan.amount && <bdi>{formatAmount(plan.amount)}</bdi>}
                  {plan.rates.map((rate) => {
                    const form = data.forms.find((f) => f.id === rate.formId);
                    return (
                      <span key={rate.formId}>
                        {form && label(form, i18n.language)} ·{' '}
                        <bdi>{formatAmount(rate.amount)}</bdi>
                      </span>
                    );
                  })}
                </>
              )}
            </div>
            {manage && (
              <div className="tl-row">
                {(['rates', 'day', 'payment', 'adjust'] as const).map((k) =>
                  k === 'day' && plan?.kind !== 'daily' ? null : (
                    <Button
                      key={k}
                      variant={
                        k === 'payment' || (!plan && k === 'rates') ? 'primary' : 'secondary'
                      }
                      onClick={() => {
                        setAction(k);
                        setSaved(false);
                      }}
                    >
                      {t('staff.' + k)}
                    </Button>
                  ),
                )}
              </div>
            )}
          </Card>
          <Card title={t('staff.ledger') + ' · ' + data.month}>
            {!data.entries.length && <p>{t('staff.empty')}</p>}
            {data.entries.map((row) => (
              <div key={row.id} className="wage-row">
                <bdi>{formatDate(row.date)}</bdi>
                <div>
                  <strong>{t('staff.' + row.kind + 'Entry')}</strong>
                  {row.note && <div>{row.note}</div>}
                </div>
                <bdi dir="ltr">
                  {row.amount.startsWith('-') ? '' : '+'}
                  {formatAmount(row.amount)}
                </bdi>
                <span>
                  {t('staff.balance')} <bdi dir="ltr">{formatAmount(row.balance)}</bdi>
                </span>
              </div>
            ))}
          </Card>
          {manage && action && (
            <Editor
              data={data}
              name={person.name}
              action={action}
              close={() => setAction(null)}
              done={(date) => {
                setMonth(date.slice(0, 7));
                setSaved(true);
                setAction(null);
              }}
            />
          )}
        </>
      )}
    </>
  );
}

function Editor({
  data,
  name,
  action,
  close,
  done,
}: {
  data: Report;
  name: string;
  action: Action;
  close: () => void;
  done: (date: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const [date, setDate] = useState(
    action === 'day' && data.month < data.today.slice(0, 7) ? data.month + '-01' : data.today,
  );
  const [amount, setAmount] = useState(action === 'rates' ? (data.plan?.amount ?? '') : '');
  const [note, setNote] = useState('');
  const [kind, setKind] = useState<Change['kind']>(
    action === 'rates' ? (data.plan?.kind ?? 'daily') : action === 'adjust' ? 'credit' : action,
  );
  const [rates, setRates] = useState<Record<string, string>>(() =>
    Object.fromEntries((data.plan?.rates ?? []).map((r) => [r.formId, r.amount])),
  );
  const [key, setKey] = useState(newIdempotencyKey);
  const save = useMutation({
    mutationFn: async (body: Change) =>
      unwrap(await api.POST('/wages', { params: { header: { 'Idempotency-Key': key } }, body })),
    onSuccess: async (_, input) => {
      await client.invalidateQueries({ queryKey: ['wages'] });
      done(input.date);
    },
  });
  const prices = Object.entries(rates)
    .filter(([, value]) => value.trim())
    .map(([formId, value]) => ({ formId, amount: value.trim() }));
  const valid = (v: string) => (parseMoney(v) ?? 0n) > 0n;
  const ok =
    date &&
    date <= data.today &&
    (kind === 'piece'
      ? prices.length > 0 && prices.every((r) => valid(r.amount))
      : kind === 'day' || valid(amount)) &&
    (action !== 'adjust' || !!note.trim());
  const choices = action === 'rates' ? ['daily', 'piece'] : ['credit', 'deduction'];
  const code = save.error instanceof ApiError ? save.error.problem.code : '';
  return (
    <Dialog open title={t('staff.' + action)} onClose={close}>
      <p>
        <strong>{name}</strong>
      </p>
      <div
        onChange={() => {
          setKey(newIdempotencyKey());
          save.reset();
        }}
      >
        <fieldset className="wage-inputs" disabled={save.isPending}>
          {(action === 'rates' || action === 'adjust') && (
            <SelectField
              label={t('staff.method')}
              value={kind}
              options={choices.map((value) => ({ value, label: t('staff.' + value) }))}
              onChange={(e) => setKind(e.target.value as Change['kind'])}
            />
          )}
          <TextField
            type="date"
            max={data.today}
            label={t(action === 'rates' ? 'staff.effective' : 'staff.date')}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          {kind === 'piece' ? (
            <>
              <p className="tl-muted">{t('staff.hint')}</p>
              {data.forms.map((f) => (
                <TextField
                  key={f.id}
                  dir="ltr"
                  inputMode="decimal"
                  label={label(f, i18n.language)}
                  value={rates[f.id] ?? ''}
                  onChange={(e) => setRates({ ...rates, [f.id]: e.target.value })}
                />
              ))}
            </>
          ) : kind === 'day' ? (
            <p>{t('staff.dayHint')}</p>
          ) : (
            <TextField
              dir="ltr"
              inputMode="decimal"
              label={t('staff.amount') + ' (' + data.currency + ')'}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
          {action !== 'rates' && (
            <TextField
              label={t(action === 'adjust' ? 'staff.reason' : 'staff.note')}
              value={note}
              maxLength={250}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </fieldset>
      </div>
      {save.error && (
        <Alert kind="error">
          {code === 'ALREADY_EXISTS'
            ? t('staff.duplicate')
            : code === 'AMOUNT_TOO_HIGH'
              ? t('staff.over')
              : code === 'STATUS_NOT_ALLOWED'
                ? t('staff.noDaily')
                : errorText(save.error)}
        </Alert>
      )}
      <div className="tl-row">
        <Button
          disabled={!ok || save.isPending}
          onClick={() =>
            save.mutate({
              kind,
              employeeId: data.employeeId!,
              date,
              ...(kind === 'piece'
                ? { rates: prices }
                : kind === 'day'
                  ? {}
                  : { amount: amount.trim() }),
              ...(note.trim() ? { note: note.trim() } : {}),
            })
          }
        >
          {t('common.save')}
        </Button>
        <Button disabled={save.isPending} variant="secondary" onClick={close}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}
