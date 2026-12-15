import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  ApiClient,
  ApiClientSecret,
  ApiScope,
  WebhookEvent,
  WebhookSubscription,
} from '@tailor/contract';
import { API_SCOPES, WEBHOOK_EVENTS } from '@tailor/rules';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  Ltr,
  SelectField,
  TextField,
} from '@tailor/ui';
import { api, errorText, unwrap } from '../api/client';

/**
 * Outside systems (API-1 to API-6): API clients and keys, webhook
 * subscriptions and their deliveries. Secrets are shown once, right after
 * they are made, and never again.
 */
export function IntegrationsPage() {
  const { t } = useTranslation();
  // A secret just made, shown in a dialog until the user closes it.
  const [secret, setSecret] = useState<{ title: string; rows: [string, string][] } | null>(null);

  return (
    <>
      <h1 className="page-title">{t('menu.integrations')}</h1>
      <Alert kind="info">{t('integrations.intro')}</Alert>
      <ApiClients onSecret={setSecret} />
      <Webhooks onSecret={setSecret} />
      <Deliveries />
      <Dialog open={secret !== null} onClose={() => setSecret(null)} title={secret?.title ?? ''}>
        <Alert kind="error">{t('integrations.shownOnce')}</Alert>
        {secret?.rows.map(([label, value]) => (
          <p key={label}>
            <strong>{label}</strong>
            <br />
            <Ltr>
              <code className="secret-value" data-testid={`secret-${label}`}>
                {value}
              </code>
            </Ltr>
          </p>
        ))}
        <Button onClick={() => setSecret(null)}>{t('integrations.stored')}</Button>
      </Dialog>
    </>
  );
}

type ShowSecret = (secret: { title: string; rows: [string, string][] }) => void;

/** The rows of the "shown once" dialog for a new or rotated client. */
function secretRows(t: (key: string) => string, made: ApiClientSecret): [string, string][] {
  if (made.apiKey) return [[t('integrations.apiKey'), made.apiKey]];
  return [
    [t('integrations.clientId'), made.clientId ?? ''],
    [t('integrations.clientSecret'), made.clientSecret ?? ''],
  ];
}

function clientState(client: ApiClient): 'revoked' | 'expired' | 'active' {
  if (client.revokedAt) return 'revoked';
  if (client.expiresAt && new Date(client.expiresAt) <= new Date()) return 'expired';
  return 'active';
}

