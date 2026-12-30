import { defineConfig } from '@playwright/test';

// End-to-end tests drive a real browser against the real built website and a real running API.
//   1. build the API (apps/api) and start it with its environment (database, Redis, secrets)
//   2. build the website with VITE_API_URL pointing at that API
//   3. npx playwright install chromium   (once)   then   npx playwright test
// E2E_CHROMIUM_PATH / E2E_CHROMIUM_ARGS let a machine without Playwright's own browser use another Chromium.
const chromiumArgs: string[] = process.env.E2E_CHROMIUM_ARGS ? JSON.parse(process.env.E2E_CHROMIUM_ARGS) : [];

export default defineConfig({
  testDir: './e2e',
  // The tests share one database and one API rate limiter, so they run one after another.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH || undefined, args: chromiumArgs },
  },
  webServer: {
    command: 'npx vite preview --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
