/**
 * Customer messages (BRD "Messages", TSD "Messages").
 *
 * A shop switches channels on or off and may change the wording of each
 * event per channel and language. Wording it never changed comes from
 * DEFAULT_TEMPLATES below, so a new shop needs no setup to get sensible text.
 */

export const MESSAGE_EVENTS = [
  'order_submitted',
  'trial_reminder',
  'ready',
  'payment_received',
  'date_changed',
  'order_cancelled',
] as const;
export type MessageEvent = (typeof MESSAGE_EVENTS)[number];

export const MESSAGE_CHANNELS = ['sms', 'whatsapp', 'email'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

/** A message is marked failed after this many attempts; staff can resend it (TSD). */
export const MAX_MESSAGE_ATTEMPTS = 3;

/** Placeholders a template may use. Each is filled from the order or payment. */
export const TEMPLATE_PLACEHOLDERS = [
  'customer',
  'shop',
  'receipt',
  'trialDate',
  'deliveryDate',
  'amount',
  'balance',
] as const;
export type TemplateValues = Partial<Record<(typeof TEMPLATE_PLACEHOLDERS)[number], string>>;

const PLACEHOLDER = /\{(\w+)\}/g;

/** Wording used until the shop writes its own. The Urdu needs a native check. */
export const DEFAULT_TEMPLATES: Record<MessageEvent, { en: string; ur: string }> = {
  order_submitted: {
    en: 'Dear {customer}, {shop} has received your order {receipt}. Delivery date: {deliveryDate}.',
    ur: 'محترم {customer}، {shop} کو آپ کا آرڈر {receipt} موصول ہو گیا ہے۔ ڈیلیوری کی تاریخ: {deliveryDate}۔',
  },
  trial_reminder: {
    en: 'Dear {customer}, your trial for order {receipt} at {shop} is on {trialDate}.',
    ur: 'محترم {customer}، {shop} پر آرڈر {receipt} کا ٹرائل {trialDate} کو ہے۔',
  },
  ready: {
    en: 'Dear {customer}, your order {receipt} is ready at {shop}. Balance: {balance}.',
    ur: 'محترم {customer}، آپ کا آرڈر {receipt} {shop} پر تیار ہے۔ بقایا: {balance}۔',
  },
  payment_received: {
    en: 'Dear {customer}, {shop} received {amount} for order {receipt}. Balance: {balance}.',
    ur: 'محترم {customer}، {shop} کو آرڈر {receipt} کے لیے {amount} وصول ہوئے۔ بقایا: {balance}۔',
  },
  date_changed: {
    en: 'Dear {customer}, the delivery date of order {receipt} at {shop} is now {deliveryDate}.',
    ur: 'محترم {customer}، {shop} پر آرڈر {receipt} کی ڈیلیوری کی نئی تاریخ {deliveryDate} ہے۔',
  },
  order_cancelled: {
    en: 'Dear {customer}, order {receipt} at {shop} has been cancelled.',
    ur: 'محترم {customer}، {shop} پر آرڈر {receipt} منسوخ کر دیا گیا ہے۔',
  },
};

/** Fills in placeholders. A value that is missing becomes empty text. */
export function renderTemplate(body: string, values: TemplateValues): string {
  return body.replace(PLACEHOLDER, (_, name: string) => values[name as keyof TemplateValues] ?? '');
}

/** Placeholders the template uses that do not exist. Saving is refused if any. */
export function templateProblems(body: string): string[] {
  const known = new Set<string>(TEMPLATE_PLACEHOLDERS);
  return [...body.matchAll(PLACEHOLDER)].map((m) => m[1]!).filter((name) => !known.has(name));
}

/**
 * The customer message, if any, for an event written to the outbox.
 * "Ready" and "cancelled" follow the whole order's status, so a customer gets
 * one message, not one per piece.
 */
export function messageEventFor(
  type: string,
  payload: Record<string, unknown>,
): MessageEvent | null {
  switch (type) {
    case 'order.submitted':
      return 'order_submitted';
    case 'payment.received':
      return 'payment_received';
    case 'order.revised':
      return payload.datesChanged === true ? 'date_changed' : null;
    case 'order.status_changed':
      if (payload.to === 'ready') return 'ready';
      if (payload.to === 'cancelled') return 'order_cancelled';
      return null;
    default:
      return null;
  }
}
