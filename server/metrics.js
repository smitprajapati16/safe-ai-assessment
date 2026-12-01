import { APP_CONFIG } from '../shared/config.js';

const MS_PER_DAY = 86_400_000;

export function addDays(isoDate, amount) {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function dateRange(from, to) {
  const result = [];
  for (let day = new Date(`${from}T00:00:00.000Z`), end = new Date(`${to}T00:00:00.000Z`); day <= end; day = new Date(day.valueOf() + MS_PER_DAY)) {
    result.push(day.toISOString().slice(0, 10));
  }
  return result;
}

export function resolveWindows(rows, { from, to } = {}) {
  if (!rows.length) throw new Error('Cannot build windows without clean rows.');
  const dates = rows.map((row) => row.date).sort();
  const min = dates[0];
  const max = dates.at(-1);
  const requested = Boolean(from || to);
  const clamp = (date) => (date < min ? min : date > max ? max : date);
  const currentTo = clamp(to || max);
  const currentFrom = clamp(from || (requested ? min : addDays(currentTo, -(APP_CONFIG.defaultWindowDays - 1))));
  const length = Math.max(1, Math.floor((new Date(`${currentTo}T00:00:00Z`) - new Date(`${currentFrom}T00:00:00Z`)) / MS_PER_DAY) + 1);
  const comparisonAvailable = length >= 2;
  return {
    as_of: max,
    current: { from: currentFrom, to: currentTo },
    previous: comparisonAvailable
      ? { from: addDays(currentFrom, -length), to: addDays(currentFrom, -1) }
      : null,
    length,
    comparisonAvailable,
    clamped: { from: Boolean(from && clamp(from) !== from), to: Boolean(to && clamp(to) !== to) },
  };
}

export function filterRows(rows, { from, to, service = '', q = '' } = {}) {
  const query = q.trim().toLowerCase();
  return rows.filter((row) => (!from || row.date >= from) && (!to || row.date <= to)
    && (!service || row.service === service)
    && (!query || row.service.toLowerCase().includes(query) || row.region.toLowerCase().includes(query)));
}

const rowMap = (rows) => new Map(rows.map((row) => [`${row.service}\u0000${row.date}`, row]));
const validCost = (row) => Number.isFinite(row?.cost_usd) && row.cost_usd >= 0;
const validLatency = (row) => Number.isFinite(row?.p95_ms) && row.p95_ms >= 0;
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
// Costs in this dataset have cent precision; integer cents avoid float tails in API totals.
const sumMoney = (rows) => rows.reduce((total, row) => total + Math.round(row.cost_usd * 100), 0) / 100;
const rate = (rows) => {
  const requests = sum(rows, 'requests');
  return requests > 0 ? sum(rows, 'errors') / requests : null;
};
const mean = (values) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;

function valueChange(current, previous, asRate = false) {
  const relative = previous === null || previous === 0 || current === null ? null : current / previous - 1;
  return {
    current,
    previous,
    relative,
    delta: current === null || previous === null ? null : current - previous,
    delta_pp: asRate && current !== null && previous !== null ? (current - previous) * 100 : null,
    ratio: previous === null || previous === 0 || current === null ? null : current / previous,
  };
}

function aggregatePairSide(rows) {
  const requestSum = sum(rows, 'requests');
  const errorSum = sum(rows, 'errors');
  const costRows = rows.filter(validCost);
  const spend = sumMoney(costRows);
  const costRequests = sum(costRows, 'requests');
  return {
    requests: requestSum,
    errors: errorSum,
    error_rate: requestSum > 0 ? errorSum / requestSum : null,
    spend,
    cost_per_1k: costRequests > 0 ? spend / costRequests * 1000 : null,
    request_days: rows.length,
    cost_days: costRows.length,
  };
}

function metricPairs(pairs, metric) {
  if (metric === 'spend') return pairs.filter(({ current, previous }) => validCost(current) && validCost(previous));
  if (metric === 'p95_ms') return pairs.filter(({ current, previous }) => validLatency(current) && validLatency(previous));
  return pairs;
}

function pairSide(pairs, side) {
  return pairs.map((pair) => pair[side]);
}

export function buildMatchedComparison(rows, windows, { service = '', q = '' } = {}) {
  if (!windows.comparisonAvailable || !windows.previous) {
    const observed = filterRows(rows, { ...windows.current, service, q });
    const names = [...new Set(observed.map((row) => row.service))].sort();
    return { available: false, pairs: [], excluded: [], totals: null, services: names.map((name) => ({
      service: name, matched_days: 0, enough_data: false,
      current: (() => {
        const serviceRows = observed.filter((row) => row.service === name);
        const metrics = aggregatePairSide(serviceRows);
        const p95 = mean(serviceRows.filter(validLatency).map((row) => row.p95_ms));
        return { requests: metrics.requests, errors: metrics.errors, error_rate: metrics.error_rate,
          p95_ms: p95, spend: metrics.spend, cost_per_1k: metrics.cost_per_1k };
      })(),
      previous: { requests: null, errors: null, error_rate: null, p95_ms: null, spend: null, cost_per_1k: null },
      changes: { requests: valueChange(null, null), error_rate: valueChange(null, null, true),
        p95_ms: valueChange(null, null), spend: valueChange(null, null) },
    })) };
  }
  const selected = filterRows(rows, { service, q });
  const currentMap = rowMap(filterRows(selected, windows.current));
  const previousMap = rowMap(filterRows(selected, windows.previous));
  const services = [...new Set(selected.map((row) => row.service))].sort();
  const currentDates = dateRange(windows.current.from, windows.current.to);
  const dayOffset = windows.length;
  const pairs = [];
  const excluded = [];
  for (const name of services) {
    for (const currentDate of currentDates) {
      const previousDate = addDays(currentDate, -dayOffset);
      const current = currentMap.get(`${name}\u0000${currentDate}`);
      const previous = previousMap.get(`${name}\u0000${previousDate}`);
      if (!current || !previous) {
        excluded.push({ service: name, current_date: currentDate, previous_date: previousDate,
          reason: !current ? 'missing_current' : 'missing_previous' });
      } else {
        pairs.push({ service: name, current_date: currentDate, previous_date: previousDate, current, previous });
      }
    }
  }
  excluded.sort((a, b) => a.current_date.localeCompare(b.current_date) || a.service.localeCompare(b.service));

  const requestPairs = metricPairs(pairs, 'requests');
  const spendPairs = metricPairs(pairs, 'spend');
  const latencyPairs = metricPairs(pairs, 'p95_ms');
  const requestCurrent = pairSide(requestPairs, 'current');
  const requestPrevious = pairSide(requestPairs, 'previous');
  const spendCurrent = pairSide(spendPairs, 'current');
  const spendPrevious = pairSide(spendPairs, 'previous');
  const totalCurrent = aggregatePairSide(requestCurrent);
  const totalPrevious = aggregatePairSide(requestPrevious);
  const costCurrent = aggregatePairSide(spendCurrent);
  const costPrevious = aggregatePairSide(spendPrevious);
  const errorCurrent = rate(requestCurrent);
  const errorPrevious = rate(requestPrevious);

  const byService = services.map((name) => {
    const servicePairs = pairs.filter((pair) => pair.service === name);
    const currentRows = pairSide(servicePairs, 'current');
    const previousRows = pairSide(servicePairs, 'previous');
    const current = aggregatePairSide(currentRows);
    const previous = aggregatePairSide(previousRows);
    const matchedDays = servicePairs.length;
    const enoughData = matchedDays >= 5 && current.requests >= 10_000 && previous.requests >= 10_000;
    const currentCost = aggregatePairSide(pairSide(metricPairs(servicePairs, 'spend'), 'current'));
    const previousCost = aggregatePairSide(pairSide(metricPairs(servicePairs, 'spend'), 'previous'));
    const currentP95 = mean(pairSide(metricPairs(servicePairs, 'p95_ms'), 'current').map((row) => row.p95_ms));
    const previousP95 = mean(pairSide(metricPairs(servicePairs, 'p95_ms'), 'previous').map((row) => row.p95_ms));
    return {
      service: name,
      matched_days: matchedDays,
      enough_data: enoughData,
      current: { requests: current.requests, errors: current.errors, error_rate: rate(currentRows),
        p95_ms: currentP95, spend: currentCost.spend, cost_per_1k: currentCost.cost_per_1k },
      previous: { requests: previous.requests, errors: previous.errors, error_rate: rate(previousRows),
        p95_ms: previousP95, spend: previousCost.spend, cost_per_1k: previousCost.cost_per_1k },
      changes: {
        requests: valueChange(current.requests, previous.requests),
        error_rate: valueChange(rate(currentRows), rate(previousRows), true),
        p95_ms: valueChange(currentP95, previousP95),
        spend: valueChange(currentCost.spend, previousCost.spend),
      },
      pairs: servicePairs,
    };
  });

  return {
    available: true,
    pairs,
    excluded,
    services: byService,
    totals: {
      requests: valueChange(totalCurrent.requests, totalPrevious.requests),
      error_rate: valueChange(errorCurrent, errorPrevious, true),
      spend: valueChange(costCurrent.spend, costPrevious.spend),
      cost_per_1k: valueChange(costCurrent.cost_per_1k, costPrevious.cost_per_1k),
      pair_count: pairs.length,
      request_pair_count: requestPairs.length,
      spend_pair_count: spendPairs.length,
      latency_pair_count: latencyPairs.length,
    },
  };
}

export function aggregateWindow(rows) {
  return aggregatePairSide(rows);
}

export function buildSeries(rows, windows, { service = '', q = '', metric = 'requests' } = {}) {
  const selected = filterRows(rows, { ...windows.current, service, q });
  const byDate = new Map();
  for (const row of selected) {
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(row);
  }
  const services = [...new Set(filterRows(rows, { service, q }).map((row) => row.service))];
  return dateRange(windows.current.from, windows.current.to).map((date) => {
    const dayRows = byDate.get(date) ?? [];
    let value = null;
    if (metric === 'requests' || metric === 'errors') {
      value = dayRows.length === services.length && dayRows.length > 0
        ? sum(dayRows, metric) : null;
    } else if (metric === 'error_rate') {
      value = dayRows.length === services.length && dayRows.length > 0 ? rate(dayRows) : null;
    } else if (metric === 'p95_ms' && service) {
      value = dayRows.length && validLatency(dayRows[0]) ? dayRows[0].p95_ms : null;
    } else if (metric === 'spend') {
      value = dayRows.length === services.length && dayRows.length > 0
        ? sumMoney(dayRows.filter(validCost)) : null;
    }
    return { date, value, gap: value === null };
  });
}
