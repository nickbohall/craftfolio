import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Browsers live here on Nick's PC; elsewhere Playwright uses its own default.
const browsers = 'G:\\programming\\tools\\ms-playwright';
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(browsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;

const port = Number(process.env.E2E_PORT ?? 4810);

// Browser tests of the real app screens against the local backend in e2e/server.ts.
export default defineConfig({
  testDir: process.env.E2E_TESTS ?? './e2e/tests',
  timeout: 30_000,
  fullyParallel: true,
  workers: 6,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: { command: 'npm run e2e:serve', url: `http://localhost:${port}/test/health`, reuseExistingServer: true, timeout: 30_000 },
});
