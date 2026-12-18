import type { CustomerReceipt, TailorReceipt } from '@tailor/contract';
import { esc, formatAmount, formatDate, ltr } from './html.js';
import type { ReceiptLabels } from './labels.js';
import { qrSvg } from './qr.js';
import { RECEIPT_CSS } from './style.js';

export interface RenderOptions {
  labels: ReceiptLabels;
  /** A reprint is marked Copy (RCP-5). */
  copy?: boolean;
  /** Shop logo as a data URI or link, if the shop has one. */
  images?: Record<string, string>;
  logoSrc?: string | null;
}

type Header = CustomerReceipt | TailorReceipt;

/**
 * The customer receipt (RCP-1): amounts and garment types, no measurements.
 * Returns an HTML fragment. Use `receiptDocument` to wrap it into a full page.
 */
export function renderCustomerReceipt(receipt: CustomerReceipt, options: RenderOptions): string {
  const l = options.labels;
  const money = (amount: string) => ltr(formatAmount(amount));
  const rows = receipt.garments
    .map(
      (g) => `<tr>
        <td>${esc(g.name)}</td>
        <td class="rc-num">${ltr(g.quantity)}</td>
        <td class="rc-num">${money(g.chargePerPiece)}</td>
        <td class="rc-num">${money(g.amount)}</td>
      </tr>`,
    )
    .join('');
  const balance = receipt.totals.balance;
  const refundDue = balance.startsWith('-');

  const body = `
    <div class="rc-dates">
      <span><b>${esc(l.customer)}:</b> ${esc(receipt.customerName)}</span>
      <span><b>${esc(l.phone)}:</b> ${ltr(receipt.customerPhone)}</span>
    </div>
    <table class="rc-lines">
      <thead><tr>
        <th>${esc(l.garment)}</th><th class="rc-num">${esc(l.quantity)}</th>
        <th class="rc-num">${esc(l.rate)}</th><th class="rc-num">${esc(l.amount)}</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <table class="rc-totals">
      <tr><td>${esc(l.charges)}</td><td class="rc-num">${money(receipt.totals.activeCharges)}</td></tr>
      <tr><td>${esc(l.discount)}</td><td class="rc-num">${money(receipt.totals.discountUsed)}</td></tr>
      <tr class="rc-strong"><td>${esc(l.total)} (${esc(receipt.currency)})</td><td class="rc-num">${money(receipt.totals.total)}</td></tr>
      <tr><td>${esc(l.paid)}</td><td class="rc-num">${money(receipt.totals.paid)}</td></tr>
      <tr class="rc-strong"><td>${esc(refundDue ? l.refundDue : l.outstanding)}</td><td class="rc-num">${money(refundDue ? balance.slice(1) : balance)}</td></tr>
    </table>
    ${receipt.shop.bankDetails ? `<p class="rc-small"><b>${esc(l.bankDetails)}:</b> ${esc(receipt.shop.bankDetails).replace(/\r\n?|\n/g, '<br>')}</p>` : ''}`;

  return frame(receipt, l.customerTitle, body, options);
}

/**
 * The tailor slip (RCP-2): every measurement, choice and instruction. The
 * input type has no amount fields, so no amount can appear here.
 */
