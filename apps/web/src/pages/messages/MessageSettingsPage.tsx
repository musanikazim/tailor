import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { MessageChannel, MessageSettings, MessageSettingsSave } from '@tailor/contract';
import type { Language } from '@tailor/rules';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  SelectField,
  TextAreaField,
  TextField,
} from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';

type Template = MessageSettings['templates'][number];
const keyOf = (t: Pick<Template, 'event' | 'channel' | 'language'>) =>
  `${t.event}:${t.channel}:${t.language}`;

/**
 * Message settings (MSG-1 to MSG-3): switch each channel on or off, choose
 * its provider, set the trial reminder hour and change the wording of each
 * event per channel and language. A test can be sent before saving.
 */
export function MessageSettingsPage() {
  const { t } = useTranslation();
  const settings = useQuery({
    queryKey: ['message-settings'],
    queryFn: async () => unwrap(await api.GET('/settings/messages')),
  });
  if (settings.error) return <Alert kind="error">{errorText(settings.error)}</Alert>;
  if (!settings.data) return null;
  return (
    <>
      <h1 className="page-title">{t('messages.settingsTitle')}</h1>
      {/* The form keeps its own copy; after a save the list is read again for the "Changed" marks. */}
      <SettingsForm saved={settings.data} />
    </>
  );
}

function SettingsForm({ saved }: { saved: MessageSettings }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [channels, setChannels] = useState(saved.channels);
  const [hour, setHour] = useState(saved.trialReminderHour);
  const [bodies, setBodies] = useState<Record<string, string>>(
    Object.fromEntries(saved.templates.map((x) => [keyOf(x), x.body])),
  );
  const [channel, setChannel] = useState<MessageChannel>('sms');
  const [language, setLanguage] = useState<Language>(i18n.language === 'ur' ? 'ur' : 'en');
  const [testTo, setTestTo] = useState('');
  const [testEvent, setTestEvent] = useState(saved.templates[0]!.event);

  const save = useMutation({
    mutationFn: async () => {
      const templates: MessageSettingsSave['templates'] = saved.templates
        .filter((x) => bodies[keyOf(x)] !== x.body)
        .map((x) => ({
          event: x.event,
          channel: x.channel,
          language: x.language,
          body: bodies[keyOf(x)] ?? null,
        }));
      return unwrap(
        await api.PUT('/settings/messages', {
          body: { channels, trialReminderHour: hour, templates },
        }),
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['message-settings'] }),
  });
  const test = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/messages/test', {
          body: {
            channel,
            language,
            recipient: testTo,
            body: bodies[keyOf({ event: testEvent, channel, language })] ?? '',
          },
        }),
      ),
  });

  const allOff = channels.every((c) => !c.enabled);
  const events = [...new Set(saved.templates.map((x) => x.event))];
  const setChannel_ = (c: MessageChannel, patch: Partial<(typeof channels)[number]>) =>
    setChannels(channels.map((x) => (x.channel === c ? { ...x, ...patch } : x)));

  return (
    <>
      <Card title={t('messages.title')}>
        {allOff && <Alert kind="info">{t('messages.allOff')}</Alert>}
        <p className="tl-hint">{t('messages.consentNote')}</p>
        {channels.map((c) => (
          <div className="tl-row" key={c.channel}>
            <Checkbox
              label={t(`messages.channels.${c.channel}`)}
              checked={c.enabled}
              onChange={(e) => setChannel_(c.channel, { enabled: e.target.checked })}
            />
            <SelectField
              label={t('messages.provider')}
              value={c.provider}
              onChange={(e) => setChannel_(c.channel, { provider: e.target.value })}
              options={saved.providers[c.channel].map((p) => ({
                value: p,
                label: t(`messages.providers.${p}`, { defaultValue: p }),
              }))}
            />
          </div>
        ))}
        <SelectField
          label={t('messages.reminderHour')}
          value={String(hour)}
          onChange={(e) => setHour(Number(e.target.value))}
          options={Array.from({ length: 24 }, (_, h) => ({
            value: String(h),
            label: `${String(h).padStart(2, '0')}:00`,
          }))}
        />
      </Card>

      <Card title={t('messages.wording')}>
        <p className="tl-hint">{t('messages.placeholders')}</p>
        <div className="tl-row">
          <SelectField
            label={t('messages.channel')}
            value={channel}
            onChange={(e) => setChannel(e.target.value as MessageChannel)}
            options={channels.map((c) => ({
              value: c.channel,
              label: t(`messages.channels.${c.channel}`),
            }))}
          />
          <SelectField
            label={t('messages.language')}
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
            options={[
              { value: 'en', label: 'English' },
              { value: 'ur', label: 'اردو' },
            ]}
          />
        </div>
        {events.map((event) => {
          const key = keyOf({ event, channel, language });
          const template = saved.templates.find((x) => keyOf(x) === key)!;
          return (
            <div key={key} className="message-template">
              <TextAreaField
                label={t(`messages.events.${event}`)}
                dir={language === 'ur' ? 'rtl' : 'ltr'}
                value={bodies[key] ?? ''}
                onChange={(e) => setBodies({ ...bodies, [key]: e.target.value })}
              />
              {template.custom && <Badge tone="gold">{t('messages.custom')}</Badge>}
            </div>
          );
        })}
        {save.error ? <Alert kind="error">{errorText(save.error)}</Alert> : null}
        {save.isSuccess ? <Alert kind="success">{t('common.saved')}</Alert> : null}
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          {t('common.save')}
        </Button>
      </Card>

      <Card title={t('messages.sendTest')}>
        <div className="tl-row">
          <SelectField
            label={t('messages.wording')}
            value={testEvent}
            onChange={(e) => setTestEvent(e.target.value as typeof testEvent)}
            options={events.map((e) => ({ value: e, label: t(`messages.events.${e}`) }))}
          />
          <TextField
            label={t('messages.testTo')}
            value={testTo}
            dir="ltr"
            onChange={(e) => setTestTo(e.target.value)}
          />
        </div>
        {test.error ? <Alert kind="error">{errorText(test.error)}</Alert> : null}
        {test.isSuccess ? <Alert kind="success">{t('messages.testQueued')}</Alert> : null}
        <Button variant="secondary" onClick={() => test.mutate()} disabled={!testTo.trim()}>
          {t('messages.sendTest')}
        </Button>
      </Card>
    </>
  );
}
