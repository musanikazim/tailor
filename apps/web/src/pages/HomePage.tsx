import { TailorDashboard } from './work/TailorDashboard';
import { ReportAccess } from './reports/ReportAccess';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../api/client';
import { Link } from 'react-router';
import { Card } from '@tailor/ui';
import { currentBranchId, useMe } from '../app/me';
import { menuFor } from '../app/menu';

/** Start page: who you are, where you work and what you may do. */
export function HomePage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  if (!me) return null;
  if (me.tailorDashboard) return <TailorDashboard />;

  const branchId = currentBranchId(me);
  const branch = me.branches.find((b) => b.id === branchId);
  const actions = menuFor(me).filter((item) => item.path !== '/dashboard');

  return (
    <>
      <h1 className="page-title">
        {me.kind === 'shop'
          ? t('dashboard.title')
          : t('home.welcome', { name: me.user.displayName })}
      </h1>
      <ReportAccess />
      {me.kind === 'shop' && (
        <Card title={t('home.workingIn')}>
          <p>{branch ? branch.name : t('home.noBranch')}</p>
          {me.branches.length > 1 && (
            <p className="tl-muted">{t('home.branchCount', { count: me.branches.length })}</p>
          )}
        </Card>
      )}
      <h2 className="tl-card__title">{t('home.youCan')}</h2>
      <div className="figure-grid">
        {actions.map((item) => (
          <Link key={item.path} className="figure" to={item.path}>
            <strong>{t(`menu.${item.label}`)}</strong>
            {item.path === '/users' && <ListCount path="/users" />}
            {item.path === '/roles' && <ListCount path="/roles" />}
            {item.path === '/settings/branches' && (
              <span className="figure-value">{me.branches.length}</span>
            )}
          </Link>
        ))}
      </div>
    </>
  );
}

// Only mounted for administrators who can already open the corresponding list.
function ListCount({ path }: { path: '/users' | '/roles' }) {
  const { data } = useQuery({
    queryKey: [path.slice(1)],
    queryFn: async () => unwrap(await api.GET(path, { params: { query: { limit: 200 } } })),
  });
  if (!data) return null;
  return (
    <span className="figure-value" dir="ltr">
      {data.items.length}
      {data.nextCursor ? '+' : ''}
    </span>
  );
}
