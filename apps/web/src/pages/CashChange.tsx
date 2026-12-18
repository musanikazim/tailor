import { useTranslation } from 'react-i18next';
import { formatMoney, parseMoney } from '@tailor/rules';
import { Ltr } from '@tailor/ui';

/** Only the applied amount belongs in the ledger (PAY-5). */
export function cashChange(cash: boolean, tendered: string, limit: string) {
  const received = parseMoney(tendered);
  const due = parseMoney(limit);
  if (!cash || received === null || due === null || received <= due) return null;
  return { applied: formatMoney(due), change: formatMoney(received - due) };
}

export function CashChange({ value }: { value: ReturnType<typeof cashChange> }) {
  const { t } = useTranslation();
  if (!value) return null;
  return (
    <div className="cash-change" role="status">
      <span>
        {t('payments.applied')} <Ltr>{value.applied}</Ltr>
      </span>
      <strong>
        {t('payments.change')} <Ltr>{value.change}</Ltr>
      </strong>
    </div>
  );
}
