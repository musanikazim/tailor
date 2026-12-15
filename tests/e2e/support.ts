import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

/**
 * Reads a password from sample-credentials.txt, which the seed writes to the
 * repository root. The file is git-ignored and its passwords are random.
 */
export function samplePassword(shopCode: string, username: string): string {
  const file =
    process.env.SAMPLE_CREDENTIALS_FILE ?? new URL('../../sample-credentials.txt', import.meta.url);
  const text = readFileSync(file, 'utf8');
  const section = text
    .split(/\n(?=Shop code )/)
    .find((s) => s.startsWith(`Shop code ${shopCode} `));
  const line = section?.split('\n').find((l) => l.trim().startsWith(`${username} `));
  if (!line) throw new Error(`No sample password for ${shopCode}/${username}. Run the seed first.`);
  return line.trim().split(/\s+/)[1]!;
}

/** Signs in through the sign-in page and waits for the app shell. */
export async function signIn(page: Page, shopCode: string, username: string, password: string) {
  await page.goto('/');
  await page.waitForURL(/sign-in\?interaction=/);
  await page.getByLabel('Shop code').fill(shopCode);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Waits for the app shell and switches to English, whatever the user chose last time. */
export async function waitForShell(page: Page) {
  await expect(page.locator('.shell')).toBeVisible();
  const english = page.getByRole('button', { name: 'English' });
  if (await english.isVisible()) {
    await english.click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  }
}

export const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}`;
