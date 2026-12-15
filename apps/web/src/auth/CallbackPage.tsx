import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { Alert, Button } from '@tailor/ui';
import { completeSignIn, startSignIn } from './session';

/** The browser returns here from sign-in with a code to exchange for tokens. */
export function CallbackPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // The code works once, so never exchange it twice.
    if (started.current) return;
    started.current = true;
    completeSignIn(params)
      .then((returnTo) => navigate(returnTo, { replace: true }))
      .catch(() => setFailed(true));
  }, [params, navigate]);

  if (!failed) return <p style={{ padding: '2rem' }}>{t('signIn.finishing')}</p>;
  return (
    <div style={{ padding: '2rem' }}>
      <Alert kind="error">{t('signIn.failed')}</Alert>
      <Button onClick={() => void startSignIn('/')}>{t('signIn.again')}</Button>
    </div>
  );
}
