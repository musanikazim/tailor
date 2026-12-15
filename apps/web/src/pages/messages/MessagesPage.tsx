import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageStatus } from '@tailor/contract';
import { Card, SelectField } from '@tailor/ui';
import { MessageList } from './MessageList';

/** Every message the shop sent, with its status (MSG-5). */
export function MessagesPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<MessageStatus | ''>('');
  return (
    <>
      <h1 className="page-title">{t('messages.title')}</h1>
      <Card>
        <SelectField
          label={t('reports.columns.status')}
          value={status}
          onChange={(e) => setStatus(e.target.value as MessageStatus | '')}
          options={[
            { value: '', label: t('messages.allStatuses') },
            ...(['queued', 'sent', 'delivered', 'failed'] as const).map((s) => ({
              value: s,
              label: t(`messages.statuses.${s}`),
            })),
          ]}
        />
        <MessageList status={status || undefined} />
      </Card>
    </>
  );
}
