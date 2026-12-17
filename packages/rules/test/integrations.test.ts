import { describe, expect, it } from 'vitest';
import {
  API_SCOPES,
  WEBHOOK_EVENTS,
  WEBHOOK_RETRY_MINUTES,
  permissionsForScopes,
  scopesForPermissions,
  webhookData,
  webhookEventFor,
} from '../src/integrations.js';
import { PERMISSIONS } from '../src/permissions.js';

describe('API scopes (API-3)', () => {
  it('maps each scope to existing permissions', () => {
    const known = new Set(PERMISSIONS.map((p) => p.key));
    for (const scope of API_SCOPES) {
      for (const key of permissionsForScopes([scope])) expect(known.has(key), key).toBe(true);
    }
  });

  it('gives amounts only with payments:read', () => {
    expect(permissionsForScopes(['orders:read', 'orders:write']).has('payments.view')).toBe(false);
    expect(permissionsForScopes(['payments:write']).has('payments.view')).toBe(false);
    expect(permissionsForScopes(['payments:read']).has('payments.view')).toBe(true);
  });

  it('ignores unknown scopes', () => {
    expect([...permissionsForScopes(['users:write'])]).toEqual([]);
  });

  it('never gives access, role or API client management', () => {
    const all = permissionsForScopes([...API_SCOPES]);
    for (const key of ['users.manage', 'roles.manage', 'settings.manage', 'audit.view'] as const)
      expect(all.has(key), key).toBe(false);
  });
});

describe('webhook events (API-5)', () => {
  it('maps business events to the published event names', () => {
    expect(webhookEventFor('order.submitted', {})).toBe('order.submitted');
    expect(webhookEventFor('order.status_changed', { to: 'closed' })).toBe('order.closed');
    expect(webhookEventFor('order.status_changed', { to: 'cancelled' })).toBe('order.cancelled');
    expect(webhookEventFor('order.status_changed', { to: 'ready' })).toBeNull();
    expect(webhookEventFor('piece.status_changed', { to: 'stitched' })).toBe('piece.stitched');
    expect(webhookEventFor('piece.status_changed', { to: 'alteration_required' })).toBe(
      'piece.alteration_requested',
    );
    expect(webhookEventFor('piece.ready', {})).toBe('piece.ready');
    expect(webhookEventFor('payment.received', {})).toBe('payment.received');
    expect(webhookEventFor('customer.created', {})).toBe('customer.created');
    expect(webhookEventFor('order.draft_created', {})).toBeNull();
  });

  it('every mapped name is a published event', () => {
    const published = new Set<string>(WEBHOOK_EVENTS);
    for (const [type, payload] of [
      ['order.status_changed', { to: 'closed' }],
      ['piece.status_changed', { to: 'stitched' }],
      ['piece.delivered', {}],
    ] as const) {
      expect(published.has(webhookEventFor(type, payload)!)).toBe(true);
    }
  });

  it('carries record IDs, never personal or money details', () => {
    expect(
      webhookData({
        orderId: 'o1',
        pieceId: 'p1',
        amount: '1500.00',
        receiptNo: 'MB/001',
        assignees: ['u1'],
        name: 'Ali',
        revision: 2,
      }),
    ).toEqual({ orderId: 'o1', pieceId: 'p1', receiptNo: 'MB/001', revision: 2 });
  });

  it('retries for about 24 hours', () => {
    const total = WEBHOOK_RETRY_MINUTES.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(22 * 60);
    expect(total).toBeLessThanOrEqual(24 * 60);
  });
});

describe('scopesForPermissions', () => {
  it('lists every scope that grants one of the permissions', () => {
    expect(scopesForPermissions(['payments.record'])).toEqual(['payments:write']);
    expect(scopesForPermissions(['orders.view'])).toEqual(['orders:read', 'orders:write']);
    expect(scopesForPermissions(['users.manage'])).toEqual([]);
  });
});
