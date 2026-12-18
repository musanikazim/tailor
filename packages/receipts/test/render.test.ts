import { describe, expect, it } from 'vitest';
import type { CustomerReceipt, TailorReceipt } from '@tailor/contract';
import { renderCustomerReceipt, renderTailorReceipt, type ReceiptLabels } from '../src/index.js';
import { formatAmount, formatDate } from '../src/html.js';

const labels = new Proxy({} as ReceiptLabels, { get: (_t, key) => `[${String(key)}]` });

const header = {
  orderId: '01900000-0000-7000-8000-000000000001',
  receiptNo: 'MB/001',
  revision: 1,
  qrUrl: 'http://localhost:8080/orders/01900000-0000-7000-8000-000000000001',
  bookedAt: '2026-12-15T10:00:00.000Z',
  trialDate: '2027-01-10',
  deliveryDate: '2027-01-15',
  language: 'en' as const,
  shop: {
    name: 'Demo <Tailors>',
    logoFileId: null,
    branchName: 'Main Branch',
    address: '12 Market Road',
    phones: ['+923000000001'],
    bankDetails: null,
  },
};

const customer: CustomerReceipt = {
  ...header,
  customerName: 'Ahmed Raza',
  customerPhone: '+923001234567',
  currency: 'PKR',
  garments: [{ name: 'Shirt', quantity: 3, chargePerPiece: '1500.00', amount: '4500.00' }],
  discount: '500.00',
  totals: {
    activeCharges: '4500.00',
    discountUsed: '500.00',
    total: '4000.00',
    paid: '1000.00',
    balance: '3000.00',
  },
};

const tailor: TailorReceipt = {
  ...header,
  garments: [
    {
      name: 'Shirt',
      quantity: 3,
      pieces: ['1 of 3', '2 of 3', '3 of 3'],
      trialDate: null,
      deliveryDate: null,
      groups: [{ title: 'Body', items: [{ label: 'Chest', value: '40¼"', changed: false }] }],
      instructions: 'Double stitch',
      alteration: null,
    },
  ],
};

describe('customer receipt (RCP-1)', () => {
  const html = renderCustomerReceipt(customer, { labels });

  it('shows number, amounts and outstanding', () => {
    expect(html).toContain('MB/001');
    expect(html).toContain('4,000.00');
    expect(html).toContain('3,000.00');
    expect(html).toContain('[outstanding]');
  });

  it.each(['en', 'ur'] as const)('preserves bank lines and escapes text in %s', (language) => {
    const html = renderCustomerReceipt(
      {
        ...customer,
        language,
        shop: { ...customer.shop, bankDetails: 'Bank & Co\r\n001\n\nدکان\r<name>' },
      },
      { labels },
    );
    expect(html).toContain('Bank &amp; Co<br>001<br><br>دکان<br>&lt;name&gt;');
  });

  it('escapes shop text', () => {
    expect(html).toContain('Demo &lt;Tailors&gt;');
    expect(html).not.toContain('<Tailors>');
  });

  it('marks a reprint as a copy (RCP-5)', () => {
    expect(html).not.toContain('rc-copy');
    expect(renderCustomerReceipt(customer, { labels, copy: true })).toContain('[copy]');
  });

  it('shows a refund due instead of a negative balance', () => {
    const refund = renderCustomerReceipt(
      { ...customer, totals: { ...customer.totals, balance: '-200.00' } },
      { labels },
    );
    expect(refund).toContain('[refundDue]');
    expect(refund).not.toContain('-200.00');
  });
});

describe('tailor slip (RCP-2)', () => {
  const html = renderTailorReceipt(tailor, { labels });

  it('shows every measurement and instruction', () => {
    expect(html).toContain('Chest');
    expect(html).toContain('40¼&quot;');
    expect(html).toContain('Double stitch');
    expect(html).toContain('3 of 3');
  });

  it('has no amount', () => {
    expect(html).not.toMatch(/\d\.\d\d\b/);
    expect(html).not.toContain('[total]');
  });

  it('repeats the receipt number on every page (RCP-4)', () => {
    expect(html).toMatch(/<thead>[\s\S]*MB\/001[\s\S]*<\/thead>/);
  });

  it('draws a QR code', () => {
    expect(html).toContain('<svg');
  });

  it('turns Urdu pages right to left', () => {
    expect(renderTailorReceipt({ ...tailor, language: 'ur' }, { labels })).toContain('dir="rtl"');
  });

  it('prints an altered piece with its request and the changed values marked', () => {
    const altered = renderTailorReceipt(
      {
        ...tailor,
        garments: [
          {
            ...tailor.garments[0]!,
            quantity: 1,
            pieces: ['2 of 3'],
            groups: [{ title: 'Body', items: [{ label: 'Chest', value: '41"', changed: true }] }],
            alteration: { requestText: 'Chest too tight', dueDate: '2027-02-10', trialDate: null },
          },
        ],
      },
      { labels },
    );
    expect(altered).toContain('Chest too tight');
    expect(altered).toContain('class="rc-changed"');
  });
});

describe('formatting', () => {
  it('groups thousands without rounding', () => {
    expect(formatAmount('1234567.05')).toBe('1,234,567.05');
    expect(formatAmount('-500.00')).toBe('-500.00');
  });

  it('prints dates day first', () => {
    expect(formatDate('2027-01-15')).toBe('15-01-2027');
    expect(formatDate('2026-12-15T10:00:00.000Z')).toBe('15-12-2026');
  });
});

it('uses the configured dates and escaped receipt footer on both copies (SHP-1)', () => {
  const shop = {
    ...header.shop,
    receiptFooter: 'Thank you <tag>',
    dateFormat: 'MM/DD/YYYY' as const,
  };
  for (const html of [
    renderCustomerReceipt({ ...customer, shop }, { labels }),
    renderTailorReceipt({ ...tailor, shop }, { labels }),
  ]) {
    expect(html).toContain('01/15/2027');
    expect(html).toContain('Thank you &lt;tag&gt;');
  }
  expect(formatDate('2027-01-15', 'DD/MM/YYYY')).toBe('15/01/2027');
  expect(formatDate('2027-01-15', 'YYYY-MM-DD')).toBe('2027-01-15');
});
it('renders image fields from the private source map without printing file IDs (FRM-3)', () => {
  const slip = structuredClone(tailor);
  slip.garments[0]!.groups[0]!.items.push({
    label: 'Design',
    changed: false,
    value: '',
    imageFileId: header.orderId,
  });
  const html = renderTailorReceipt(slip, { labels, images: { [header.orderId]: '/signed-image' } });
  expect(html).toContain('src="/signed-image" alt="Design"');
});