export function renderTailorReceipt(receipt: TailorReceipt, options: RenderOptions): string {
  const l = options.labels;
  const garments = receipt.garments
    .map((g) => {
      const groups = g.groups
        .map(
          (group) => `<div class="rc-group">
            ${group.title ? `<h3>${esc(group.title)}</h3>` : ''}
            <div class="rc-values">${group.items
              .map(
                (item) =>
                  `<div${item.changed ? ' class="rc-changed"' : ''}><span>${esc(item.label)}${
                    item.changed ? ' *' : ''
                  }</span><span>${item.imageFileId && options.images?.[item.imageFileId] ? `<img class="rc-field-photo" src="${esc(options.images[item.imageFileId])}" alt="${esc(item.label)}">` : ltr(item.value)}</span></div>`,
              )
              .join('')}</div>
          </div>`,
        )
        .join('');
      const dates = [
        g.trialDate
          ? `${esc(l.trial)}: ${ltr(formatDate(g.trialDate, receipt.shop.dateFormat))}`
          : '',
        g.deliveryDate
          ? `${esc(l.delivery)}: ${ltr(formatDate(g.deliveryDate, receipt.shop.dateFormat))}`
          : '',
      ]
        .filter(Boolean)
        .join(' &nbsp; ');
      return `<section class="rc-garment">
        <h2>${esc(g.name)} &times; ${ltr(g.quantity)}</h2>
        <div class="rc-small">${esc(l.pieces)}: ${g.pieces.map((p) => `<bdi>${esc(p)}</bdi>`).join(' · ')}${dates ? ` &nbsp; ${dates}` : ''}</div>
        ${
          g.alteration
            ? `<div class="rc-instructions"><b>${esc(l.alteration)}:</b> ${esc(g.alteration.requestText)}<div class="rc-small">* ${esc(l.changed)}</div></div>`
            : ''
        }
        ${groups}
        ${g.instructions ? `<div class="rc-instructions"><b>${esc(l.instructions)}:</b> ${esc(g.instructions)}</div>` : ''}
      </section>`;
    })
    .join('');
  return frame(receipt, l.tailorTitle, garments, options);
}

/** The parts both receipts share: header on every page, dates and the QR code. */
function frame(receipt: Header, title: string, body: string, options: RenderOptions): string {
  const l = options.labels;
  const shop = receipt.shop;
  const head = `<div class="rc-head">
      <div>
        ${options.logoSrc ? `<img class="rc-logo" src="${esc(options.logoSrc)}" alt="">` : ''}
        <div class="rc-shop">${esc(shop.name)}</div>
        <div class="rc-small">${esc(shop.branchName)}, ${esc(shop.address)}${
          shop.phones.length ? ` &nbsp; ${shop.phones.map((p) => ltr(p)).join(', ')}` : ''
        }</div>
        <div class="rc-title">${esc(title)}${options.copy ? `<span class="rc-copy">${esc(l.copy)}</span>` : ''}</div>
      </div>
      <div class="rc-num">
        <div class="rc-small">${esc(l.receiptNo)}</div>
        <div class="rc-no">${ltr(receipt.receiptNo)}</div>
        ${receipt.revision > 1 ? `<div class="rc-small">${esc(l.revision)} ${ltr(receipt.revision)}</div>` : ''}
      </div>
    </div>`;
  const dates = `<div class="rc-dates">
      <span><b>${esc(l.booked)}:</b> ${ltr(formatDate(receipt.bookedAt, shop.dateFormat))}</span>
      ${receipt.trialDate ? `<span><b>${esc(l.trial)}:</b> ${ltr(formatDate(receipt.trialDate, shop.dateFormat))}</span>` : ''}
      ${receipt.deliveryDate ? `<span><b>${esc(l.delivery)}:</b> ${ltr(formatDate(receipt.deliveryDate, shop.dateFormat))}</span>` : ''}
    </div>`;
  const foot = `${shop.receiptFooter ? `<div class="rc-footer" dir="auto">${esc(shop.receiptFooter)}</div>` : ''}<div class="rc-foot">
      <div class="rc-small">${esc(l.scanNote)}</div>
      <div class="rc-qr">${qrSvg(receipt.qrUrl)}</div>
    </div>`;

  // The table header repeats on every printed page (RCP-4).
  return `<div class="rc-page" lang="${receipt.language}" dir="${receipt.language === 'ur' ? 'rtl' : 'ltr'}">
    <table class="rc-frame">
      <thead><tr><td>${head}</td></tr></thead>
      <tbody><tr><td>${dates}${body}${foot}</td></tr></tbody>
    </table>
  </div>`;
}

/** A complete HTML page for the PDF worker. `fontCss` holds the @font-face rules. */
export function receiptDocument(fragment: string, fontCss = ''): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}${RECEIPT_CSS}
body { margin: 0; }</style></head><body>${fragment}</body></html>`;
}
