import { defineConfig } from '@playwright/test';

/**
 * Browser tests against a running stack (`docker compose up`).
 * E2E_BASE_URL     where the web app is served (default http://localhost:8080)
 * CHROMIUM_PATH    use an already installed Chromium instead of Playwright's own
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    viewport: { width: 1280, height: 800 },
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
});
