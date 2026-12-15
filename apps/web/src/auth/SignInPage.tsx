import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { SignInStep } from '@tailor/contract';
import { Alert, Button, Card, Checkbox, Ltr, TextField } from '@tailor/ui';
import { api, ApiError, errorText, unwrap } from '../api/client';
import { applyLanguage } from '../i18n';
import { startSignIn } from './session';

const SHOP_CODE_KEY = 'tailor.shopCode';

/**
 * Sign-in page (S1): shop code, username and password, then a new password
 * or an authenticator code when needed (ACC-1 to ACC-4).
 */
export function SignInPage() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const uid = params.get('interaction');

  const [step, setStep] = useState<SignInStep['next']>('done');
  const [setup, setSetup] = useState<SignInStep['twoStepSetup']>();
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [platform, setPlatform] = useState(false);

  // Without an interaction, start a new sign-in. The server sends the browser back here.
  useEffect(() => {
    if (!uid) void startSignIn('/');
  }, [uid]);

  if (!uid) return null;

  /** Runs one step and moves on to whatever the server asks for next. */
  async function run(action: () => Promise<SignInStep>) {
    setBusy(true);
    setError(undefined);
    setFieldErrors({});
    try {
      const next = await action();
      if (next.next === 'done' && next.redirectTo) {
        // Only the path is used, so the browser stays on this site.
        const target = new URL(next.redirectTo, window.location.origin);
        window.location.assign(target.pathname + target.search);
        return;
      }
      setSetup(next.twoStepSetup);
      setStep(next.next);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SIGN_IN_EXPIRED') {
        await startSignIn('/');
        return;
      }
      setError(errorText(e));
      if (e instanceof ApiError) setFieldErrors(e.fieldErrors());
    } finally {
      setBusy(false);
    }
  }

  function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const shopCode = String(form.get('shopCode') ?? '').trim();
    if (shopCode) localStorage.setItem(SHOP_CODE_KEY, shopCode);
    void run(async () =>
      unwrap(
        await api.POST('/auth/interactions/{uid}/sign-in', {
          params: { path: { uid: uid! } },
          body: {
            ...(platform ? {} : { shopCode }),
            username: String(form.get('username')).trim(),
            password: String(form.get('password')),
          },
        }),
      ),
    );
  }

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get('newPassword') !== form.get('confirmPassword')) {
      setFieldErrors({ confirmPassword: 'MISMATCH' });
      return;
    }
    void run(async () =>
      unwrap(
        await api.POST('/auth/interactions/{uid}/password', {
          params: { path: { uid: uid! } },
          body: { newPassword: String(form.get('newPassword')) },
        }),
      ),
    );
  }

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () =>
      unwrap(
        await api.POST('/auth/interactions/{uid}/two-step', {
          params: { path: { uid: uid! } },
          body: { code: String(form.get('code')).trim() },
        }),
      ),
    );
  }

  const otherLanguage = i18n.language === 'ur' ? 'en' : 'ur';
  const fieldError = (name: string) =>
    fieldErrors[name]
      ? t(`signIn.problems.${fieldErrors[name]}`, { defaultValue: fieldErrors[name] })
      : undefined;

  return (
    <div className="signin">
      <div className="signin__box">
        <div className="signin__brand">
          <h1 style={{ margin: 0 }}>{t('app.name')}</h1>
          <span className="tl-muted">{t('app.by')}</span>
        </div>
        <Card>
          {error && <Alert kind="error">{error}</Alert>}

          {step === 'done' && (
            <form onSubmit={submitCredentials}>
              <h2 className="tl-card__title">{t('signIn.title')}</h2>
              {!platform && (
                <TextField
                  name="shopCode"
                  label={t('signIn.shopCode')}
                  defaultValue={localStorage.getItem(SHOP_CODE_KEY) ?? ''}
                  autoComplete="organization"
                  required
                  dir="ltr"
                />
              )}
              <TextField
                name="username"
                label={t('signIn.username')}
                autoComplete="username"
                required
                dir="ltr"
              />
              <TextField
                name="password"
                type="password"
                label={t('signIn.password')}
                autoComplete="current-password"
                required
                dir="ltr"
              />
              <Checkbox
                label={t('signIn.platformAdmin')}
                checked={platform}
                onChange={(e) => setPlatform(e.target.checked)}
              />
              <div className="tl-row" style={{ marginBlockStart: '1rem' }}>
                <Button type="submit" disabled={busy}>
                  {t('signIn.submit')}
                </Button>
              </div>
            </form>
          )}

          {step === 'change_password' && (
            <form onSubmit={submitPassword}>
              <h2 className="tl-card__title">{t('signIn.changeTitle')}</h2>
              <p className="tl-muted">{t('signIn.changeHelp')}</p>
              <TextField
                name="newPassword"
                type="password"
                label={t('signIn.newPassword')}
                autoComplete="new-password"
                required
                dir="ltr"
                error={fieldError('newPassword')}
                hint={t('signIn.passwordRule')}
              />
              <TextField
                name="confirmPassword"
                type="password"
                label={t('signIn.confirmPassword')}
                autoComplete="new-password"
                required
                dir="ltr"
                error={fieldError('confirmPassword')}
              />
              <Button type="submit" disabled={busy}>
                {t('signIn.savePassword')}
              </Button>
            </form>
          )}

          {(step === 'two_step' || step === 'two_step_setup') && (
            <form onSubmit={submitCode}>
              <h2 className="tl-card__title">{t('signIn.twoStepTitle')}</h2>
              {step === 'two_step_setup' && setup && (
                <>
                  <p>{t('signIn.twoStepSetupHelp')}</p>
                  <p>
                    <span className="tl-secret">{setup.secret}</span>
                  </p>
                  <p className="tl-muted">
                    <a href={setup.otpauthUrl}>{t('signIn.openAuthenticator')}</a>
                  </p>
                </>
              )}
              <TextField
                name="code"
                label={t('signIn.code')}
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                autoComplete="one-time-code"
                required
                dir="ltr"
              />
              <Button type="submit" disabled={busy}>
                {t('signIn.verify')}
              </Button>
            </form>
          )}
        </Card>
        <div style={{ textAlign: 'center' }}>
          <Button variant="ghost" onClick={() => applyLanguage(otherLanguage)} lang={otherLanguage}>
            {otherLanguage === 'ur' ? 'اردو' : 'English'}
          </Button>
          <p className="tl-muted">
            <Ltr>Fintizan</Ltr>
          </p>
        </div>
      </div>
    </div>
  );
}
