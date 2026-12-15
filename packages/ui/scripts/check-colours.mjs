#!/usr/bin/env node
/**
 * Fails when a screen file uses a colour outside the theme palette, or any
 * named black, blue or green (TSD "Screens and theme"). Checks the ui package
 * and the web app source.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWED = new Set([
  // TSD palette
  '#7a1f3d',
  '#c99a3b',
  '#fbf6ef',
  '#ffffff',
  '#3b2a26',
  '#6f5b54',
  '#b3261e',
  '#eadfd6',
  '#f3d9cc',
  '#e9d7e3',
  '#f6e7c8',
  '#f7d4d0',
  // Derived shades of the same hues, defined once in theme.css
  '#5e1730',
  '#f3e3e8',
  '#e3d5c8',
]);
const NAMED = /\b(black|blue|green|navy|teal|cyan|lime|aqua|olive)\b/i;
const HEX = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;
const RGB = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/gi;

const roots = [
  join(import.meta.dirname, '..', 'src'),
  join(import.meta.dirname, '..', '..', '..', 'apps', 'web', 'src'),
];
const problems = [];

function walk(path) {
  if (statSync(path).isDirectory())
    return readdirSync(path).forEach((name) => walk(join(path, name)));
  if (!/\.(css|tsx?|svg|html)$/.test(path)) return;
  const lines = readFileSync(path, 'utf8').split('\n');
  lines.forEach((line, index) => {
    const where = `${path}:${index + 1}`;
    for (const hex of line.match(HEX) ?? []) {
      const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
      if (!ALLOWED.has(full.toLowerCase()))
        problems.push(`${where} colour ${hex} is not in the palette`);
    }
    for (const [, r, g, b] of line.matchAll(RGB)) {
      // Only the dark brown text colour may be used with transparency (shadows, backdrops).
      if (`${r},${g},${b}` !== '59,42,38')
        problems.push(`${where} rgb(${r} ${g} ${b}) is not in the palette`);
    }
    const isComment = /^\s*(\*|\/\/|\/\*)/.test(line);
    if (
      !isComment &&
      NAMED.test(line) &&
      /color|background|fill|stroke|border|outline/i.test(line)
    ) {
      problems.push(`${where} named colour: ${line.trim()}`);
    }
  });
}

roots.forEach(walk);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Colours check passed: only the maroon, cream and gold palette is used.');
