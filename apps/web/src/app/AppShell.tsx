import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import type { Language } from '@tailor/rules';
import { Button } from '@tailor/ui';
import { api, unwrap } from '../api/client';
import { signOut, startSignIn } from '../auth/session';
import { applyLanguage } from '../i18n';
import { currentBranchId, setCurrentBranchId, useMe } from './me';
import { menuFor } from './menu';

/** Page frame after sign-in: top bar, menu and the current page. */
export function AppShell() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const [menuOpen, setMenuOpen] = useState(false);
  const [branchId, setBranchId] = useState<string | null>(null);
  const { pathname } = useLocation();

  const notices = useQuery({
    queryKey: ['notifications'],
    queryFn: async () =>
      unwrap(await api.GET('/me/notifications', { params: { query: { limit: 1 } } })),
    enabled: me?.kind === 'shop',
    refetchInterval: 60_000,
  });

  // Show the screens in the user's own language once it is known (SHP-5).
  useEffect(() => {
    if (me) applyLanguage(me.language);
  }, [me?.language]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) return null;
  const selectedBranch = me.branches.some((b) => b.id === branchId)
    ? branchId
    : currentBranchId(me);
  const menu = menuFor(me);
  // Only the closest item is marked, so New order and Orders are never both lit.
  const activePath = menu
    .map((item) => item.path)
    .filter((path) => pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)))
    .sort((a, b) => b.length - a.length)[0];

  /** SHP-5: the user's own choice, saved to their account only. */
  async function switchLanguage(language: Language) {
    applyLanguage(language);
    unwrap(await api.PATCH('/me', { body: { language } }));
    await queryClient.invalidateQueries({ queryKey: ['me'] });
  }

  async function handleSignOut() {
    await signOut();
    queryClient.clear();
    await startSignIn('/');
  }

  const other: Language = i18n.language === 'ur' ? 'en' : 'ur';

  return (
    <div className="shell">
      <header className="shell__top">
        <button
          className="shell__menu-button tl-button tl-button--ghost"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-expanded={menuOpen}
        >
          {t('shell.menu')}
        </button>
        <div className="shell__brand">
          <strong>{me.shop?.name ?? t('shell.platform')}</strong>
          {me.shop && <span className="tl-muted tl-ltr">{me.shop.code}</span>}
        </div>

        {me.kind === 'shop' && me.branches.length > 0 && (
          <label className="shell__branch">
            <span className="tl-muted">{t('shell.branch')}</span>
            <select
              className="tl-select"
              value={selectedBranch ?? ''}
              onChange={(e) => {
                setCurrentBranchId(e.target.value);
                setBranchId(e.target.value);
              }}
            >
              {me.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="shell__actions">
          {me.kind === 'shop' && (
            <NavLink
              to="/account"
              className="tl-button tl-button--ghost"
              aria-label={t('shell.notifications')}
            >
              {t('shell.notifications')}
              {(notices.data?.unread ?? 0) > 0 && (
                <span className="tl-badge tl-badge--gold tl-ltr">{notices.data?.unread}</span>
              )}
            </NavLink>
          )}
          <Button variant="ghost" onClick={() => void switchLanguage(other)} lang={other}>
            {other === 'ur' ? 'اردو' : 'English'}
          </Button>
          <span className="tl-muted">{me.user.displayName}</span>
          <Button variant="secondary" onClick={() => void handleSignOut()}>
            {t('shell.signOut')}
          </Button>
        </div>
      </header>

      <nav
        className={`shell__nav ${menuOpen ? 'shell__nav--open' : ''}`}
        aria-label={t('shell.menu')}
      >
        {menu.map((item) => (
          <Link
            key={item.path}
            to={item.path}
            className={`shell__link ${item.path === activePath ? 'active' : ''}`}
            aria-current={item.path === activePath ? 'page' : undefined}
            onClick={() => setMenuOpen(false)}
          >
            {t(`menu.${item.label}`)}
          </Link>
        ))}
      </nav>

      <main className="shell__main">
        <Outlet context={selectedBranch} />
      </main>
    </div>
  );
}
