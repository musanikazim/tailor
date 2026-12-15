import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Font files bundled with the app (TSD "Receipts"). Nastaliq for Urdu, Noto Sans for English. */
const FONTS = [
  {
    family: 'Noto Nastaliq Urdu',
    weight: 400,
    file: '@fontsource/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-400-normal.woff2',
  },
  {
    family: 'Noto Nastaliq Urdu',
    weight: 700,
    file: '@fontsource/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-700-normal.woff2',
  },
  {
    family: 'Noto Sans',
    weight: 400,
    file: '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff2',
  },
  {
    family: 'Noto Sans',
    weight: 700,
    file: '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff2',
  },
];

let css: string | undefined;

/**
 * @font-face rules with the fonts inlined, so the PDF page needs no network
 * and no file access. Built once and kept.
 */
export function fontCss(): string {
  css ??= FONTS.map((font) => {
    const data = readFileSync(require.resolve(font.file)).toString('base64');
    return `@font-face { font-family: '${font.family}'; font-weight: ${font.weight}; font-style: normal; src: url(data:font/woff2;base64,${data}) format('woff2'); }`;
  }).join('\n');
  return css;
}
