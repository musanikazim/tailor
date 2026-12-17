import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@tailor/ui';

export function CopyPassword({ password }: { password: string }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'copied' | 'manual'>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }
  return (
    <div>
      <Button type="button" variant="secondary" onClick={copy}>
        {t('platform.copyPassword')}
      </Button>
      <p role="status">{status && t(`platform.${status}`)}</p>
    </div>
  );
}
