import path from 'node:path';
import { defineConfig } from '@playwright/test';

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

// scripts/check-browser.mjs picks the projects to run and builds the client they load.
export default defineConfig({
  testDir: process.env.CHECK_DIR ?? '.',
  testMatch: process.env.CHECK_FILE ?? '**/*.check.ts',
  outputDir: path.join(process.env.CHECK_OUTPUT ?? '/tmp/lattice-check', 'results'),
  fullyParallel: true,
  reporter: [['list'], ['./progress.ts']],
  use: { locale: 'en-GB', screenshot: 'only-on-failure' },
  projects: (['chromium', 'webkit'] as const).flatMap((browserName) => [
    { name: `${browserName}-desktop`, use: { browserName, ...DESKTOP } },
    { name: `${browserName}-phone`, use: { browserName, ...PHONE } },
  ]),
});
