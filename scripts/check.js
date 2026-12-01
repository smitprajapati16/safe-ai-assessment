import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { clean } from '../server/clean.js';
import { resolveWindows, buildMatchedComparison } from '../server/metrics.js';
import { deriveStatuses, statusCounts } from '../server/insights.js';

const dataPath = fileURLToPath(new URL('../data/service-usage.json', import.meta.url));
const { rows } = clean(JSON.parse(await readFile(dataPath, 'utf8')));
assert.equal(rows.length, 239);
assert.equal(rows.reduce((sum, row) => sum + row.requests, 0), 44_229_319);
assert.equal(Number(rows.reduce((sum, row) => sum + Math.max(0, row.cost_usd), 0).toFixed(2)), 16_713.25);
const comparison = buildMatchedComparison(rows, resolveWindows(rows));
assert.equal(comparison.pairs.length, 55);
assert.equal(comparison.excluded.length, 1);
assert.deepEqual(statusCounts(deriveStatuses(comparison)), { critical: 1, watch: 0, healthy: 7, not_enough_data: 0 });
console.log('Data expectations passed: 239 rows, $16,713.25 spend, 55 matched pairs, Search only critical.');
