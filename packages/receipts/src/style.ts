/**
 * Print styles for both receipts (RCP-3, RCP-4).
 *
 * - A5 portrait with 8 mm margins, which standard printers handle without cutting text.
 * - Everything sits in one table whose header repeats on every printed page,
 *   so the receipt number is on each page of a long order.
 * - No filled areas in shop colours: most shops use black-ink printers. Text
 *   uses the theme's darkest brown, which prints as near-black.
 * - Urdu uses Noto Nastaliq Urdu with more line height, which Nastaliq needs.
 * - Class names start with "rc-" so the styles never touch the app around them.
 */
export const RECEIPT_CSS = `
@page { size: A5 portrait; margin: 8mm; }
.rc-page { font-family: 'Noto Sans', sans-serif; font-size: 10pt; line-height: 1.35; color: #3b2a26; width: 100%; }
.rc-page[lang='ur'] { font-family: 'Noto Nastaliq Urdu', 'Noto Sans', serif; line-height: 2.1; font-size: 9.5pt; }
.rc-page table { width: 100%; border-collapse: collapse; }
.rc-page th, .rc-page td { text-align: start; vertical-align: top; padding: 1mm 1.5mm; }
.rc-page .rc-frame > thead > tr > td { padding: 0 0 2mm; }
.rc-head { display: flex; justify-content: space-between; gap: 4mm; border-bottom: 0.4mm solid #3b2a26; padding-bottom: 2mm; }
.rc-shop { font-size: 13pt; font-weight: 700; }
.rc-logo { max-height: 14mm; max-width: 30mm; display: block; margin-bottom: 1mm; }
.rc-title { font-size: 11pt; font-weight: 700; margin-top: 1mm; }
.rc-no { font-size: 12pt; font-weight: 700; white-space: nowrap; }
.rc-copy { display: inline-block; border: 0.4mm solid #3b2a26; padding: 0 2mm; font-weight: 700; letter-spacing: 0.5mm; margin-inline-start: 2mm; }
.rc-small { font-size: 8.5pt; color: #6f5b54; }
.rc-dates { display: flex; gap: 5mm; flex-wrap: wrap; margin: 2mm 0; }
.rc-dates b { font-weight: 700; }
.rc-lines th { border-bottom: 0.3mm solid #3b2a26; font-weight: 700; }
.rc-lines td { border-bottom: 0.2mm solid #e3d5c8; }
.rc-num { text-align: end !important; white-space: nowrap; }
.rc-totals { width: 60% !important; margin-inline-start: auto; margin-top: 2mm; }
.rc-totals td { padding: 0.6mm 1.5mm; }
.rc-totals .rc-strong td { font-weight: 700; border-top: 0.3mm solid #3b2a26; }
.rc-garment { break-inside: avoid; border: 0.3mm solid #3b2a26; border-radius: 1mm; padding: 2mm; margin-bottom: 3mm; }
.rc-garment h2 { font-size: 11pt; margin: 0 0 1mm; }
.rc-group { margin-top: 1.5mm; }
.rc-group h3 { font-size: 9pt; margin: 0 0 0.5mm; text-transform: uppercase; color: #6f5b54; }
.rc-values { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5mm 3mm; }
.rc-values div { display: flex; justify-content: space-between; gap: 2mm; border-bottom: 0.2mm dotted #6f5b54; }
.rc-values span:last-child { font-weight: 700; }
.rc-values .rc-changed { border-bottom: 0.4mm solid #3b2a26; }
.rc-values .rc-changed span:first-child { font-weight: 700; }
.rc-instructions { margin-top: 1.5mm; white-space: pre-wrap; }
.rc-field-photo { width: 19mm; height: 19mm; object-fit: contain; }
.rc-footer { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 2mm; }
.rc-foot { margin-top: 3mm; display: flex; justify-content: space-between; align-items: flex-end; gap: 4mm; }
.rc-qr { color: #3b2a26; text-align: center; }
`;
