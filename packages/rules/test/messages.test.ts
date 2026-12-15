import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEMPLATES,
  MESSAGE_EVENTS,
  messageEventFor,
  renderTemplate,
  templateProblems,
} from '../src/messages.js';

describe('message templates (MSG-2, MSG-3)', () => {
  it('fills in known placeholders', () => {
    expect(
      renderTemplate('Dear {customer}, order {receipt} is ready.', {
        customer: 'Ali',
        receipt: 'MB/001',
      }),
    ).toBe('Dear Ali, order MB/001 is ready.');
  });

  it('leaves an empty value blank and keeps text without placeholders', () => {
    expect(renderTemplate('{shop}: {balance}', { shop: 'Moon', balance: '' })).toBe('Moon: ');
    expect(renderTemplate('Thank you', {})).toBe('Thank you');
  });

  it('reports unknown placeholders so a mistyped one is refused on save', () => {
    expect(templateProblems('Hi {customer} {recipt}')).toEqual(['recipt']);
    expect(templateProblems('Hi {customer}')).toEqual([]);
  });

  it('has a default wording for every event in English and Urdu', () => {
    for (const event of MESSAGE_EVENTS) {
      expect(DEFAULT_TEMPLATES[event].en.length, event).toBeGreaterThan(0);
      expect(DEFAULT_TEMPLATES[event].ur.length, event).toBeGreaterThan(0);
      expect(templateProblems(DEFAULT_TEMPLATES[event].en)).toEqual([]);
      expect(templateProblems(DEFAULT_TEMPLATES[event].ur)).toEqual([]);
    }
  });
});

describe('which business events send a message', () => {
  it('maps submit and payment', () => {
    expect(messageEventFor('order.submitted', {})).toBe('order_submitted');
    expect(messageEventFor('payment.received', {})).toBe('payment_received');
  });

  it('sends "ready" and "cancelled" when the whole order reaches that status', () => {
    expect(messageEventFor('order.status_changed', { from: 'in_progress', to: 'ready' })).toBe(
      'ready',
    );
    expect(messageEventFor('order.status_changed', { from: 'in_progress', to: 'cancelled' })).toBe(
      'order_cancelled',
    );
    expect(messageEventFor('order.status_changed', { from: 'ready', to: 'closed' })).toBeNull();
  });

  it('sends "date changed" only when an edit moved a date', () => {
    expect(messageEventFor('order.revised', { datesChanged: true })).toBe('date_changed');
    expect(messageEventFor('order.revised', { datesChanged: false })).toBeNull();
  });

  it('ignores events customers do not hear about', () => {
    expect(messageEventFor('piece.assigned', {})).toBeNull();
    expect(messageEventFor('payment.refunded', {})).toBeNull();
  });
});
