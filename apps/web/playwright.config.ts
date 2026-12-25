import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against a full local stack: web (3000), API (4000),
 * worker, Postgres and Redis, seeded with `pnpm db:seed:demo`.
 * See docs/TESTING.md.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'off',
    screenshot: 'only-on-failure',
    // Use a preinstalled Chromium when the pinned Playwright version has no bundled browser.
    // A fake microphone (a steady tone) and camera (a moving picture) let the recorders be tested without hardware.
    launchOptions: {
      ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
    permissions: ['microphone', 'camera'],
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
});
