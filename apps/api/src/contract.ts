import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { RequestHandler } from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import { parse } from 'yaml';

const require = createRequire(import.meta.url);

/** Path of openapi.yaml inside the contract package. */
export const CONTRACT_PATH = require.resolve('@tailor/contract/openapi.yaml');

/**
 * The parsed contract, also served to Swagger UI. The sign-in addresses in the
 * file are relative; they are made absolute for this installation here.
 */
export function loadContract(publicUrl: string): Record<string, unknown> {
  const contract = parse(readFileSync(CONTRACT_PATH, 'utf8')) as ContractFile;
  const flow = contract.components.securitySchemes.staff.flows.authorizationCode;
  for (const key of ['authorizationUrl', 'tokenUrl', 'refreshUrl'] as const) {
    flow[key] = new URL(flow[key], publicUrl).toString();
  }
  return contract as unknown as Record<string, unknown>;
}

interface ContractFile {
  components: {
    securitySchemes: {
      staff: {
        flows: {
          authorizationCode: Record<'authorizationUrl' | 'tokenUrl' | 'refreshUrl', string>;
        };
      };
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
    validateRequests: { allowUnknownQueryParameters: false, coerceTypes: true },
    validateResponses: checkResponses ? { removeAdditional: false } : false,
    validateSecurity: false, // AuthGuard checks sign-in and permissions.
    ignoreUndocumented: false,
    ignorePaths: (path: string) => !path.startsWith('/api/v1/'),
    fileUploader: { limits: { fileSize: 10 * 1024 * 1024, files: 1 } },
    validateFormats: true,
  }) as unknown as RequestHandler[];
}
