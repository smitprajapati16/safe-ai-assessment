import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { clean } from '../server/clean.js';
import { createApp } from '../server/app.js';

const DATA_PATH = fileURLToPath(new URL('../data/service-usage.json', import.meta.url));
const dataset = clean(JSON.parse(await readFile(DATA_PATH, 'utf8')));
const app = createApp({ rows: dataset.rows, issues: dataset.issues });
const server = createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

async function get(pathname) {
  const response = await fetch(`${base}${pathname}`);
  return { response, body: await response.json() };
}

test('read-only endpoints return services, metadata, summary fixture and series', async () => {
  const { response, body } = await get('/api/v1/summary');
  assert.equal(response.status, 200);
  assert.equal(body.meta.as_of, '2026-10-30');
  assert.equal(body.meta.as_of, '2026-10-30');
  assert.equal(body.summary.service_counts.critical, 1);
  assert.equal(body.summary.service_counts.watch, 0);
  assert.equal(body.summary.service_counts.healthy, 7);
  assert.equal(body.summary.matched.requests.current, 9_891_400);
  assert.ok(Math.abs(body.summary.matched.spend.relative * 100 - 1.5) < 0.1);
  assert.ok(Math.abs(body.summary.excluding_critical_error_rate.previous * 100 - 0.25) < 0.02);
  assert.ok(Math.abs(body.summary.excluding_critical_error_rate.current * 100 - 0.23) < 0.02);
  assert.equal(body.summary.thresholds.critical.p95Ratio, 2);
  assert.match(body.summary.headline, /1 of 8 services need attention: Search/);
  assert.equal(body.meta.excluded.length, 1);
  assert.match(body.meta.excluded[0].message, /web-gateway 2026-10-19 \/ 2026-10-26 incomplete/);

  const serviceResult = await get('/api/v1/services');
  assert.deepEqual(serviceResult.body.services, ['auth-api', 'ledger', 'media-resize', 'notifications', 'payments-api', 'reports', 'search', 'web-gateway']);
  const series = await get('/api/v1/series?service=search&metric=p95_ms');
  assert.equal(series.body.points.at(-1).value, 1389);
  const quality = await get('/api/v1/data-quality');
  assert.equal(quality.body.issues.find((item) => item.type === 'missing_p95').count, 2);
  assert.equal((await get('/healthz')).body.ok, true);
});

test('unknown service, invalid date, reversed range and invalid metric use the error shape', async () => {
  for (const path of [
    '/api/v1/summary?service=other',
    '/api/v1/summary?from=2026-02-30',
    '/api/v1/summary?from=2026-10-20&to=2026-10-10',
    '/api/v1/series?metric=unknown',
  ]) {
    const { response, body } = await get(path);
    assert.equal(response.status, 400);
    assert.equal(body.meta.as_of, '2026-10-30');
    assert.equal(typeof body.error.code, 'string');
    assert.equal(typeof body.error.message, 'string');
  }
});

test('out-of-range dates clamp and report the adjustment in metadata', async () => {
  const { response, body } = await get('/api/v1/summary?from=2026-09-01&to=2026-11-01');
  assert.equal(response.status, 200);
  assert.deepEqual(body.meta.window.current, { from: '2026-10-01', to: '2026-10-30' });
  assert.deepEqual(body.meta.clamped, { from: true, to: true });
});

test('single-day ranges keep observed service values and say comparisons are unavailable', async () => {
  const { body } = await get('/api/v1/summary?from=2026-10-30&to=2026-10-30');
  assert.equal(body.summary.matched, null);
  assert.equal(body.summary.per_service.length, 8);
  assert.ok(body.summary.per_service.every((item) => item.status === 'not_enough_data' && item.current.requests > 0));
});

test('series marks the missing gateway day as a gap', async () => {
  const { body } = await get('/api/v1/series?from=2026-10-17&to=2026-10-23&metric=requests');
  assert.equal(body.points.find((point) => point.date === '2026-10-19').value, null);
});

test('all-service p95 is rejected instead of aggregating latency across services', async () => {
  const { response, body } = await get('/api/v1/series?metric=p95_ms');
  assert.equal(response.status, 400);
  assert.equal(body.error.code, 'service_required');
});

test('unknown routes remain read-only and return metadata', async () => {
  const { response, body } = await get('/api/v1/missing');
  assert.equal(response.status, 404);
  assert.equal(body.meta.as_of, '2026-10-30');
});
