import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { clean } from '../server/clean.js';
import { addDays, aggregateWindow, buildMatchedComparison, buildSeries, resolveWindows } from '../server/metrics.js';

const DATA_PATH = fileURLToPath(new URL('../data/service-usage.json', import.meta.url));
const rows = clean(JSON.parse(await readFile(DATA_PATH, 'utf8'))).rows;
const windows = resolveWindows(rows);
const comparison = buildMatchedComparison(rows, windows);

test('default windows are Oct 24-30 against Oct 17-23 and exclude the incomplete gateway pair', () => {
  assert.deepEqual(windows.current, { from: '2026-10-24', to: '2026-10-30' });
  assert.deepEqual(windows.previous, { from: '2026-10-17', to: '2026-10-23' });
  assert.equal(comparison.pairs.length, 55);
  assert.deepEqual(comparison.excluded, [{ service: 'web-gateway', current_date: '2026-10-26', previous_date: '2026-10-19', reason: 'missing_previous' }]);
  assert.ok(Math.abs(comparison.totals.requests.relative * 100) < 0.1);
  assert.ok(Math.abs(comparison.totals.spend.relative * 100 - 1.5) < 0.1);
});

test('money totals preserve cent precision without floating-point tails', () => {
  assert.equal(aggregateWindow(rows).spend, 16_713.25);
});

test('fixture error rates use sum(errors)/sum(requests), with the expected week-over-week change', () => {
  assert.ok(Math.abs(comparison.totals.error_rate.previous * 100 - 0.35) < 0.01);
  assert.ok(Math.abs(comparison.totals.error_rate.current * 100 - 0.63) < 0.01);
  assert.ok(Math.abs((comparison.totals.error_rate.current - comparison.totals.error_rate.previous) * 100 - 0.28) < 0.01);
});

test('Search matched metrics match the incident fixture; other services improve', () => {
  const search = comparison.services.find((item) => item.service === 'search');
  assert.ok(Math.abs(search.previous.p95_ms - 331) < 1);
  assert.ok(Math.abs(search.current.p95_ms - 1059) < 1);
  assert.ok(Math.abs(search.previous.error_rate * 100 - 0.84) < 0.02);
  assert.ok(Math.abs(search.current.error_rate * 100 - 2.70) < 0.02);
  const other = comparison.services.filter((item) => item.service !== 'search');
  const requests = (side) => other.reduce((total, item) => total + item[side].errors, 0)
    / other.reduce((total, item) => total + item[side].requests, 0) * 100;
  assert.ok(Math.abs(requests('previous') - 0.25) < 0.02);
  assert.ok(Math.abs(requests('current') - 0.23) < 0.02);
});

test('matched pairing uses equal custom windows and hides single-day comparisons', () => {
  const custom = resolveWindows(rows, { from: '2026-10-24', to: '2026-10-27' });
  assert.deepEqual(custom.previous, { from: '2026-10-20', to: '2026-10-23' });
  const oneDay = resolveWindows(rows, { from: '2026-10-30', to: '2026-10-30' });
  assert.equal(buildMatchedComparison(rows, oneDay).available, false);
});

test('series keeps missing service-days as explicit gaps; date addition is UTC-safe', () => {
  const points = buildSeries(rows, windows, { metric: 'requests' });
  assert.equal(points.length, 7);
  assert.ok(points.every((point) => !point.gap));
  const issueDay = resolveWindows(rows, { from: '2026-10-19', to: '2026-10-19' });
  const gateway = buildSeries(rows, issueDay, { service: 'web-gateway', metric: 'requests' });
  assert.equal(gateway[0].value, null);
  const allServices = buildSeries(rows, issueDay, { metric: 'requests' });
  assert.equal(allServices[0].value, null);
  assert.equal(addDays('2026-10-24', -7), '2026-10-17');
});

test('a zero-request window yields a null rate instead of NaN', () => {
  const zeroRows = [
    { date: '2026-10-01', service: 'tiny', region: 'x', requests: 0, errors: 0, p95_ms: null, cost_usd: 0 },
    { date: '2026-10-03', service: 'tiny', region: 'x', requests: 0, errors: 0, p95_ms: null, cost_usd: 0 },
  ];
  const oneDayWindows = { length: 1, comparisonAvailable: true,
    current: { from: '2026-10-03', to: '2026-10-03' },
    previous: { from: '2026-10-01', to: '2026-10-01' } };
  const result = buildMatchedComparison(zeroRows, oneDayWindows);
  assert.equal(result.services[0].current.error_rate, null);
  assert.equal(Number.isNaN(result.services[0].current.error_rate), false);
});

test('single-day ranges keep observed values but mark comparisons unavailable', () => {
  const oneDay = resolveWindows(rows, { from: '2026-10-30', to: '2026-10-30' });
  const result = buildMatchedComparison(rows, oneDay);
  assert.equal(result.available, false);
  assert.equal(result.services.length, 8);
  assert.ok(result.services.every((item) => !item.enough_data && item.current.requests > 0));
  assert.ok(result.services.every((item) => item.previous.requests === null));
});