function ApiClients({ onSecret }: { onSecret: ShowSecret }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [revoking, setRevoking] = useState<ApiClient | null>(null);
  const clients = useQuery({
    queryKey: ['api-clients'],
    queryFn: async () =>
      unwrap(await api.GET('/api-clients', { params: { query: { limit: 200 } } })),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['api-clients'] });

  const rotate = useMutation({
    mutationFn: async (client: ApiClient) =>
      unwrap(await api.POST('/api-clients/{id}/rotate', { params: { path: { id: client.id } } })),
    onSuccess: async (made) => {
      onSecret({ title: made.client.name, rows: secretRows(t, made) });
      await refresh();
    },
  });

  return (
    <Card
      title={t('integrations.clients')}
      actions={
        !adding && <Button onClick={() => setAdding(true)}>{t('integrations.newClient')}</Button>
      }
    >
      {rotate.error && <Alert kind="error">{errorText(rotate.error)}</Alert>}
      {adding && (
        <NewClient
          onCancel={() => setAdding(false)}
          onMade={async (made) => {
            setAdding(false);
            onSecret({ title: made.client.name, rows: secretRows(t, made) });
            await refresh();
          }}
        />
      )}
      <table className="tl-table">
        <thead>
          <tr>
            <th>{t('integrations.name')}</th>
            <th>{t('integrations.id')}</th>
            <th>{t('integrations.scopes')}</th>
            <th>{t('integrations.lastUsed')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {clients.data?.items.map((client) => {
            const state = clientState(client);
            return (
              <tr key={client.id}>
                <td>
                  <strong>{client.name}</strong>
                  <div>
                    <Badge tone={state === 'active' ? 'gold' : 'beige'}>
                      {t(`integrations.states.${state}`)}
                    </Badge>{' '}
                    {t(`integrations.kinds.${client.kind}`)}
                  </div>
                </td>
                <td>
                  <Ltr>
                    <code>{client.publicId}</code>
                  </Ltr>
                </td>
                <td>
                  <Ltr>{client.scopes.join(', ')}</Ltr>
                </td>
                <td>
                  {client.lastUsedAt ? (
                    <Ltr>{new Date(client.lastUsedAt).toLocaleString()}</Ltr>
                  ) : (
                    '-'
                  )}
                </td>
                <td>
                  {state === 'active' && (
                    <>
                      <Button variant="ghost" onClick={() => rotate.mutate(client)}>
                        {t('integrations.rotate')}
                      </Button>
                      <Button variant="ghost" onClick={() => setRevoking(client)}>
                        {t('integrations.revoke')}
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {clients.data?.items.length === 0 && <p>{t('integrations.noClients')}</p>}
      {revoking && (
        <Revoke
          client={revoking}
          onDone={async () => {
            setRevoking(null);
            await refresh();
          }}
        />
      )}
    </Card>
  );
}

/** Scope or event checkboxes, shown by their technical names as in the API guide. */
function NameChecks<T extends string>({
  label,
  names,
  picked,
  onChange,
}: {
  label: string;
  names: readonly T[];
  picked: T[];
  onChange: (next: T[]) => void;
}) {
  return (
    <fieldset className="name-checks">
      <legend>{label}</legend>
      {names.map((name) => (
        <Checkbox
          key={name}
          label={<Ltr>{name}</Ltr>}
          checked={picked.includes(name)}
          onChange={(e) =>
            onChange(e.target.checked ? [...picked, name] : picked.filter((n) => n !== name))
          }
        />
      ))}
    </fieldset>
  );
}

function NewClient({
  onCancel,
  onMade,
}: {
  onCancel: () => void;
  onMade: (made: ApiClientSecret) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'api_key' | 'oauth'>('api_key');
  const [scopes, setScopes] = useState<ApiScope[]>([]);
  const [ips, setIps] = useState('');
  const [expires, setExpires] = useState('');

  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/api-clients', {
          body: {
            name,
            kind,
            scopes,
            allowedIps: ips
              .split(',')
              .map((ip) => ip.trim())
              .filter(Boolean),
            // The key stops working at the end of the chosen day.
            expiresAt: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
          },
        }),
      ),
    onSuccess: onMade,
  });

  return (
    <Section>
      {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
      <div className="tl-grid">
        <TextField
          label={t('integrations.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <SelectField
          label={t('integrations.kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'api_key' | 'oauth')}
          options={(['api_key', 'oauth'] as const).map((k) => ({
            value: k,
            label: t(`integrations.kinds.${k}`),
          }))}
        />
        <TextField
          label={t('integrations.allowedIps')}
          hint={t('integrations.allowedIpsHint')}
          value={ips}
          onChange={(e) => setIps(e.target.value)}
          dir="ltr"
        />
        <TextField
          label={t('integrations.expires')}
          type="date"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
        />
      </div>
      <NameChecks
        label={t('integrations.scopes')}
        names={API_SCOPES}
        picked={scopes}
        onChange={setScopes}
      />
      <p className="tl-muted">{t('integrations.scopesHint')}</p>
      <div className="tl-row">
        <Button onClick={() => save.mutate()} disabled={save.isPending || scopes.length === 0}>
          {t('integrations.create')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </Section>
  );
}

function Revoke({ client, onDone }: { client: ApiClient; onDone: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const revoke = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/api-clients/{id}/revoke', {
          params: { path: { id: client.id } },
          body: { reason },
        }),
      ),
    onSuccess: onDone,
  });
  return (
    <Dialog open onClose={onDone} title={`${t('integrations.revoke')}: ${client.name}`}>
      {revoke.error && <Alert kind="error">{errorText(revoke.error)}</Alert>}
      <p>{t('integrations.revokeNote')}</p>
      <TextField
        label={t('integrations.reason')}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        required
      />
      <div className="tl-row">
        <Button onClick={() => revoke.mutate()} disabled={revoke.isPending}>
          {t('integrations.revoke')}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}

function Webhooks({ onSecret }: { onSecret: ShowSecret }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const subscriptions = useQuery({
    queryKey: ['webhook-subscriptions'],
    queryFn: async () =>
      unwrap(await api.GET('/webhook-subscriptions', { params: { query: { limit: 200 } } })),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['webhook-subscriptions'] });

  const create = useMutation({
    mutationFn: async () =>
      unwrap(await api.POST('/webhook-subscriptions', { body: { url: url.trim(), events } })),
    onSuccess: async (made) => {
      setAdding(false);
      setUrl('');
      setEvents([]);
      onSecret({
        title: made.subscription.url,
        rows: [[t('integrations.signingSecret'), made.secret]],
      });
      await refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: async (s: WebhookSubscription) =>
      unwrap(
        await api.PATCH('/webhook-subscriptions/{id}', {
          params: { path: { id: s.id } },
          body: { version: s.version, enabled: !s.enabled },
        }),
      ),
    onSuccess: refresh,
  });

  return (
    <Card
      title={t('integrations.webhooks')}
      actions={
        !adding && <Button onClick={() => setAdding(true)}>{t('integrations.newWebhook')}</Button>
      }
    >
      {(create.error || toggle.error) && (
        <Alert kind="error">{errorText(create.error ?? toggle.error)}</Alert>
      )}
      {adding && (
        <Section>
          <TextField
            label={t('integrations.url')}
            hint={t('integrations.urlHint')}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            dir="ltr"
            required
          />
          <NameChecks
            label={t('integrations.events')}
            names={WEBHOOK_EVENTS}
            picked={events}
            onChange={setEvents}
          />
          <div className="tl-row">
            <Button
              onClick={() => create.mutate()}
              disabled={create.isPending || events.length === 0}
            >
              {t('integrations.create')}
            </Button>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Section>
      )}
      <table className="tl-table">
        <thead>
          <tr>
            <th>{t('integrations.url')}</th>
            <th>{t('integrations.events')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {subscriptions.data?.items.map((s) => (
            <tr key={s.id}>
              <td>
                <Ltr>{s.url}</Ltr>
                <div>
                  <Badge tone={s.enabled ? 'gold' : 'beige'}>
                    {t(s.enabled ? 'integrations.on' : 'integrations.off')}
                  </Badge>
                </div>
              </td>
              <td>
                <Ltr>{s.events.join(', ')}</Ltr>
              </td>
              <td>
                <Button variant="ghost" onClick={() => toggle.mutate(s)}>
                  {t(s.enabled ? 'integrations.turnOff' : 'integrations.turnOn')}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {subscriptions.data?.items.length === 0 && <p>{t('integrations.noWebhooks')}</p>}
    </Card>
  );
}

function Deliveries() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const deliveries = useQuery({
    queryKey: ['webhook-deliveries'],
    queryFn: async () =>
      unwrap(await api.GET('/webhook-deliveries', { params: { query: { limit: 50 } } })),
    // Deliveries change in the background, so the list refreshes itself.
    refetchInterval: 5_000,
  });
  const replay = useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.POST('/webhook-deliveries/{id}/replay', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['webhook-deliveries'] }),
  });

  return (
    <Card title={t('integrations.deliveries')}>
      {replay.error && <Alert kind="error">{errorText(replay.error)}</Alert>}
      <table className="tl-table">
        <thead>
          <tr>
            <th>{t('integrations.when')}</th>
            <th>{t('integrations.event')}</th>
            <th>{t('integrations.status')}</th>
            <th>{t('integrations.attempts')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {deliveries.data?.items.map((d) => (
            <tr key={d.id}>
              <td>
                <Ltr>{new Date(d.createdAt).toLocaleString()}</Ltr>
              </td>
              <td>
                <Ltr>{d.event}</Ltr>
              </td>
              <td>
                <Badge
                  tone={d.status === 'failed' ? 'red' : d.status === 'succeeded' ? 'gold' : 'beige'}
                >
                  {t(`integrations.statuses.${d.status}`)}
                </Badge>
                {d.lastError && (
                  <div className="tl-hint">
                    <Ltr>{d.lastError}</Ltr>
                  </div>
                )}
              </td>
              <td>{d.attempts}</td>
              <td>
                {d.status !== 'pending' && (
                  <Button variant="ghost" onClick={() => replay.mutate(d.id)}>
                    {t('integrations.replay')}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {deliveries.data?.items.length === 0 && <p>{t('integrations.noDeliveries')}</p>}
    </Card>
  );
}

function Section({ children }: { children: ReactNode }) {
  return <div className="integration-form">{children}</div>;
}
