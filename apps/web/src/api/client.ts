import createClient from 'openapi-fetch';
import type { paths, Problem } from '@tailor/contract';
import i18n from '../i18n';
import { forgetToken, getAccessToken, refresh } from '../auth/session';

/**
 * Typed client for the public API, generated from openapi.yaml. The screens
 * use nothing else to talk to the server.
 */

/**
 * Adds the sign-in token, language and a request ID, and retries once after a
 * refresh on 401. The request ID ties a screen action to the server logs and
 * the audit entry; a retry keeps the same ID.
 */
async function apiFetch(request: Request): Promise<Response> {
  request.headers.set('X-Request-Id', `web_${crypto.randomUUID()}`);
  const send = async () => {
    const token = await getAccessToken();
    const attempt = request.clone();
    if (token) attempt.headers.set('Authorization', `Bearer ${token}`);
    attempt.headers.set('Accept-Language', i18n.language);
    return fetch(attempt);
  };

  let response = await send();
  if (response.status === 401 && !request.url.includes('/auth/')) {
    forgetToken();
    if (await refresh()) response = await send();
  }
  if (response.status === 401) window.dispatchEvent(new Event('tailor:signed-out'));
  return response;
}

export const api = createClient<paths>({ baseUrl: '/api/v1', fetch: apiFetch });

/** An error answer from the API, with its stable code. */
export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.title);
  }
  get code(): string {
    return this.problem.code;
  }
  /** Field errors, keyed by field name. */
  fieldErrors(): Record<string, string> {
    return Object.fromEntries((this.problem.errors ?? []).map((e) => [e.field, e.message]));
  }
}

/** Returns the data, or throws ApiError. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || !result.response.ok) {
    const problem = (result.error ?? {
      code: 'INTERNAL_ERROR',
      title: 'Error',
      status: result.response.status,
      type: '',
      requestId: '',
    }) as Problem;
    throw new ApiError(problem);
  }
  return result.data as T;
}

/** A fresh key for one create action. Reuse it when retrying the same action. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/** Screen text for an error. Unknown codes fall back to a general message. */
export function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
  return i18n.t(`errors.${code}`, { defaultValue: i18n.t('errors.INTERNAL_ERROR') });
}
