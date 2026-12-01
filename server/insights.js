import { dateRange } from './metrics.js';
import { APP_CONFIG } from '../shared/config.js';

export const STATUS_THRESHOLDS = APP_CONFIG.status;

function displayDate(isoDate) {
  return new Intl.DateTimeFormat(APP_CONFIG.locale, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${isoDate}T00:00:00.000Z`));
}

const positiveRatio = (current, previous) => previous > 0 ? current / previous : null;

function p95Triggered(current, previous, rule) {
  const ratio = positiveRatio(current, previous);
  return ratio !== null && ratio >= rule.p95Ratio && current - previous >= rule.p95DeltaMs;
}

function errorTriggered(current, previous, rule) {
  if (current === null || previous === null) return false;
  const ratio = positiveRatio(current, previous);
  return ratio !== null && ratio >= rule.errorRateRatio
    && (current - previous) * 100 >= rule.errorRateDeltaPp;
}

export function classifyService(item) {
  if (!item.enough_data) return { ...item, status: 'not_enough_data', reasons: [] };
  const current = item.current;
  const previous = item.previous;
  const criticalP95 = p95Triggered(current.p95_ms, previous.p95_ms, STATUS_THRESHOLDS.critical);
  const criticalErrors = errorTriggered(current.error_rate, previous.error_rate, STATUS_THRESHOLDS.critical);
  const watchP95 = p95Triggered(current.p95_ms, previous.p95_ms, STATUS_THRESHOLDS.watch);
  const watchErrors = errorTriggered(current.error_rate, previous.error_rate, STATUS_THRESHOLDS.watch);
  const reasons = [];
  if (criticalP95) reasons.push('p95_ms');
  if (criticalErrors) reasons.push('error_rate');
  if (reasons.length) return { ...item, status: 'critical', reasons };
  if (watchP95) reasons.push('p95_ms');
  if (watchErrors) reasons.push('error_rate');
  return { ...item, status: reasons.length ? 'watch' : 'healthy', reasons };
}

export function deriveStatuses(comparison) {
  return comparison.services.map(classifyService);
}

export function statusCounts(statuses) {
  return statuses.reduce((counts, item) => {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
    return counts;
  }, { critical: 0, watch: 0, healthy: 0, not_enough_data: 0 });
}

function median(numbers) {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function p95Streak(rows, service, asOf) {
  const observations = rows.filter((row) => row.service === service && row.date <= asOf
    && Number.isFinite(row.p95_ms)).sort((a, b) => a.date.localeCompare(b.date));
  if (observations.length < 2) return { days: 0, from: null, to: asOf };
  let rises = 0;
  let from = null;
  for (let index = observations.length - 1; index > 0; index -= 1) {
    const previous = observations[index - 1];
    const current = observations[index];
    if (current.date !== incrementDate(previous.date) || current.p95_ms <= previous.p95_ms) break;
    rises += 1;
    from = previous.date;
  }
  return { days: rises, from, to: rises ? asOf : null };
}

function incrementDate(isoDate) {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function incidentStart(rows, service, asOf) {
  const dates = [...new Set(rows.map((row) => row.date))].sort();
  if (dates.length < STATUS_THRESHOLDS.baselineDays) return null;
  const baselineRange = dateRange(dates[0], dateAfterDays(dates[0], STATUS_THRESHOLDS.baselineDays - 1));
  const baseline = median(rows.filter((row) => row.service === service && baselineRange.includes(row.date)
    && Number.isFinite(row.p95_ms)).map((row) => row.p95_ms));
  if (baseline === null || baseline <= 0) return null;
  const observed = rows.filter((row) => row.service === service && row.date > baselineRange.at(-1)
    && row.date <= asOf && Number.isFinite(row.p95_ms)).sort((a, b) => a.date.localeCompare(b.date));
  return observed.find((row) => positiveRatio(row.p95_ms, baseline) >= STATUS_THRESHOLDS.watch.p95Ratio
    && row.p95_ms - baseline >= STATUS_THRESHOLDS.watch.p95DeltaMs)?.date ?? null;
}

function dateAfterDays(isoDate, amount) {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function percent(value, digits = 2) {
  return value === null ? 'not available' : `${(value * 100).toFixed(digits)}%`;
}

function number(value, digits = 0) {
  return value === null ? 'not available' : Number(value).toLocaleString('en-US', { maximumFractionDigits: digits });
}

export function buildInsight(rows, statuses, asOf) {
  const priority = statuses.filter((item) => ['critical', 'watch'].includes(item.status))
    .sort((a, b) => (a.status === b.status ? b.changes.error_rate.delta_pp - a.changes.error_rate.delta_pp
      : a.status === 'critical' ? -1 : 1))[0];
  if (!priority) return null;

  const error = priority.changes.error_rate;
  const p95 = priority.changes.p95_ms;
  const reasons = [];
  if (priority.reasons.includes('error_rate')) {
    const ratio = error.ratio === null ? '' : ` (${error.ratio.toFixed(1)}x)`;
    reasons.push(`errors ${percent(error.previous, 2)} to ${percent(error.current, 2)}${ratio}`);
  }
  if (priority.reasons.includes('p95_ms')) {
    const ratio = p95.ratio === null ? '' : ` (${p95.ratio.toFixed(1)}x)`;
    reasons.push(`p95 ${number(p95.previous)} to ${number(p95.current)} ms${ratio}`);
  }
  const streak = p95Streak(rows, priority.service, asOf);
  const start = incidentStart(rows, priority.service, asOf);
  const evidence = reasons.join(' and ');
  const since = start ? ` The incident signal first crossed its baseline on ${displayDate(start)}.` : '';
  const streakText = streak.days >= 2 ? ` P95 has risen for ${streak.days} consecutive days through ${displayDate(asOf)}.` : '';
  return {
    service: priority.service,
    status: priority.status,
    title: `${displayService(priority.service)} is degrading`,
    evidence: `Matched weeks: ${evidence}.${since}${streakText}`,
    next_step: `Check the deploy history for ${displayService(priority.service)} around ${displayDate(start ?? asOf)}.`,
    incident_start: start,
    p95_streak: streak,
  };
}

export function displayService(service) {
  return service.split('-').map((word) => word === 'api' ? 'API' : word[0].toUpperCase() + word.slice(1)).join('-');
}
