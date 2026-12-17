import { useTranslation } from 'react-i18next';
import { Alert, Button } from '@tailor/ui';
import { useMe } from '../app/me';
import { errorText } from '../api/client';

export function BranchRequired() {
  const { t } = useTranslation();
  const me = useMe();
  return (
    <Alert kind="error">
      <p>{t('orders.branchRequired')}</p>
      {me.error && <p>{errorText(me.error)}</p>}
      <Button
        type="button"
        variant="secondary"
        disabled={me.isFetching}
        onClick={() => void me.refetch()}
      >
        {t('orders.refreshBranches')}
      </Button>
    </Alert>
  );
}
