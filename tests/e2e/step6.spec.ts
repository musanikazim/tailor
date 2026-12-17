/**
 * Step 6 done-when: an outside test app creates an order.
 *
 * The IT admin makes an API key and a webhook on the Integrations screen. A
 * plain script, standing in for a shop website, uses only that key to add a
 * customer, save a draft and submit it. A small local server, standing in for
 * the website's webhook receiver, gets "order.submitted" and checks its
 * signature.
 *
 * The webhook part needs WEBHOOK_ALLOW_PRIVATE=true in .env.custom (test
 * machines only), because the receiver listens on a local address. The worker
 * must be able to reach it: set E2E_WEBHOOK_HOST=host.docker.internal when
 * the worker runs in Docker. Without the flag that part is skipped and noted.
 */
import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}

/** The outside app: plain HTTP calls with the API key, nothing from the web app. */
function outsideApp(request: APIRequestContext, apiKey: string) {
  return async (method: 'GET' | 'POST', url: string, data?: object) => {
    const res = await request.fetch(`/api/v1${url}`, {
      method,
      headers: { 'X-Api-Key': apiKey, 'Idempotency-Key': crypto.randomUUID() },
      data,
    });
    expect(res.ok(), `${method} ${url}: ${await res.text()}`).toBe(true);
    return res.json();
  };
}

test('an outside test app creates an order', async ({ page, request }) => {
  // The webhook receiver.
  const received: Received[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '0.0.0.0', done));
  const port = (server.address() as AddressInfo).port;
  const hookUrl = `http://${process.env.E2E_WEBHOOK_HOST ?? '127.0.0.1'}:${port}/hook-${unique('e')}`;

  try {
    await signIn(page, 'DEMO1', 'itadmin', samplePassword('DEMO1', 'itadmin'));
    await waitForShell(page);
    await page
      .getByRole('navigation', { name: 'Menu' })
      .getByRole('link', { name: 'Integrations' })
      .click();

    // 1. An API key with just the access a website needs.
    await page.getByRole('button', { name: 'New API access' }).click();
    await page.getByLabel('Name').fill(unique('Website '));
    for (const scope of ['customers:write', 'orders:write', 'measurements:read']) {
      await page.getByLabel(scope).check();
    }
    await page.getByRole('button', { name: 'Create' }).click();
    const apiKey = (await page.locator('.secret-value').innerText()).trim();
    expect(apiKey).toMatch(/^key_[0-9a-f]{16}\./);
    await page.getByRole('button', { name: 'I have stored it' }).click();
    await expect(page.locator('.secret-value')).toHaveCount(0);

    // 2. A webhook for submitted orders.
    await page.getByRole('button', { name: 'New webhook' }).click();
    await page.getByLabel('Address').fill(hookUrl);
    await page.getByLabel('order.submitted').check();
    await page.getByRole('button', { name: 'Create' }).click();
    const refused = page.locator('.tl-card .tl-alert--error');
    const shown = page.locator('.secret-value');
    await expect(shown.or(refused).first()).toBeVisible();
    let secret: string | null = null;
    if (await shown.isVisible()) {
      secret = (await shown.innerText()).trim();
      await page.getByRole('button', { name: 'I have stored it' }).click();
    } else {
      if (process.env.REQUIRE_WEBHOOK_TEST === 'true')
        throw new Error('Webhook setup failed in the required delivery test');
      test.info().annotations.push({
        type: 'skipped part',
        description: 'Webhook not checked: set WEBHOOK_ALLOW_PRIVATE=true on this test machine.',
      });
    }

    // 3. The outside app, with the key only.
    const call = outsideApp(request, apiKey);
    const branches = await call('GET', '/branches');
    const forms = await call('GET', '/forms?usable=true');
    const shirt = forms.items.find((f: { nameEn: string }) => f.nameEn === 'Shirt');
    const customer = await call('POST', '/customers', {
      name: 'Web Order Customer',
      phone: `0333 ${String(Date.now()).slice(-7)}`,
      messageConsent: false,
    });
    const draft = await call('POST', '/orders', {
      branchId: branches.items[0].id,
      customerId: customer.id,
      deliveryDate: '2027-04-01',
      lines: [
        {
          formVersionId: shirt.published.id,
          quantity: 1,
          chargePerPiece: '2500',
          values: {
            shirt_length: { value: '30', unit: 'inch' },
            shirt_chest: { value: '40', unit: 'inch' },
          },
        },
      ],
    });
    const order = await call('POST', `/orders/${draft.id}/submit`, { version: draft.version });
    expect(order.receiptNo).toBeTruthy();

    // The order is in the shop like any other, waiting for work.
    const saved = await call('GET', `/orders/${order.id}`);
    expect(saved).toMatchObject({
      receiptNo: order.receiptNo,
      status: 'in_progress',
      view: 'work',
    });

    // 4. The receiver gets order.submitted, signed with the secret.
    if (secret) {
      await expect
        .poll(() => received.find((r) => JSON.parse(r.body).data?.orderId === order.id), {
          timeout: 30_000,
        })
        .toBeTruthy();
      const hit = received.find((r) => JSON.parse(r.body).data?.orderId === order.id)!;
      const body = JSON.parse(hit.body);
      expect(body).toMatchObject({ type: 'order.submitted', apiVersion: 'v1' });
      expect(hit.headers['x-event-id']).toBe(body.id);
      const timestamp = hit.headers['x-timestamp'] as string;
      const expected = createHmac('sha256', secret)
        .update(`${timestamp}.${hit.body}`)
        .digest('hex');
      expect(hit.headers['x-signature']).toBe(`sha256=${expected}`);
      // No names, phones or amounts travel in a webhook.
      expect(hit.body).not.toContain('Web Order Customer');
      expect(hit.body).not.toContain('2500');

      // The delivery shows as delivered on the screen.
      await page.goto('/settings/integrations');
      await expect(page.getByText('Delivered').first()).toBeVisible({ timeout: 15_000 });
    }
  } finally {
    server.close();
  }
});
