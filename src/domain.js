import { today, uid } from './store.js';

const decimals = { '¼': .25, '½': .5, '¾': .75, '⅛': .125, '⅜': .375, '⅝': .625, '⅞': .875 };
export function measurement(value) {
  const text = String(value).trim();
  if (!text) return null;
  const mixed = text.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  const unicode = text.match(/^(\d*)\s*([¼½¾⅛⅜⅝⅞])$/);
  const result = mixed ? Number(mixed[1] || 0) + mixed[2] / mixed[3]
    : unicode ? Number(unicode[1]) + decimals[unicode[2]]
    : /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(result) || result <= 0) throw new Error('Enter a valid measurement|درست ناپ درج کریں');
  return result;
}
export const money = value => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error('Enter a nonnegative amount|صفر یا مثبت رقم درج کریں');
  return Math.round(number * 100) / 100;
};
export function lineTotal(line) {
  const quantity = Number(line.quantity);
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Enter a valid quantity|درست تعداد درج کریں');
  const base = money(quantity * money(line.rate) + money(line.charges));
  const amount = money(line.discount);
  const discount = line.discountType === 'percent' ? money(base * amount / 100) : amount;
  if (discount > base) throw new Error('Discount exceeds charges|رعایت واجبات سے زیادہ ہے');
  return money(base - discount);
}
export const customerName = customer => [customer?.first, customer?.last].filter(Boolean).join(' ');
export const netPaid = (data, orderId) => Math.round(data.payments.filter(p => p.orderId === orderId).reduce((total, p) => total + p.amount, 0) * 100) / 100;
export const balance = (data, order) => Math.round(((order.adjustedTotal ?? order.total) - netPaid(data, order.id)) * 100) / 100;
export const nextNumber = (data, field, prefix) => prefix + '-' + String(data.sequences[field]++).padStart(6, '0');
export const orderStatus = order => {
  if (order.cancelled) return 'Cancelled';
  if (order.lines.every(line => line.delivered === line.quantity)) return 'Delivered';
  if (order.lines.some(line => line.delivered > 0)) return 'Partially delivered';
  if (order.lines.every(line => line.status === 'Ready')) return 'Ready';
  if (order.lines.some(line => line.status !== 'Pending assignment')) return 'Stitching';
  return 'Pending assignment';
};
export function recordPayment(data, order, amount, method, actor, token, refund = false) {
  amount = money(amount);
  if (!amount || data.payments.some(payment => payment.token === token)) return;
  if (!data.settings.methods.some(entry => entry.id === method)) throw new Error('Choose a payment method|ادائیگی کا طریقہ منتخب کریں');
  if (amount > (refund ? netPaid(data, order.id) : balance(data, order))) {
    throw new Error('Amount exceeds the available balance|رقم دستیاب بقایا سے زیادہ ہے');
  }
  data.payments.push({ id: uid(), orderId: order.id, date: today(), amount: refund ? -amount : amount, method, actor, token, time: new Date().toISOString() });
}
export function submitOrder(data, draft, actor) {
  const existing = data.orders.find(order => order.token === draft.token);
  if (existing) return existing.id;
  const customer = data.customers.find(item => item.id === draft.customerId && item.active);
  if (!customer || !draft.lines.length) throw new Error('Choose a customer and garment|گاہک اور لباس منتخب کریں');
  const date = draft.date || today();
  const { prefix, orderPrefix, invoicePrefix } = data.settings;
  const lines = draft.lines.map(line => {
    const total = lineTotal(line);
    if (!line.due) throw new Error('Enter a delivery date|کپڑے دینے کی تاریخ درج کریں');
    return { ...structuredClone(line), id: uid(), total, delivered: 0, deliveries: [],
      status: line.tailorId ? 'Assigned' : 'Pending assignment',
      assignments: line.tailorId ? [{ tailorId: line.tailorId, date, actor }] : [], history: [] };
  });
  const total = money(lines.reduce((sum, line) => sum + line.total, 0));
  const order = { id: nextNumber(data, 'order', prefix + '-' + orderPrefix),
    invoice: nextNumber(data, 'invoice', prefix + '-' + invoicePrefix + '-' + date.slice(0, 4)),
    token: draft.token, sourceOrderId: draft.sourceOrderId || '', customerId: customer.id, wearer: draft.wearer, date, notes: draft.notes, lines, total, actor };
  recordPayment(data, order, draft.advance, draft.method, actor, draft.token + '/advance');
  if (draft.splitAdvance) recordPayment(data, order, draft.splitAdvance, draft.splitMethod, actor, draft.token + '/split');
  for (const line of lines) {
    data.measurements.push({ id: uid(), customerId: customer.id, wearer: draft.wearer, garmentId: line.garmentId,
      date, orderId: order.id, values: structuredClone(line.values), unit: line.unit, type: line.type, design: line.design, choices: structuredClone(line.choices ?? {}), actor });
    if (line.tailorId) data.notifications.push({ id: uid(), recipient: line.tailorId, date, orderId: order.id, kind: line.priority === 'Urgent' ? 'Urgent assignment' : 'New assignment' });
  }
  data.orders.push(order);
  return order.id;
}
