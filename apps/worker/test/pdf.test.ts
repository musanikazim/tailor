/**
 * The worker's PDF renderer (RCP-3, RCP-4). Needs a Chromium: set
 * CHROMIUM_PATH, or install the Playwright browser. Skipped when none is found.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { TailorReceipt } from '@tailor/contract';
import { receiptDocument, renderTailorReceipt } from '@tailor/receipts';
import en from '@tailor/ui/i18n/en.json' with { type: 'json' };
import ur from '@tailor/ui/i18n/ur.json' with { type: 'json' };
import { PdfRenderer } from '../src/pdf.js';

const chromium = process.env.CHROMIUM_PATH;
const renderer = new PdfRenderer();
afterAll(() => renderer.onModuleDestroy());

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
