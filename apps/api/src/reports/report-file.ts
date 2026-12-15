import en from '@tailor/ui/i18n/en.json' with { type: 'json' };
import ur from '@tailor/ui/i18n/ur.json' with { type: 'json' };
import type { Language } from '@tailor/rules';
import type { Cell, Report, ReportColumn } from './reports.service.js';
import { buildXlsx, type SheetCell } from './xlsx.js';

/**
 * Reports as files: Excel (.xlsx) and a printable page that the worker turns
 * into a PDF. Headings and values come from the screen text files, so the
 * files read the same as the screen in English and Urdu.
 */
type Texts = typeof en;
const TEXTS: Record<Language, Texts> = { en, ur: ur as Texts };

/** Text of a cell: statuses, payment types and yes/no are translated. */
function cellText(column: ReportColumn, value: Cell, t: Texts): string {
  if (value === null || value === undefined) return '';
  if (column.type === 'yesno') return value ? t.reports.yes : t.reports.no;
  const lists: Record<string, Record<string, string>> = {
    status: t.orders.statuses,
    type: t.payments.types,
    method: t.payments.methods,
    kind: t.reports.kinds,
  };
  return lists[column.key]?.[String(value)] ?? String(value);
}

function heading(column: ReportColumn, t: Texts): string {
  return (t.reports.columns as Record<string, string>)[column.key] ?? column.key;
}

export function reportTitle(report: Report, language: Language): string {
  return (TEXTS[language].reports.names as Record<string, string>)[report.name] ?? report.name;
}

export function reportXlsx(report: Report, language: Language): Buffer {
  const t = TEXTS[language];
  const rows: SheetCell[][] = report.rows.map((row) =>
    report.columns.map((c) =>
      (c.type === 'number' || c.type === 'money') && row[c.key] !== null
        ? { number: String(row[c.key]) }
        : { text: cellText(c, row[c.key] ?? null, t) },
    ),
  );
  if (Object.keys(report.totals).length) {
    rows.push(
      report.columns.map((c, i) =>
        report.totals[c.key] !== undefined
          ? { number: String(report.totals[c.key]) }
          : { text: i === 0 ? t.reports.total : '' },
      ),
    );
  }
  return buildXlsx(
    reportTitle(report, language),
    report.columns.map((c) => heading(c, t)),
    rows,
  );
}

/** A4 landscape page for the worker's PDF. No filled areas, like the receipts. */
export function reportHtml(report: Report, language: Language, shopName: string): string {
  const t = TEXTS[language];
  const rtl = language === 'ur';
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const numeric = (c: ReportColumn) => c.type === 'number' || c.type === 'money';
  const td = (c: ReportColumn, text: string) =>
    `<td class="${numeric(c) ? 'n' : ''}">${esc(text)}</td>`;
  const totals = Object.keys(report.totals).length
    ? `<tr class="total">${report.columns
        .map((c, i) =>
          td(
            c,
            report.totals[c.key] !== undefined
              ? String(report.totals[c.key])
              : i === 0
                ? t.reports.total
                : '',
          ),
        )
        .join('')}</tr>`
    : '';
  return `<!doctype html><html lang="${language}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<style>
@page { size: A4 landscape; margin: 12mm; }
body { font-family: ${rtl ? "'Noto Nastaliq Urdu', " : ''}'Noto Sans', sans-serif; font-size: 9pt; color: #3b2a26; line-height: ${rtl ? 2 : 1.4}; }
h1 { font-size: 13pt; margin: 0; } p { margin: 0 0 4mm; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th, td { border-bottom: 0.3mm solid #6f5b54; padding: 1mm 1.5mm; text-align: start; vertical-align: top; }
th { font-weight: bold; }
.n { text-align: end; direction: ltr; unicode-bidi: embed; }
.total td { font-weight: bold; border-top: 0.5mm solid #3b2a26; }
</style></head><body>
<h1>${esc(shopName)}: ${esc(reportTitle(report, language))}</h1>
<p dir="ltr">${esc(report.from)} – ${esc(report.to)}</p>
<table><thead><tr>${report.columns.map((c) => `<th class="${numeric(c) ? 'n' : ''}">${esc(heading(c, t))}</th>`).join('')}</tr></thead>
<tbody>${report.rows
    .map(
      (row) =>
        `<tr>${report.columns.map((c) => td(c, cellText(c, row[c.key] ?? null, t))).join('')}</tr>`,
    )
    .join('')}${totals}</tbody></table></body></html>`;
}
