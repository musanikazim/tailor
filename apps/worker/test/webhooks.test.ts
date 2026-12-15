import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signWebhook } from '../src/webhooks.js';

describe('webhook signature', () => {
  it('is HMAC-SHA256 of "<timestamp>.<body>" in hex, as the integration guide shows', () => {
    const body = '{"id":"1","type":"order.submitted"}';
    const expected = createHmac('sha256', 'whsec_test').update(`1700000000.${body}`).digest('hex');
    expect(signWebhook('whsec_test', 1700000000, body)).toBe(`sha256=${expected}`);
  });

  it('changes when the body or the time changes', () => {
    const a = signWebhook('s', 1, '{}');
    expect(signWebhook('s', 2, '{}')).not.toBe(a);
    expect(signWebhook('s', 1, '{ }')).not.toBe(a);
  });
});
