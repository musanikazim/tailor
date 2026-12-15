import { Injectable } from '@nestjs/common';
import type { Prisma } from '@tailor/database';
import {
  DEFAULT_TEMPLATES,
  MESSAGE_CHANNELS,
  MESSAGE_EVENTS,
  renderTemplate,
  templateProblems,
  type Language,
  type MessageChannel,
  type MessageEvent,
} from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { AppError, type FieldError } from '../common/errors.js';
import { pageArgs, toPage, type PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { JobsService } from '../jobs/jobs.service.js';

/** Connectors the worker has. Real SMS, WhatsApp and email companies are added here. */
export const PROVIDERS: Record<MessageChannel, string[]> = {
  sms: ['test'],
  whatsapp: ['test'],
  email: ['test'],
};
const LANGUAGES: Language[] = ['en', 'ur'];
const MAX_BODY = 1000;

interface Actor {
  principal: ShopPrincipal;
  requestId?: string;
}

export interface MessageSettingsSave {
  channels: { channel: MessageChannel; enabled: boolean; provider: string }[];
  trialReminderHour: number;
  /** A null body goes back to the built-in wording. */
  templates: {
    event: MessageEvent;
    channel: MessageChannel;
    language: Language;
    body: string | null;
  }[];
}

type MessageRow = Prisma.MessageGetPayload<object>;

/**
 * Message settings, test messages, the message list and resending
 * (MSG-1 to MSG-5). Sending itself happens in the worker.
 */
@Injectable()
export class MessagesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
  ) {}

  async settings() {
    const tx = this.db.tx;
    const shop = await tx.shop.findUniqueOrThrow({ where: { id: this.db.shopId } });
    const channels = await tx.messageChannelSetting.findMany();
    const custom = await tx.messageTemplate.findMany();
    return {
      channels: MESSAGE_CHANNELS.map((channel) => {
        const row = channels.find((c) => c.channel === channel);
        return { channel, enabled: row?.enabled ?? false, provider: row?.provider ?? 'test' };
      }),
      providers: PROVIDERS,
      trialReminderHour: shop.trialReminderHour,
      templates: MESSAGE_EVENTS.flatMap((event) =>
        MESSAGE_CHANNELS.flatMap((channel) =>
          LANGUAGES.map((language) => {
            const row = custom.find(
              (t) => t.event === event && t.channel === channel && t.language === language,
            );
            return {
              event,
              channel,
              language,
              body: row?.body ?? DEFAULT_TEMPLATES[event][language],
              custom: !!row,
            };
          }),
        ),
      ),
    };
  }

  async save(input: MessageSettingsSave, actor: Actor) {
    const errors: FieldError[] = [];
    for (const [i, c] of input.channels.entries()) {
      if (!PROVIDERS[c.channel].includes(c.provider))
        errors.push({ field: `channels/${i}/provider`, message: 'UNKNOWN_PROVIDER' });
    }
    for (const [i, t] of input.templates.entries()) {
      if (t.body === null) continue;
      if (!t.body.trim()) errors.push({ field: `templates/${i}/body`, message: 'REQUIRED' });
      if (t.body.length > MAX_BODY)
        errors.push({ field: `templates/${i}/body`, message: 'TOO_LONG' });
      for (const name of templateProblems(t.body))
        errors.push({ field: `templates/${i}/body`, message: `UNKNOWN_PLACEHOLDER:${name}` });
    }
    if (errors.length) throw AppError.validation(errors);

    const tx = this.db.tx;
    const shopId = this.db.shopId;
    const before = await this.settings();
    for (const c of input.channels) {
      await tx.messageChannelSetting.upsert({
        where: { shopId_channel: { shopId, channel: c.channel } },
        create: { shopId, channel: c.channel, enabled: c.enabled, provider: c.provider },
        update: { enabled: c.enabled, provider: c.provider, version: { increment: 1 } },
      });
    }
    await tx.shop.update({
      where: { id: shopId },
      data: { trialReminderHour: input.trialReminderHour },
    });
    for (const t of input.templates) {
      const key = { shopId, event: t.event, channel: t.channel, language: t.language };
      const isDefault = t.body === null || t.body === DEFAULT_TEMPLATES[t.event][t.language];
      if (isDefault) {
        await tx.messageTemplate.deleteMany({ where: key });
      } else {
        await tx.messageTemplate.upsert({
          where: { shopId_event_channel_language: key },
          create: { ...key, body: t.body! },
          update: { body: t.body! },
        });
      }
    }
    const after = await this.settings();
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'messages.settings_updated',
      record: 'shop',
      recordId: shopId,
      oldValue: { channels: before.channels, trialReminderHour: before.trialReminderHour },
      newValue: {
        channels: after.channels,
        trialReminderHour: after.trialReminderHour,
        templatesChanged: input.templates.length,
      },
      requestId: actor.requestId,
    });
    return after;
  }

  /** Sends wording to a number or address before it is saved (MSG-3). */
  async test(
    input: { channel: MessageChannel; language: Language; recipient: string; body: string },
    actor: Actor,
  ) {
    const problems = templateProblems(input.body);
    if (problems.length)
      throw AppError.validation(
        problems.map((n) => ({ field: 'body', message: `UNKNOWN_PLACEHOLDER:${n}` })),
      );
    const shop = await this.db.tx.shop.findUniqueOrThrow({ where: { id: this.db.shopId } });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: shop.timezone }).format(new Date());
    const row = await this.db.tx.message.create({
      data: {
        shopId: this.db.shopId,
        event: 'test',
        channel: input.channel,
        language: input.language,
        recipient: input.recipient.trim(),
        body: renderTemplate(input.body, {
          customer: 'Test',
          shop: shop.name,
          receipt: 'TEST/001',
          trialDate: today,
          deliveryDate: today,
          amount: `${shop.currency} 0.00`,
          balance: `${shop.currency} 0.00`,
        }),
        createdById: actor.principal.userId,
      },
    });
    await this.jobs.sendMessage(this.db.shopId, row.id);
    return view(row);
  }

  /**
   * Messages, newest first. Users who manage messages see all of them; order
   * users see the messages of one order they may open.
   */
  async list(
    principal: ShopPrincipal,
    query: PageQuery & { orderId?: string; status?: MessageRow['status'] },
  ) {
    if (!principal.permissions.has('messages.manage')) {
      if (!query.orderId) throw new AppError('PERMISSION_DENIED');
      await this.visibleOrder(principal, query.orderId);
    }
    const page = pageArgs(query, 'desc');
    const rows = await this.db.tx.message.findMany({
      ...page,
      where: {
        AND: [
          page.where,
          query.orderId ? { orderId: query.orderId } : {},
          query.status ? { status: query.status } : {},
        ],
      },
    });
    return toPage(rows, query, view);
  }

  /** Puts a message back in the queue (MSG-5). */
  async resend(principal: ShopPrincipal, id: string, actor: Actor) {
    const row = await this.db.tx.message.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND');
    if (!principal.permissions.has('messages.manage')) {
      if (!row.orderId) throw new AppError('NOT_FOUND');
      await this.visibleOrder(principal, row.orderId);
    }
    if (row.status === 'queued') throw new AppError('STATUS_NOT_ALLOWED');
    const updated = await this.db.tx.message.update({
      where: { id },
      data: { status: 'queued', attempts: 0, error: null },
    });
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'message.resent',
      record: 'message',
      recordId: id,
      oldValue: { status: row.status },
      requestId: actor.requestId,
    });
    await this.jobs.sendMessage(this.db.shopId, id);
    return view(updated);
  }

  private async visibleOrder(principal: ShopPrincipal, orderId: string): Promise<void> {
    const order = await this.db.tx.order.findUnique({ where: { id: orderId } });
    const allowed =
      order &&
      !order.deletedAt &&
      principal.permissions.has('orders.view') &&
      (principal.allBranches || principal.branchIds.includes(order.branchId));
    if (!allowed) throw new AppError('NOT_FOUND');
  }
}

function view(row: MessageRow) {
  return {
    id: row.id,
    orderId: row.orderId,
    event: row.event,
    channel: row.channel,
    language: row.language,
    recipient: row.recipient,
    body: row.body,
    status: row.status,
    attempts: row.attempts,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
  };
}
