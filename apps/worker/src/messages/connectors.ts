import { Injectable } from '@nestjs/common';

/** What a connector needs to send one message. */
export interface OutgoingMessage {
  id: string;
  channel: 'sms' | 'whatsapp' | 'email';
  recipient: string;
  body: string;
  /** Decrypted provider credentials of the shop, if the connector needs any. */
  credentials: Record<string, string> | null;
}

export interface SendResult {
  providerId: string;
  /** True when the provider confirms delivery straight away. */
  delivered: boolean;
}

export interface StatusUpdate {
  providerId: string;
  status: 'delivered' | 'failed';
  error?: string;
}

/**
 * One interface for every SMS, WhatsApp or email company (TSD "Messages").
 * A new company means one new class here, registered in ConnectorRegistry.
 */
export interface MessageConnector {
  readonly name: string;
  send(message: OutgoingMessage): Promise<SendResult>;
  /** Reads a delivery report posted by the provider. Null if it is not one of ours. */
  readStatus(update: unknown): StatusUpdate | null;
}

/**
 * Sends nothing outside the system: the message is recorded as delivered.
 * Used in development, staging and the sandbox, and by shops until a real
 * provider is chosen. A recipient ending in "0000" fails, so failure handling
 * can be tried on screen.
 */
export class TestConnector implements MessageConnector {
  readonly name = 'test';

  async send(message: OutgoingMessage): Promise<SendResult> {
    if (message.recipient.endsWith('0000')) throw new Error('Test number refused');
    return { providerId: `test-${message.id}`, delivered: true };
  }

  readStatus(update: unknown): StatusUpdate | null {
    const u = update as Partial<StatusUpdate> | null;
    return u?.providerId?.startsWith('test-') && (u.status === 'delivered' || u.status === 'failed')
      ? { providerId: u.providerId, status: u.status, error: u.error }
      : null;
  }
}

@Injectable()
export class ConnectorRegistry {
  private readonly connectors = new Map<string, MessageConnector>(
    [new TestConnector()].map((c) => [c.name, c]),
  );

  get(name: string): MessageConnector | undefined {
    return this.connectors.get(name);
  }
}
