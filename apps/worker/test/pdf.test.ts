/**
 * The worker's PDF renderer (RCP-3, RCP-4). Needs a Chromium: set
 * CHROMIUM_PATH, or install the Playwright browser. Skipped when none is found.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { TailorReceipt } from '@tailor/contract';
import { receiptDocument, renderCustomerReceipt, renderTailorReceipt } from '@tailor/receipts';
import en from '@tailor/ui/i18n/en.json' with { type: 'json' };
import ur from '@tailor/ui/i18n/ur.json' with { type: 'json' };
import { PdfRenderer } from '../src/pdf.js';

const chromium = process.env.CHROMIUM_PATH;
const renderer = new PdfRenderer();
afterAll(() => renderer.onApplicationShutdown());

const slip = (garments: number): TailorReceipt => ({
  orderId: '01900000-0000-7000-8000-000000000001',
  receiptNo: 'MB/001',
  revision: 1,
  qrUrl: 'http://localhost:8080/orders/01900000-0000-7000-8000-000000000001',
  bookedAt: '2026-12-15T10:00:00.000Z',
  trialDate: null,
  deliveryDate: '2027-01-15',
  language: 'ur',
  shop: {
    name: 'دکان',
    logoFileId: null,
    branchName: 'مین',
    address: 'لاہور',
    phones: [],
    bankDetails: null,
  },
  garments: Array.from({ length: garments }, () => ({
    name: 'شلوار قمیض',
    quantity: 1,
    pieces: ['1 میں سے 1'],
    trialDate: null,
    deliveryDate: null,
    groups: [
      {
        title: 'قمیض',
        items: Array.from({ length: 12 }, (_, i) => ({ label: `ناپ ${i}`, value: '40¼"' })),
      },
    ],
    alteration: null,
    instructions: 'کندھوں پر دوہری سلائی',
  })),
});

/** Page sizes in points, read from the PDF's MediaBox entries. */
function pages(pdf: Buffer): number[][] {
  const text = pdf.toString('latin1');
  return [...text.matchAll(/\/MediaBox \[([\d. ]+)\]/g)].map((m) =>
    m[1]!.trim().split(/\s+/).map(Number),
  );
}

describe.skipIf(!chromium || !existsSync(chromium))('PdfRenderer', () => {
  // Two cold browser launches can exceed five seconds on a shared runner.
  it(
    'starts a fresh browser after the previous session disconnects',
    { timeout: 30000 },
    async () => {
      await renderer.render('<p>First receipt</p>');
      await renderer.onApplicationShutdown();
      const pdf = await renderer.render('<p>Second receipt</p>');
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    },
  );

  it('prints an Urdu slip on A5 portrait', async () => {
    const pdf = await renderer.render(
      receiptDocument(renderTailorReceipt(slip(1), { labels: ur.receipt })),
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const [size] = pages(pdf);
    // A5 is 148 x 210 mm, which is 419.5 x 595.3 points.
    expect(Math.round(size![2]!)).toBe(420);
    expect(Math.round(size![3]!)).toBe(595);
  });

  it('continues a long order on more pages (RCP-4)', async () => {
    const pdf = await renderer.render(
      receiptDocument(renderTailorReceipt(slip(8), { labels: ur.receipt })),
    );
    expect(pages(pdf).length).toBeGreaterThan(1);
  });
  it('prints an English slip on A5 portrait as well', async () => {
    const english: TailorReceipt = {
      ...slip(1),
      language: 'en',
      shop: { ...slip(1).shop, name: 'Sample Tailors', branchName: 'Main', address: 'Lahore' },
    };
    const pdf = await renderer.render(
      receiptDocument(renderTailorReceipt(english, { labels: en.receipt })),
    );
    const [size] = pages(pdf);
    expect([Math.round(size![2]!), Math.round(size![3]!)]).toEqual([420, 595]);
  });

  // Poppler reads the actual printed text, including repeated page headers.
  for (const language of ['en', 'ur'] as const) {
    it.skipIf(!process.env.PDFTOTEXT_PATH)(
      `checks every A5 page of both ${language} receipts (RCP-1–4)`,
      async () => {
        const { garments, ...header } = slip(4);
        const english = language === 'en';
        const labels = (english ? en : ur).receipt;
        const name = english ? 'Shirt' : 'قمیص';
        const common = {
          ...header,
          language,
          shop: english
            ? { ...header.shop, name: 'Sample Tailors', branchName: 'Main', address: 'Lahore' }
            : header.shop,
        };
        const tailor = renderTailorReceipt(
          {
            ...common,
            garments: garments.map((g) => ({
              ...g,
              name,
              pieces: english ? ['1 of 1'] : g.pieces,
              instructions: english ? 'Double stitch shoulders' : g.instructions,
              groups: g.groups.map((group) => ({
                title: name,
                items: group.items.map((item, i) => ({
                  ...item,
                  label: english ? `Measurement ${i}` : item.label,
                })),
              })),
            })),
          },
          { labels },
        );
        const customer = renderCustomerReceipt(
          {
            ...common,
            customerName: english ? 'Ali' : 'علی',
            customerPhone: '03000000000',
            currency: 'PKR',
            garments: Array.from({ length: 40 }, () => ({
              name,
              quantity: 1,
              chargePerPiece: '1500.00',
              amount: '1500.00',
            })),
            discount: '500.00',
            totals: {
              activeCharges: '60000.00',
              discountUsed: '500.00',
              total: '59500.00',
              paid: '1000.00',
              balance: '58500.00',
            },
          },
          { labels },
        );
        for (const [kind, html] of Object.entries({ customer, tailor })) {
          const pdf = await renderer.render(receiptDocument(html));
          const sizes = pages(pdf);
          expect(sizes.length).toBeGreaterThan(1);
          for (const box of sizes) expect(box.slice(2).map(Math.round)).toEqual([420, 595]);
          const text = execFileSync(process.env.PDFTOTEXT_PATH!, ['-raw', '-', '-'], {
            input: pdf,
            encoding: 'utf8',
          });
          const sheets = text.trimEnd().split('\f');
          expect(sheets).toHaveLength(sizes.length);
          for (const sheet of sheets) expect(sheet).toContain(header.receiptNo);
          if (kind === 'customer') {
            expect(text).toContain('58,500.00');
            expect(text).not.toContain('40¼');
          } else {
            expect(text.match(/40¼/g)).toHaveLength(48);
            expect(text).not.toMatch(/PKR|\d+\.\d{2}/);
          }
          if (process.env.PRINT_SAMPLES_DIR) {
            mkdirSync(process.env.PRINT_SAMPLES_DIR, { recursive: true });
            writeFileSync(join(process.env.PRINT_SAMPLES_DIR, `${kind}-${language}.pdf`), pdf);
          }
        }
      },
      20000,
    );
  }

  // Step 7 print check: with PRINT_SAMPLES_DIR set, the PDFs are kept so they
  // can be printed on the shop's printer and compared with the approved samples.
  it.skipIf(!process.env.PRINT_SAMPLES_DIR)('writes sample slips for comparison', async () => {
    const dir = process.env.PRINT_SAMPLES_DIR!;
    mkdirSync(dir, { recursive: true });
    for (const [name, receipt, labels] of [
      ['tailor-slip-ur.pdf', slip(1), ur.receipt],
      ['tailor-slip-ur-3-garments.pdf', slip(3), ur.receipt],
    ] as const) {
      const pdf = await renderer.render(
        receiptDocument(renderTailorReceipt(receipt, { labels: labels as never })),
      );
      writeFileSync(join(dir, name), pdf);
    }
  });
});
