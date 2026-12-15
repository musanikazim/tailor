import { useTranslation } from 'react-i18next';
import { Alert } from '@tailor/ui';

export function NotAllowedPage() {
  const { t } = useTranslation();
  return <Alert kind="error">{t('errors.PERMISSION_DENIED')}</Alert>;
}
