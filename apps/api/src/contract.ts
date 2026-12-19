import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { RequestHandler } from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import { parse } from 'yaml';
import { scopesForPermissions } from '@tailor/rules';

const require = createRequire(import.meta.url);

/** Path of openapi.yaml inside the contract package. */
export const CONTRACT_PATH = require.resolve('@tailor/contract/openapi.yaml');

/**
 * The parsed contract, also served to Swagger UI. The sign-in addresses in the
 * file are relative; they are made absolute for this installation here.
 *
 * Each operation's description also gains a line naming who may call it: the
 * permissions for staff and the scopes for outside systems. The scopes are
 * worked out from x-permissions, so the file cannot list them wrongly.
 */
export function loadContract(publicUrl: string): Record<string, unknown> {
  const contract = parse(readFileSync(CONTRACT_PATH, 'utf8')) as ContractFile;
  const { staff, client } = contract.components.securitySchemes;
  const flow = staff.flows.authorizationCode;
  for (const key of ['authorizationUrl', 'tokenUrl', 'refreshUrl'] as const) {
    flow[key] = new URL(flow[key], publicUrl).toString();
  }
  const machine = client.flows.clientCredentials;
  machine.tokenUrl = new URL(machine.tokenUrl, publicUrl).toString();

  for (const [path, item] of Object.entries(contract.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (!HTTP_METHODS.includes(method)) continue;
      // Any signed-in call can meet the API client rate limit.
      if (operation.security?.length !== 0) {
        operation.responses ??= {};
        operation.responses['429'] ??= { $ref: '#/components/responses/Problem' };
      }
      const permissions = operation['x-permissions'] ?? [];
      operation['x-scopes'] =
        operation['x-staff-only'] ||
        permissions.includes('platform') ||
        operation.security?.length === 0
          ? []
          : scopesForPermissions(permissions);
      const target = path
        .replace(/\{id\}/g, '01900000-0000-7000-8000-000000000001')
        .replace('{kind}', 'customer');
      const request = method.toUpperCase() + ' /api/v1' + target + ' HTTP/1.1';
      const lines = [request];
      if (operation.security?.length !== 0) lines.push('Authorization: Bearer <access_token>');
      if (operation.parameters?.some((p) => p.$ref?.endsWith('/IdempotencyKey')))
        lines.push('Idempotency-Key: 01900000-0000-7000-8000-000000000002');
      if (operation.requestBody)
        lines.push('Content-Type: ' + Object.keys(operation.requestBody.content)[0]);
      const example = '**Example request headers**\n\n    ' + lines.join('\n    ');
      operation.description = [operation.description, accessLine(operation), example]
        .filter(Boolean)
        .join('\n\n');
    }
  }
  return contract as unknown as Record<string, unknown>;
}

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];

/** One line for the documentation saying who may call an operation. */
function accessLine(operation: ContractOperation): string | undefined {
  const permissions = operation['x-permissions'] ?? [];
  if (operation.security?.length === 0) return undefined; // no sign-in needed
  if (permissions.includes('platform')) return '**Access:** Platform Admin only.';
  const staffPart = permissions.length
    ? `staff with ${permissions.map((p) => `\`${p}\``).join(' or ')}`
    : 'any signed-in staff user';
  if (operation['x-staff-only']) return `**Access:** ${staffPart}. Not open to API clients.`;
  const scopes = scopesForPermissions(permissions);
  const clientPart = permissions.length
    ? scopes.length
      ? `API clients with ${scopes.map((s) => `\`${s}\``).join(' or ')}`
      : 'no API client scope'
    : 'any API client';
  return `**Access:** ${staffPart}; ${clientPart}.`;
}

interface ContractOperation {
  'x-scopes'?: string[];
  parameters?: { $ref?: string }[];
  requestBody?: { content: Record<string, unknown> };
  description?: string;
  responses?: Record<string, unknown>;
  security?: unknown[];
  'x-permissions'?: string[];
  'x-staff-only'?: boolean;
}

interface ContractFile {
  paths: Record<string, Record<string, ContractOperation>>;
  components: {
    securitySchemes: {
      staff: {
        flows: {
          authorizationCode: Record<'authorizationUrl' | 'tokenUrl' | 'refreshUrl', string>;
        };
      };
      client: { flows: { clientCredentials: { tokenUrl: string } } };
    };
  };
}

/**
 * Checks every request under /api/v1 against openapi.yaml before it reaches a
 * controller: unknown paths, missing fields, wrong types and extra fields are
 * refused with VALIDATION_FAILED. Controllers can therefore trust the shape
 * of their input.
 *
 * With checkResponses on (development and tests), every answer is checked too,
 * so the API cannot drift from the contract without a failing test.
 */
export function contractValidator(
  contract: Record<string, unknown>,
  checkResponses: boolean,
): RequestHandler[] {
  return OpenApiValidator.middleware({
    apiSpec: contract as never,
    validateRequests: { allowUnknownQueryParameters: false, coerceTypes: false },
    validateResponses: checkResponses ? { removeAdditional: false } : false,
    validateSecurity: false, // AuthGuard checks sign-in and permissions.
    ignoreUndocumented: false,
    ignorePaths: (path: string) => !path.startsWith('/api/v1/'),
    fileUploader: { limits: { fileSize: 10 * 1024 * 1024, files: 1 } },
    validateFormats: true,
  }) as unknown as RequestHandler[];
}
