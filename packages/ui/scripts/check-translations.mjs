#!/usr/bin/env node
/**
 * Fails when the English and Urdu text files do not have exactly the same
 * entries (TSD "Language": the build fails if an Urdu entry is missing).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', 'src', 'i18n');
const load = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));

/** All leaf keys as dotted paths. Plural forms count as one entry. */
function keys(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof child === 'object'
      ? keys(child, path)
      : [path.replace(/_(one|other|zero|two|few|many)$/, '')];
  });
}

const en = new Set(keys(load('en')));
const ur = new Set(keys(load('ur')));
const missingInUrdu = [...en].filter((k) => !ur.has(k));
const missingInEnglish = [...ur].filter((k) => !en.has(k));

if (missingInUrdu.length || missingInEnglish.length) {
  if (missingInUrdu.length) console.error(`Missing in ur.json:\n  ${missingInUrdu.join('\n  ')}`);
  if (missingInEnglish.length)
    console.error(`Missing in en.json:\n  ${missingInEnglish.join('\n  ')}`);
  process.exit(1);
}
console.log(`Translations complete: ${en.size} entries in English and Urdu.`);
