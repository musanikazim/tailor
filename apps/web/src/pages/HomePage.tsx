import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card } from '@tailor/ui';
import { currentBranchId, useMe } from '../app/me';
import { menuFor } from '../app/menu';

/** Start page: who you are, where you work and what you may do. */
export function HomePage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  if (!me) return null;

  const branchId = currentBranchId(me);
  const branch = me.branches.find((b) => b.id === branchId);
  const actions = menuFor(me).filter((item) => item.path !== '/');

  return (
    <>
      <h1 className="page-title">{t('home.welcome', { name: me.user.displayName })}</h1>
      {me.kind === 'shop' && (
        <Card title={t('home.workingIn')}>
          <p>{branch ? branch.name : t('home.noBranch')}</p>
          {me.branches.length > 1 && (
            <p className="tl-muted">{t('home.branchCount', { count: me.branches.length })}</p>
          )}
        </Card>
      )}
      <Card title={t('home.youCan')}>
        <ul>
          {actions.map((item) => (
            <li key={item.path}>
              <Link to={item.path}>{t(`menu.${item.label}`)}</Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
