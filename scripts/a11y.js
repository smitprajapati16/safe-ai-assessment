import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { clean } from '../server/clean.js';
import { createApp } from '../server/app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = JSON.parse(await readFile(path.join(root, 'data', 'service-usage.json'), 'utf8'));
const dataset = clean(raw);
const app = createApp({ rows: dataset.rows, issues: dataset.issues, clientDist: path.join(root, 'client', 'dist') });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  for (const width of [320, 360, 390, 768, 1024, 1280, 1440, 1920]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) errors.push(`console ${width}px: ${message.text()}`); });
    page.on('pageerror', (error) => errors.push(`page ${width}px: ${error.message}`));
    page.on('request', (request) => {
      if (new URL(request.url()).origin !== base) errors.push(`external request ${width}px: ${request.url()}`);
    });
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.getByRole('heading', { level: 1 }).filter({ hasText: 'Search' }).waitFor({ timeout: 10000 });
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
      title: document.title,
    }));
    assert.ok(dimensions.page <= dimensions.viewport, `Horizontal page overflow at ${width}px: ${JSON.stringify(dimensions)}`);
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    if (audit.violations.length) errors.push(`axe ${width}px: ${audit.violations.map((item) =>
      `${item.id} [${item.nodes.map((node) => node.target.join(' ')).join(', ')}]`).join('; ')}`);
    if (width === 1440) {
      await page.locator('#service-filter').click();
      await page.getByRole('option', { name: 'Search' }).click();
      await page.waitForURL((url) => url.searchParams.get('service') === 'search');
      await page.getByRole('heading', { level: 1 }).filter({ hasText: '1 of 1 service needs attention' }).waitFor();
      await page.getByRole('button', { name: 'Reset filters' }).click();
      await page.waitForURL((url) => !url.searchParams.has('service'));
      await page.getByRole('heading', { level: 1 }).filter({ hasText: '1 of 8 services need attention' }).waitFor();
      console.log('Service filter updates the URL and content; Reset filters restores the default view.');
    }
    console.log(`${width}px: rendered ${dimensions.title}; axe violations ${audit.violations.length}; no horizontal page overflow`);
    await context.close();
  }
  assert.deepEqual(errors, [], errors.join('\n'));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
console.log('Browser check passed at all eight widths with no axe violations, overflow, console warnings/errors, or external requests.');
