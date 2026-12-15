import { Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_TEMPLATES,
  MAX_MESSAGE_ATTEMPTS,
  formatDate,
  formatMoney,
  parseMoney,
  readShopSettings,
  renderTemplate,
  type MessageEvent,
  type TemplateValues,
} from '@tailor/rules';
import { WorkerDatabase, type Tx } from '../db.js';
import { ConnectorRegistry } from './connectors.js';

/**
 * Customer messages (MSG-1 to MSG-5).
 *
 * Messages are first written as "queued" rows inside the shop's transaction,
 * then sent one by one by "message.send" jobs. A provider problem therefore
 * never touches the order: at worst the message ends up "failed" and staff
 * resend it.
 */
@Injectable()
export class MessagesService {
  private readonly logger = new Logger('Messages');

  constructor(
    private readonly db: WorkerDatabase,
    private readonly connectors: ConnectorRegistry,
  ) {}

  /**
   * Writes one queued message per switched-on channel for an order event.
   * Nothing is written for customers who did not agree to messages (MSG-4).
   * `sourceKey` makes the same event send only once per channel.
   */
  async create(
    tx: Tx,
    shopId: string,
    event: MessageEvent,
    orderId: string,
    sourceKey: string,
    extra: TemplateValues = {},
  ): Promise<string[]> {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { customer: true },
    });
    if (!order || order.deletedAt || !order.customer.messageConsent) return [];

    const channels = await tx.messageChannelSetting.findMany({ where: { enabled: true } });
    if (channels.length === 0) return [];

    const shop = await tx.shop.findUniqueOrThrow({ where: { id: shopId } });
    const { dateFormat } = readShopSettings(shop.settings);
    const date = (d: Date | null) => (d ? formatDate(d.toISOString(), dateFormat) : '');
    const amount = (text: string) => `${shop.currency} ${text}`;
    const balance = parseMoney(order.total.toFixed(2))! - parseMoney(order.paid.toFixed(2))!;
    const values: TemplateValues = {
      customer: order.customer.name,
      shop: shop.name,
      receipt: order.receiptNo ?? '',
      trialDate: date(order.trialDate),
      deliveryDate: date(order.deliveryDate),
      balance: amount(formatMoney(balance > 0n ? balance : 0n)),
      ...extra,
    };
    if (extra.amount) values.amount = amount(extra.amount);
    // A date passed as YYYY-MM-DD (trial reminders) is shown in the shop's format.
    if (extra.trialDate && /^\d{4}-\d{2}-\d{2}$/.test(extra.trialDate))
      values.trialDate = formatDate(extra.trialDate, dateFormat);

    // Messages go out in the shop's main language.
    const language = shop.defaultLanguage;
    const overrides = await tx.messageTemplate.findMany({ where: { event, language } });

    const ids: string[] = [];
    for (const setting of channels) {
      const recipient =
        setting.channel === 'email' ? order.customer.email?.trim() : order.customer.phone;
      if (!recipient) continue;
      const template =
        overrides.find((t) => t.channel === setting.channel)?.body ??
        DEFAULT_TEMPLATES[event][language];
      const existing = await tx.message.findUnique({
        where: {
          shopId_sourceKey_channel: { shopId, sourceKey, channel: setting.channel },
        },
      });
      if (existing) continue;
      const row = await tx.message.create({
        data: {
          shopId,
          orderId,
          customerId: order.customerId,
          event,
          channel: setting.channel,
          language,
          recipient,
          body: renderTemplate(template, values),
          sourceKey,
        },
      });
      ids.push(row.id);
    }
    return ids;
  }

  /**
   * Sends one queued message. The provider is called outside any database
   * transaction. Returns false if the attempt failed and should be retried.
   */
  async send(shopId: string, messageId: string): Promise<boolean> {
    const loaded = await this.db.inShop(shopId, async (tx) => {
      const message = await tx.message.findUnique({ where: { id: messageId } });
      if (!message || message.status !== 'queued') return null;
      const setting = await tx.messageChannelSetting.findUnique({
        where: { shopId_channel: { shopId, channel: message.channel } },
      });
      return { message, setting };
    });
    if (!loaded) return true;
    const { message, setting } = loaded;

    // Test messages (MSG-3) go out before the channel is switched on.
    const usable = setting?.enabled || message.event === 'test';
    const connector = usable ? this.connectors.get(setting?.provider ?? 'test') : undefined;
    if (!connector) {
      await this.finish(shopId, messageId, {
        status: 'failed',
        attempts: message.attempts + 1,
        error: usable ? 'UNKNOWN_PROVIDER' : 'CHANNEL_OFF',
      });
      return true;
    }

    try {
      const result = await connector.send({
        id: message.id,
        channel: message.channel,
        recipient: message.recipient,
        body: message.body,
        // Real providers will read their encrypted credentials here.
        credentials: null,
      });
      const now = new Date();
      await this.finish(shopId, messageId, {
        status: result.delivered ? 'delivered' : 'sent',
        attempts: message.attempts + 1,
        providerId: result.providerId,
        error: null,
        sentAt: now,
        deliveredAt: result.delivered ? now : null,
      });
      return true;
    } catch (error) {
      const attempts = message.attempts + 1;
      const final = attempts >= MAX_MESSAGE_ATTEMPTS;
      // Provider errors may echo the recipient; keep only the first line, without digits runs.
      const reason = String((error as Error).message ?? error)
        .split('\n')[0]!
        .replace(/\d{6,}/g, '…')
        .slice(0, 200);
      await this.finish(shopId, messageId, {
        status: final ? 'failed' : 'queued',
        attempts,
        error: reason,
      });
      this.logger.warn(`Message ${messageId} attempt ${attempts} failed: ${reason}`);
      return final;
    }
  }

  /** Messages still waiting to be sent, in every shop. IDs only. */
  async queued(max: number): Promise<{ shopId: string; id: string }[]> {
    const rows = await this.db.client.$queryRaw<{ shop_id: string; id: string }[]>`
      SELECT * FROM queued_messages(${max}::int)`;
    return rows.map((r) => ({ shopId: r.shop_id, id: r.id }));
  }

  private async finish(
    shopId: string,
    messageId: string,
    data: Parameters<Tx['message']['update']>[0]['data'],
  ): Promise<void> {
    await this.db.inShop(shopId, (tx) => tx.message.update({ where: { id: messageId }, data }));
  }

  /**
   * Trial reminders: once a day, in the hour the shop chose, for every open
   * order with a trial today. The reminder key stops a second send.
   */
  async remind(now: Date): Promise<{ shopId: string; ids: string[] }[]> {
    const shops = await this.db.client.$queryRaw<
      { id: string; timezone: string; trial_reminder_hour: number }[]
    >`SELECT * FROM shops_for_reminders()`;
    const result: { shopId: string; ids: string[] }[] = [];
    for (const shop of shops) {
      const local = localParts(now, shop.timezone);
      if (local.hour !== shop.trial_reminder_hour) continue;
      const today = new Date(`${local.date}T00:00:00.000Z`);
      const ids = await this.db.inShop(shop.id, async (tx) => {
        const orders = await tx.order.findMany({
          where: {
            deletedAt: null,
            status: { in: ['in_progress', 'ready', 'partly_delivered'] },
            OR: [
              { trialDate: today },
              { lines: { some: { trialDate: today } } },
              { alterations: { some: { trialDate: today, completedAt: null } } },
            ],
          },
          select: { id: true },
        });
        const created: string[] = [];
        for (const order of orders) {
          created.push(
            ...(await this.create(
              tx,
              shop.id,
              'trial_reminder',
              order.id,
              `trial:${order.id}:${local.date}`,
              { trialDate: local.date },
            )),
          );
        }
        return created;
      });
      if (ids.length) result.push({ shopId: shop.id, ids });
    }
    return result;
  }
}

/** The date (YYYY-MM-DD) and hour at `now` in a time zone. */
export function localParts(now: Date, timeZone: string): { date: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
