import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { runProfilesBrowserTests } from './profiles-api-browser-runner.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sourcePath = process.env.PROFILES_EMBED_FILE || resolve(dirname(fileURLToPath(import.meta.url)), 'profiles-live-api.html');

test('Public Profiles browser fixture regressions', async () => {
  const source = readFileSync(sourcePath, 'utf8');
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (existsSync('/usr/lib/chromium/chromium') ? '/usr/lib/chromium/chromium' : undefined);
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  try {
    const result = await runProfilesBrowserTests(browser, source);
    assert.equal(result.failed, 0, JSON.stringify(result, null, 2));
    assert.equal(result.passed, 8, JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
});
