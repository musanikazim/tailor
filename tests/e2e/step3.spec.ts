/**
 * Step 3 done-when: three shirts are ordered and printed on A5.
 * Acceptance tests 1 and 2 through the screens, with the sample shop DEMO1:
 * the counter takes the order, the receipt and the tailor slip print, and the
 * worker makes the A5 PDF.
 */
import { expect, test } from '@playwright/test';
import { samplePassword, signIn, unique, waitForShell } from './support';

test('three shirts are ordered and printed on A5', async ({ page }) => {
  const phone = `0345${Date.now().toString().slice(-7)}`;
  const name = unique('Ahmed ');

  // Keep the sign-in token the app sends, to ask the API for the PDF later.
  let token = '';
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth && r.url().includes('/api/v1/')) token = auth;
  });

  // Exercise a counter session whose branch assignment arrives mid-order.
  const profile = '**/api/v1/me';
  await page.route(profile, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), branches: [], allBranches: false },
    });
  });
  await signIn(page, 'DEMO1', 'counter1', samplePassword('DEMO1', 'counter1'));
  await waitForShell(page);
  await page.locator('.shell__nav').getByRole('link', { name: 'New order' }).click();

  // A new customer, picked straight into the order.
  await page.getByRole('button', { name: 'New customer' }).click();
  await page.getByLabel('Phone').fill(phone);
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(name)).toBeVisible();

  // Three shirts at 1,500 each.
  await page.getByLabel('Garment').selectOption({ label: 'Shirt' });
  await page.getByLabel('Quantity').fill('3');
  await page.getByLabel('Charge per piece').fill('1500');
  await page.getByLabel('Length *').fill('29½');
  await page.getByLabel('Length *').press('Enter');
  // Enter moves to the next measurement.
  await expect(page.getByLabel('Shoulder')).toBeFocused();
  await page.getByLabel('Chest').fill('42');
  const diagram = page.locator('.garment-preview');
  await expect(diagram).toContainText('29½');
  await expect(diagram).toContainText('42');
  await diagram.getByRole('combobox').selectOption('pants');
  await expect(diagram.locator('svg')).toHaveAttribute('data-shape', 'pants');
  await diagram.getByRole('combobox').selectOption('shirt');
  await diagram.getByRole('button', { name: 'Photo preview' }).click();
  const preview = page.getByRole('dialog', { name: 'Photo preview' });
  const picture = { name: 'sample.png', mimeType: 'image/png', buffer: await page.screenshot() };
  const uploads: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/v1/files')) uploads.push(r.url());
  });
  await preview.getByLabel('Customer photo').setInputFiles(picture);
  await preview.getByLabel('Fabric sample').setInputFiles(picture);
  await expect(preview.locator('img')).toHaveAttribute('src', /^blob:/);
  await expect(preview.locator('image')).toHaveAttribute('href', /^blob:/);
  await preview.getByRole('button', { name: 'Remove photos' }).click();
  await expect(preview.locator('img,image')).toHaveCount(0);
  await preview.getByRole('button', { name: 'Close preview' }).click();
  expect(uploads).toEqual([]);
  await page.getByLabel('Instructions').fill('Double stitch on shoulders');
  await page.getByLabel('Trial date').fill('2027-01-10');
  await page.getByLabel('Delivery date *').fill('2027-01-15');

  // Discount 500 and advance 1,000: the preview shows 4,000 total.
  await page.getByLabel('Discount').fill('500');
  await page.getByLabel('Advance').fill('5000.25');
  await expect(page.locator('.cash-change')).toContainText('Change to return 1000.25');
  await expect(page.locator('.cash-change')).toContainText('Applied to invoice 4000.00');
  await page.getByLabel('Advance').fill('1000');
  await expect(page.locator('.cash-change')).toHaveCount(0);
  await expect(page.locator('.totals')).toContainText('4000.00');
  await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeDisabled();
  await page.unroute(profile);
  await page.getByRole('button', { name: 'Refresh branches' }).click();
  await expect(page.locator('.shell__branch select')).toBeVisible();
  await expect(page.getByLabel('Quantity')).toHaveValue('3');
  await page.getByRole('button', { name: 'Submit' }).click();

  // Submitted: a receipt number, 3,000 outstanding and three pieces.
  await expect(page.getByText(/Order submitted\. Receipt number MB\/\d{3}\./)).toBeVisible();
  const receiptNo = /MB\/\d{3}/.exec((await page.locator('h1').textContent())!)![0];
  const payment = page.locator('.tl-card', { hasText: 'Payments' });
  await expect(payment.locator('tr.is-strong')).toContainText('3,000.00');
  await expect(payment).toContainText('4,000.00');
  for (const n of [1, 2, 3]) {
    await expect(page.locator('.piece-row', { hasText: `${n} of 3` })).toContainText('Available');
  }
  const orderUrl = page.url().split('?')[0]!;

  // Customer receipt: amounts and no measurements (RCP-1).
  await page.getByRole('link', { name: 'Customer receipt' }).click();
  const sheet = page.locator('.print-sheet');
  await expect(sheet).toContainText(receiptNo);
  await expect(sheet).toContainText('4,000.00');
  await expect(sheet).toContainText('3,000.00');
  await expect(sheet).not.toContainText('29½');
  await expect(sheet.locator('svg')).toBeVisible();

  // Printing is recorded; the second print is marked COPY (RCP-5).
  // Replace the print dialog with a marker; a string keeps the DOM types out of this file.
  await page.evaluate("window.print = () => document.body.setAttribute('data-printed', 'yes')");
  await page.getByRole('button', { name: 'Print' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');
  await expect(sheet).not.toContainText('COPY');
  await page.getByRole('button', { name: 'Print' }).click();
  await expect(sheet).toContainText('COPY');

  // The printed page is A5 portrait.
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  await page.emulateMedia({ media: 'screen' });
  await sheet.screenshot({ path: 'test-results/customer-receipt.png' });

  // Tailor slip: every measurement and no amount (RCP-2), also in Urdu.
  await page.goto(`${orderUrl}/print/tailor`);
  await expect(sheet).toContainText('Length');
  await expect(sheet).toContainText('29½');
  await expect(sheet).toContainText('Double stitch on shoulders');
  await expect(sheet).not.toContainText('1,500');
  await expect(sheet).not.toContainText('4,000');
  await page.getByLabel('Receipt language').selectOption('ur');
  await expect(sheet).toContainText('درزی کی پرچی');
  await sheet.screenshot({ path: 'test-results/tailor-slip-ur.png' });

  // The worker makes the A5 PDF of the customer receipt (RCP-3).
  const orderId = orderUrl.split('/').pop()!;
  const res = await page.request.get(`/api/v1/orders/${orderId}/receipts/customer?lang=en`, {
    headers: { Authorization: token, Accept: 'application/pdf' },
  });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/pdf');
  const body = await res.body();
  expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  const box = /\/MediaBox \[([\d. ]+)\]/
    .exec(body.toString('latin1'))![1]!
    .trim()
    .split(/\s+/)
    .map(Number);
  expect([Math.round(box[2]!), Math.round(box[3]!)]).toEqual([420, 595]);
});
