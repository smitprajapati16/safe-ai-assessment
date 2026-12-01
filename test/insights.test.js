import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { clean } from '../server/clean.js';
import { buildMatchedComparison, resolveWindows } from '../server/metrics.js';
import { buildInsight, deriveStatuses, incidentStart, p95Streak, statusCounts } from '../server/insights.js';

const DATA_PATH = fileURLToPath(new URL('../data/service-usage.json', import.meta.url));
const rows = clean(JSON.parse(await readFile(DATA_PATH, 'utf8'))).rows;
const statuses = deriveStatuses(buildMatchedComparison(rows, resolveWindows(rows)));

test('Search alone is critical; the other seven services, including steady reports, are healthy', () => {
  assert.deepEqual(statusCounts(statuses), { critical: 1, watch: 0, healthy: 7, not_enough_data: 0 });
  assert.deepEqual(statuses.filter((item) => item.status === 'critical').map((item) => item.service), ['search']);
  assert.equal(statuses.find((item) => item.service === 'reports').status, 'healthy');
});

test('small matched windows use the volume guard', () => {
  const tinyRows = [
    { date: '2026-10-01', service: 'tiny', region: 'x', requests: 1_000, errors: 20, p95_ms: 50, cost_usd: 1 },
    { date: '2026-10-08', service: 'tiny', region: 'x', requests: 1_000, errors: 40, p95_ms: 200, cost_usd: 1 },
  ];
  const windows = { length: 7, comparisonAvailable: true,
    current: { from: '2026-10-08', to: '2026-10-08' },
    previous: { from: '2026-10-01', to: '2026-10-01' } };
  assert.equal(deriveStatuses(buildMatchedComparison(tinyRows, windows))[0].status, 'not_enough_data');
});

test('Search streak and baseline incident start match the supplied fixtures', () => {
  assert.deepEqual(p95Streak(rows, 'search', '2026-10-30'), {
    days: 5, from: '2026-10-25', to: '2026-10-30',
  });
  assert.equal(incidentStart(rows, 'search', '2026-10-30'), '2026-10-21');
});

test('insight text includes comparison evidence and a concrete next step', () => {
  const insight = buildInsight(rows, statuses, '2026-10-30');
  assert.equal(insight.service, 'search');
  assert.match(insight.evidence, /0\.84% to 2\.70% \(3\.2x\)/);
  assert.match(insight.evidence, /331 to 1,059 ms \(3\.2x\)/);
  assert.match(insight.evidence, /5 consecutive days/);
  assert.match(insight.next_step, /deploy history for Search around Oct 21, 2026/);
});
