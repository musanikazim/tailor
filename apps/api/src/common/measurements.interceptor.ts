import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';

/**
 * Outside systems see measurements only with the `measurements:read` scope
 * (Proposal "Authorization and API permissions"). Without it, every
 * measurement and choice in an answer comes back empty, keeping the answer's
 * shape:
 * - `values` and `changes` (order lines, work items, alterations) and the
 *   copied `originalValues` and `alteredValues` become `{}`;
 * - the tailor slip's measurement `groups` become `[]`.
 * Users signed in on the screens are not affected; their access is set by
 * their permissions.
 */
@Injectable()
export class MeasurementsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const principal = req.principal;
    const hide =
      principal?.kind === 'shop' &&
      principal.client !== undefined &&
      !principal.client.scopes.includes('measurements:read');
    return hide ? next.handle().pipe(map(withoutMeasurements)) : next.handle();
  }
}

const MEASUREMENT_KEYS = new Set(['values', 'changes', 'originalValues', 'alteredValues']);

export function withoutMeasurements(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMeasurements);
  // Only plain JSON objects; files (PDF, Excel) pass through untouched.
  if (
    value === null ||
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value;
  const out: Record<string, unknown> = {};
  const record = value as Record<string, unknown>;
  for (const [key, inner] of Object.entries(record)) {
    if (MEASUREMENT_KEYS.has(key) && inner && typeof inner === 'object') {
      out[key] = {};
    } else if (key === 'groups' && Array.isArray(inner) && 'pieces' in record) {
      out[key] = [];
    } else {
      out[key] = withoutMeasurements(inner);
    }
  }
  return out;
}
