const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function normalizedService(value) {
  return value.trim().toLowerCase();
}

function stableRow(row) {
  return JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a], [b]) => compareText(a, b))));
}

function isDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validRow(row) {
  return row && typeof row === 'object' && !Array.isArray(row)
    && isDate(row.date)
    && typeof row.service === 'string' && row.service.trim().length > 0
    && typeof row.region === 'string' && row.region.trim().length > 0
    && Number.isSafeInteger(row.requests) && row.requests >= 0
    && Number.isSafeInteger(row.errors) && row.errors >= 0
    && (row.p95_ms === null || (Number.isFinite(row.p95_ms) && row.p95_ms >= 0))
    && Number.isFinite(row.cost_usd);
}

function issue(type, affected, treatment) {
  const sorted = [...affected].sort((a, b) => compareText(a.date ?? '', b.date ?? '')
    || compareText(a.service ?? '', b.service ?? ''));
  return { type, count: sorted.length, affected: sorted, treatment };
}

/** Pure, deterministic cleaning. Conflicting case-folded labels are quarantined. */
export function clean(input) {
  if (!Array.isArray(input)) throw new TypeError('Usage data must be an array.');

  const invalid = [];
  const valid = [];
  for (const row of input) {
    if (validRow(row)) valid.push({ ...row });
    else invalid.push(row);
  }

  // Exact duplicate content can be removed independent of source order.
  const byIdentity = new Map();
  for (const row of valid) {
    const key = stableRow(row);
    if (!byIdentity.has(key)) byIdentity.set(key, row);
  }
  const exactDuplicates = valid.filter((row) => !byIdentity.has(stableRow(row))
    || byIdentity.get(stableRow(row)) !== row);
  const unique = [...byIdentity.values()];

  const groups = new Map();
  for (const row of unique) {
    const serviceKey = normalizedService(row.service);
    const key = `${row.date}\u0000${serviceKey}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const rows = [];
  const quarantined = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      rows.push(group[0]);
      continue;
    }
    // The dataset's lowercase label is the unambiguous canonical row. If a
    // collision has no unique canonical spelling, quarantine the whole group.
    const canonical = group.filter((row) => row.service.trim() === normalizedService(row.service));
    if (canonical.length === 1) {
      rows.push(canonical[0]);
      quarantined.push(...group.filter((row) => row !== canonical[0]));
    } else {
      quarantined.push(...group);
    }
  }

  rows.sort((a, b) => compareText(a.date, b.date)
    || compareText(a.service, b.service) || compareText(a.region, b.region));

  const issues = [];
  if (exactDuplicates.length) {
    issues.push(issue('exact_duplicate', exactDuplicates,
      'One value-identical observation is removed; the original metric is counted once.'));
  }
  if (quarantined.length) {
    issues.push(issue('label_collision', quarantined,
      'The conflicting label row is quarantined and excluded from every metric; no label is silently merged.'));
  }
  if (invalid.length) {
    issues.push(issue('invalid_row', invalid.map((row) => ({
      date: row?.date ?? null, service: row?.service ?? null, row,
    })), 'Malformed rows are excluded from every metric.'));
  }

  const dates = [...new Set(rows.map((row) => row.date))].sort(compareText);
  const services = [...new Set(rows.map((row) => row.service))].sort(compareText);
  const existing = new Set(rows.map((row) => `${row.date}\u0000${row.service}`));
  const missingDays = [];
  if (dates.length) {
    const start = new Date(`${dates[0]}T00:00:00.000Z`);
    const end = new Date(`${dates.at(-1)}T00:00:00.000Z`);
    for (let day = start; day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
      const date = day.toISOString().slice(0, 10);
      for (const service of services) {
        if (!existing.has(`${date}\u0000${service}`)) missingDays.push({ date, service });
      }
    }
  }
  if (missingDays.length) {
    issues.push(issue('missing_day', missingDays,
      'No value is invented for a missing service-day; comparisons exclude unmatched pairs.'));
  }

  const missingLatency = rows.filter((row) => row.p95_ms === null);
  if (missingLatency.length) {
    issues.push(issue('missing_p95', missingLatency,
      'The row remains in request, error, and valid-cost totals; it is omitted only from latency calculations.'));
  }
  const negativeCost = rows.filter((row) => row.cost_usd < 0);
  if (negativeCost.length) {
    issues.push(issue('negative_cost', negativeCost,
      'The row remains in requests and errors; its negative cost is excluded from spend and cost-per-request metrics.'));
  }

  return { rows, issues };
}
