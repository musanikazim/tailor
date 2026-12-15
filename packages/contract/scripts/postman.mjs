#!/usr/bin/env node
/**
 * Builds a Postman collection from openapi.yaml, so outside developers can try
 * every route without typing it in:
 *
 *   pnpm --filter @tailor/contract run postman
 *
 * Writes docs/api/tailor.postman_collection.json. Requests are grouped by tag
 * and send the X-Api-Key header from the {{apiKey}} variable. Routes that need
 * an Idempotency-Key get a fresh {{$guid}} each time. Request bodies are built
 * from the schema examples, or from the required fields when there is none.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

const here = join(import.meta.dirname, '..');
const contract = parse(readFileSync(join(here, 'openapi.yaml'), 'utf8'));
const output = join(here, '..', '..', 'docs', 'api', 'tailor.postman_collection.json');
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

/** Follows a local $ref such as #/components/schemas/Order. */
function resolve(node) {
  let current = node;
  while (current?.$ref) {
    current = current.$ref
      .slice(2)
      .split('/')
      .reduce((part, key) => part[key], contract);
  }
  return current;
}

/** A small sample value for a schema: its example, else the required fields filled in. */
function sample(schemaRef, depth = 0) {
  const schema = resolve(schemaRef);
  if (!schema || depth > 6) return null;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum) return schema.enum[0];
  if (schema.allOf) return Object.assign({}, ...schema.allOf.map((s) => sample(s, depth + 1)));
  if (schema.oneOf || schema.anyOf) return sample((schema.oneOf ?? schema.anyOf)[0], depth + 1);
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;
  switch (type) {
    case 'object': {
      const result = {};
      for (const name of schema.required ?? []) {
        result[name] = sample(schema.properties?.[name] ?? {}, depth + 1);
      }
      return result;
    }
    case 'array':
      return schema.minItems ? [sample(schema.items, depth + 1)] : [];
    case 'integer':
    case 'number':
      return schema.minimum ?? 1;
    case 'boolean':
      return false;
    case 'string':
      if (schema.format === 'uuid') return '{{id}}';
      if (schema.format === 'date') return '2027-01-15';
      if (schema.format === 'date-time') return '2027-01-15T10:00:00.000Z';
      if (schema.pattern?.includes('\\d')) return '1000.00';
      return 'text';
    default:
      return null;
  }
}

const folders = new Map();
for (const [path, item] of Object.entries(contract.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (!METHODS.includes(method)) continue;
    if (op['x-staff-only'] || op['x-permissions']?.includes('platform')) continue; // not for API clients
    if (op.security?.length === 0) continue; // sign-in pages, not API calls
    const parameters = [...(item.parameters ?? []), ...(op.parameters ?? [])].map(resolve);
    const headers = [];
    if (parameters.some((p) => p.name === 'Idempotency-Key')) {
      headers.push({ key: 'Idempotency-Key', value: '{{$guid}}' });
    }
    const query = parameters
      .filter((p) => p.in === 'query')
      .map((p) => ({ key: p.name, value: '', disabled: !p.required, description: p.description }));
    const segments = path
      .split('/')
      .filter(Boolean)
      .map((s) => s.replace(/^\{(\w+)\}$/, ':$1'));
    const variables = parameters
      .filter((p) => p.in === 'path')
      .map((p) => ({ key: p.name, value: '' }));
    const request = {
      method: method.toUpperCase(),
      header: headers,
      url: {
        raw: `{{baseUrl}}/${segments.join('/')}`,
        host: ['{{baseUrl}}'],
        path: segments,
        query,
        variable: variables,
      },
      description: [op.summary, op.description].filter(Boolean).join('\n\n'),
    };
    const json = op.requestBody && resolve(op.requestBody).content?.['application/json'];
    if (json) {
      headers.push({ key: 'Content-Type', value: 'application/json' });
      request.body = { mode: 'raw', raw: JSON.stringify(sample(json.schema), null, 2) };
    }
    const tag = op.tags?.[0] ?? 'Other';
    if (!folders.has(tag)) folders.set(tag, []);
    folders.get(tag).push({ name: op.summary ?? op.operationId, request });
  }
}

const collection = {
  info: {
    name: 'Tailor Shop API',
    description:
      'Generated from openapi.yaml. Set baseUrl (for example https://shop.example.com/api/v1) ' +
      'and apiKey (key_... from Settings > Integrations). See docs/api/integration-guide.md.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  auth: {
    type: 'apikey',
    apikey: [
      { key: 'key', value: 'X-Api-Key', type: 'string' },
      { key: 'value', value: '{{apiKey}}', type: 'string' },
      { key: 'in', value: 'header', type: 'string' },
    ],
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:8080/api/v1' },
    { key: 'apiKey', value: '' },
  ],
  item: [...folders].map(([name, item]) => ({ name, item })),
};

writeFileSync(output, `${JSON.stringify(collection, null, 2)}\n`);
console.log(`Wrote ${output} (${[...folders.values()].flat().length} requests)`);
