/** Small helpers for building safe HTML text. */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for use inside HTML elements and quoted attributes. */
export function esc(text: string | number | null | undefined): string {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);
}

/**
 * Numbers, dates, phone and receipt numbers stay left to right inside Urdu
 * text (TSD "Language").
 */
export function ltr(text: string | number | null | undefined): string {
  return `<bdi dir="ltr">${esc(text)}</bdi>`;
}

/** "2027-01-15" -> "15-01-2027", the order people read dates in Pakistan. */
export function formatDate(date: string | null): string {
  if (!date) return '';
  const [y, m, d] = date.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

/** "4000.00" -> "4,000.00". Works on the text, so no rounding can happen. */
export function formatAmount(amount: string): string {
  const negative = amount.startsWith('-');
  const [whole, fraction = '00'] = (negative ? amount.slice(1) : amount).split('.');
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}.${fraction}`;
}
