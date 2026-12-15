/**
 * Outside systems (Proposal "Authorization and API permissions" and
 * "Webhooks"): the scopes an API client can be given, the permissions each
 * scope stands for, and the webhook events and their retry timetable.
 */
import type { PermissionKey } from './permissions.js';

export const API_SCOPES = [
  'customers:read',
  'customers:write',
  'orders:read',
  'orders:write',
  'measurements:read',
  'workflow:write',
  'payments:read',
  'payments:write',
  'forms:read',
  'forms:write',
  'reports:read',
  'webhooks:manage',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

/**
 * What each scope allows, as the same permissions staff hold, so every route
 * checks one list. `measurements:read` has no permission of its own: without
 * it, measurement values come back empty (see the API's measurement filter).
 * `webhooks:manage` opens the webhook routes only; managing API clients is
 * for staff alone.
 */
const SCOPE_PERMISSIONS: Record<ApiScope, PermissionKey[]> = {
  'customers:read': ['customers.view'],
  'customers:write': ['customers.view', 'customers.create', 'customers.edit'],
  'orders:read': ['orders.view', 'forms.view'],
  'orders:write': [
    'orders.view',
    'orders.create',
    'orders.submit',
    'orders.edit.details',
    'forms.view',
  ],
  'measurements:read': [],
  'workflow:write': ['work.view_all', 'work.update_status'],
  'payments:read': ['payments.view'],
  'payments:write': ['payments.view', 'payments.record'],
  'forms:read': ['forms.view'],
  'forms:write': ['forms.view', 'forms.manage'],
  'reports:read': ['reports.view', 'dashboard.view'],
  'webhooks:manage': ['integrations.manage'],
};

export function isApiScope(value: string): value is ApiScope {
  return (API_SCOPES as readonly string[]).includes(value);
}

export function permissionsForScopes(scopes: readonly string[]): Set<PermissionKey> {
  return new Set(scopes.filter(isApiScope).flatMap((s) => SCOPE_PERMISSIONS[s]));
}

/**
 * The scopes that open a route needing any one of these permissions. Used to
 * show the needed scopes in the API documentation.
 */
export function scopesForPermissions(permissions: readonly string[]): ApiScope[] {
  return API_SCOPES.filter((scope) =>
    SCOPE_PERMISSIONS[scope].some((p) => permissions.includes(p)),
  );
}

/** Published webhook events (Proposal "Webhooks"). */
export const WEBHOOK_EVENTS = [
  'customer.created',
  'customer.updated',
  'order.submitted',
  'order.revised',
  'order.cancelled',
  'order.deleted',
  'order.closed',
  'piece.assigned',
  'piece.stitched',
  'piece.alteration_requested',
  'piece.ready',
  'piece.delivered',
  'piece.cancelled',
  'payment.received',
  'payment.refunded',
  'payment.reversed',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const SAME_NAME = new Set<string>(WEBHOOK_EVENTS);

/** The webhook event for a business event in the outbox, if it is published. */
export function webhookEventFor(
  type: string,
  payload: Record<string, unknown>,
): WebhookEvent | null {
  if (type === 'order.status_changed') {
    if (payload.to === 'closed') return 'order.closed';
    if (payload.to === 'cancelled') return 'order.cancelled';
    return null;
  }
  if (type === 'piece.status_changed') {
    if (payload.to === 'stitched') return 'piece.stitched';
    if (payload.to === 'alteration_required') return 'piece.alteration_requested';
    return null;
  }
  return SAME_NAME.has(type) ? (type as WebhookEvent) : null;
}

/**
 * What a webhook carries: record IDs and a few plain facts, never names,
 * phone numbers or amounts. The receiver fetches what its scopes allow.
 */
export function webhookData(payload: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    const isId = /Id$/.test(key) && (typeof value === 'string' || value === null);
    const isFact = ['receiptNo', 'revision', 'from', 'to'].includes(key);
    if (isId || isFact) kept[key] = value;
  }
  return kept;
}

/**
 * Waits between webhook attempts: 1, 5 and 30 minutes, then 2, 6 and 15
 * hours (TSD "Webhooks"). After the last one the delivery waits in the
 * failed list for a manual replay.
 */
export const WEBHOOK_RETRY_MINUTES = [1, 5, 30, 120, 360, 900] as const;

/** A delivery attempt is given up after this many seconds (TSD). */
export const WEBHOOK_TIMEOUT_SECONDS = 10;
