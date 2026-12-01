import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { clean } from '../server/clean.js';

const DATA_PATH = fileURLToPath(new URL('../data/service-usage.json', import.meta.url));
const input = JSON.parse(await readFile(DATA_PATH, 'utf8'));

function shuffled(rows) {
  return [...rows].sort((a, b) => JSON.stringify(b).localeCompare(JSON.stringify(a)));
}

test('fixture cleaning is deterministic, order-independent, and preserves reference totals', () => {
  const first = clean(input);
  const second = clean(shuffled(input));
  assert.deepEqual(first, second);
  assert.equal(first.rows.length, 239);
  assert.equal(first.rows.reduce((sum, row) => sum + row.requests, 0), 44_229_319);
  const cost = first.rows.reduce((sum, row) => sum + (row.cost_usd >= 0 ? row.cost_usd : 0), 0);
  assert.equal(Number(cost.toFixed(2)), 16_713.25);
  assert.deepEqual(first.issues.map(({ type, count }) => [type, count]), [
    ['exact_duplicate', 1], ['label_collision', 1], ['missing_day', 1], ['missing_p95', 2], ['negative_cost', 1],
  ]);
  assert.equal(first.rows.some((row) => row.date === '2026-10-19' && row.service === 'Payments-API'), false);
  assert.equal(first.rows.some((row) => row.date === '2026-10-19' && row.service === 'payments-api'), true);
  assert.equal(first.issues.find((item) => item.type === 'missing_day').affected[0].service, 'web-gateway');
});

test('exact duplicates count once and colliding labels quarantine deterministically', () => {
  const lower = { date: '2026-10-01', service: 'payments-api', region: 'x', requests: 10, errors: 1, p95_ms: 50, cost_usd: 1 };
  const upper = { ...lower, service: 'Payments-API', requests: 20 };
  const { rows, issues } = clean([upper, lower, { ...lower }]);
  assert.deepEqual(rows, [lower]);
  assert.equal(issues.find((item) => item.type === 'exact_duplicate').count, 1);
  assert.equal(issues.find((item) => item.type === 'label_collision').affected[0].service, 'Payments-API');
});

test('null latency and negative cost stay visible but are omitted from only those metrics', () => {
  const row = { date: '2026-10-01', service: 'search', region: 'x', requests: 12, errors: 2, p95_ms: null, cost_usd: -4 };
  const { rows, issues } = clean([row]);
  assert.deepEqual(rows, [row]);
  assert.equal(issues.find((item) => item.type === 'missing_p95').count, 1);
  assert.equal(issues.find((item) => item.type === 'negative_cost').count, 1);
});

test('malformed rows are reported and excluded without mutating input', () => {
  const malformed = { date: '2026-13-40', service: 'x', region: 'x', requests: -1, errors: 0, p95_ms: 1, cost_usd: 1 };
  const before = structuredClone(malformed);
  const { rows, issues } = clean([malformed]);
  assert.deepEqual(rows, []);
  assert.equal(issues[0].type, 'invalid_row');
  assert.deepEqual(malformed, before);
});
