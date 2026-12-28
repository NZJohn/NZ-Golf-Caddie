import { existsSync } from 'node:fs';
import { chromium, defineConfig, devices } from '@playwright/test';
import { BASE, PORT } from './e2e/site.ts';
// TEMPORARY: updates from a version that has rounds, to see that they are kept.
process.env.LIVE_COMMIT ??= 'da5f74373bdbef02a3126e3ab565be5628432ef0';

// Normally Playwright uses the Chromium that `npx playwright install chromium` downloaded. Some
// build machines come with one already, which only matters if the versions differ.
const PREINSTALLED = '/opt/pw-browsers/chromium';
const executablePath = !existsSync(chromium.executablePath()) && existsSync(PREINSTALLED) ? PREINSTALLED : undefined;

/**
 * Both phones run on Chromium. The iPhone project has an iPhone's screen size, touch and browser
 * name, so it checks the layout and the app's iPhone wording. It is NOT Safari: nothing here
 * proves that the app works in real Safari. That needs a real iPhone.
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: `http://localhost:${PORT}${BASE}`,
    browserName: 'chromium',
    launchOptions: { executablePath },
    locale: 'en-NZ',
    timezoneId: 'Pacific/Auckland',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'pixel', use: { ...devices['Pixel 7'], browserName: 'chromium' } },
    { name: 'iphone-size', use: { ...devices['iPhone 14'], browserName: 'chromium' } },
  ],
  webServer: {
    // Builds, then serves. Works in PowerShell, cmd and bash. Its own folder and port, so it never clashes with `npm run dev` or `npm run preview`.
    command: 'npx tsx e2e/server.ts',
    url: `http://localhost:${PORT}${BASE}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
