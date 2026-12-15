import { useTranslation } from 'react-i18next';
import { Alert } from '@tailor/ui';

/** Placeholder for screens built in later steps. The menu entry already follows permissions. */
export function ComingLaterPage({ label }: { label: string }) {
  const { t } = useTranslation();
  return (
    <>
      <h1 className="page-title">{t(`menu.${label}`)}</h1>
      <Alert kind="info">{t('later.text')}</Alert>
    </>
  );
}
