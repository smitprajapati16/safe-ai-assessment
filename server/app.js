import express from 'express';
import { buildSeries, buildMatchedComparison, filterRows, resolveWindows, aggregateWindow } from './metrics.js';
import { deriveStatuses, buildInsight, statusCounts, displayService, STATUS_THRESHOLDS } from './insights.js';

const ALLOWED_METRICS = new Set(['requests', 'errors', 'error_rate', 'spend', 'p95_ms']);

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function scalar(query, name) {
  const value = query[name];
  if (value === undefined) return '';
  if (typeof value !== 'string') throw new ApiError(400, 'invalid_query', `Provide one ${name} value.`);
  return value.trim();
}

function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function parseFilters(query, rows, services) {
  const service = scalar(query, 'service');
  const from = scalar(query, 'from');
  const to = scalar(query, 'to');
  const q = scalar(query, 'q');
  if (service && !services.has(service)) throw new ApiError(400, 'unknown_service', `Unknown service: ${service}.`);
  if (from && !isDate(from)) throw new ApiError(400, 'invalid_date', 'The from date must be a valid UTC calendar date (YYYY-MM-DD).');
  if (to && !isDate(to)) throw new ApiError(400, 'invalid_date', 'The to date must be a valid UTC calendar date (YYYY-MM-DD).');
  if (from && to && from > to) throw new ApiError(400, 'invalid_date_range', 'The from date must be on or before the to date.');
  const windows = resolveWindows(rows, { from, to });
  return { service, from, to, q, windows };
}

function comparisonExclusions(comparison) {
  const excluded = comparison.excluded.map((item) => ({
    type: 'service_day_pair', ...item,
    message: `${item.service} ${item.previous_date} / ${item.current_date} incomplete`,
  }));
  for (const pair of comparison.pairs) {
    if (pair.current.p95_ms === null || pair.previous.p95_ms === null) {
      excluded.push({ type: 'p95_pair', service: pair.service, current_date: pair.current_date,
        previous_date: pair.previous_date, reason: 'missing_p95',
        message: `${displayService(pair.service)} p95 omitted because one paired value is missing` });
    }
    if (pair.current.cost_usd < 0 || pair.previous.cost_usd < 0) {
      excluded.push({ type: 'spend_pair', service: pair.service, current_date: pair.current_date,
        previous_date: pair.previous_date, reason: 'invalid_cost',
        message: `${displayService(pair.service)} spend omitted because one paired cost is invalid` });
    }
  }
  return excluded;
}

function publicServiceStatus(item) {
  const { pairs, ...publicItem } = item;
  return publicItem;
}

function makeMeta(filters, excluded = []) {
  return {
    as_of: filters.windows.as_of,
    window: { current: filters.windows.current, previous: filters.windows.previous },
    service: filters.service || null,
    query: filters.q || null,
    clamped: filters.windows.clamped,
    excluded,
  };
}

function headline(statuses) {
  const counts = statusCounts(statuses);
  const actionable = statuses.filter((item) => ['critical', 'watch'].includes(item.status));
  if (!statuses.length) return 'No services match these filters.';
  if (counts.not_enough_data && !actionable.length) return 'Not enough matched data to classify these services.';
  if (actionable.length) {
    const names = actionable.map((item) => displayService(item.service)).join(', ');
    const noun = statuses.length === 1 ? 'service needs' : 'services need';
    return `${actionable.length} of ${statuses.length} ${noun} attention: ${names}.`;
  }
  return `All ${statuses.length} services are healthy.`;
}

export function createApp({ rows, issues, lastModified = null, clientDist = null }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'strong');
  const services = new Set(rows.map((row) => row.service));
  const asOf = rows.reduce((latest, row) => row.date > latest ? row.date : latest, '');
  const baseWindows = resolveWindows(rows);
  const fallbackMeta = { as_of: asOf, window: { current: baseWindows.current, previous: baseWindows.previous },
    service: null, query: null, clamped: baseWindows.clamped, excluded: [] };

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    res.set('Cache-Control', 'no-cache');
    if (lastModified) res.set('Last-Modified', new Date(lastModified).toUTCString());
    next();
  });

  const requestContext = (req) => {
    const filters = parseFilters(req.query, rows, services);
    const comparison = buildMatchedComparison(rows, filters.windows, filters);
    const excluded = comparisonExclusions(comparison);
    return { filters, comparison, meta: makeMeta(filters, excluded) };
  };

  app.get('/healthz', (req, res) => {
    const filters = { windows: resolveWindows(rows), service: '', q: '' };
    res.json({ ok: true, meta: makeMeta(filters) });
  });

  app.get('/api/v1/services', (req, res) => {
    const context = requestContext(req);
    const names = [...services].filter((name) => !context.filters.q
      || name.toLowerCase().includes(context.filters.q.toLowerCase())
      || rows.some((row) => row.service === name && row.region.toLowerCase().includes(context.filters.q.toLowerCase())))
      .sort((a, b) => a.localeCompare(b));
    res.json({ services: names, meta: context.meta });
  });

  app.get('/api/v1/summary', (req, res) => {
    const { filters, comparison, meta } = requestContext(req);
    const currentRows = filterRows(rows, { ...filters.windows.current, ...filters });
    const statuses = deriveStatuses(comparison);
    const counts = statusCounts(statuses);
    const insight = buildInsight(rows, statuses, filters.windows.current.to);
    const sortedStatuses = statuses.map(publicServiceStatus);
    const contributor = sortedStatuses
      .map((item) => ({ service: item.service, additional_errors: item.current.errors - item.previous.errors }))
      .filter((item) => item.additional_errors > 0)
      .sort((a, b) => b.additional_errors - a.additional_errors)[0] ?? null;
    const criticalServices = new Set(statuses.filter((item) => item.status === 'critical').map((item) => item.service));
    const outsideCritical = comparison.pairs.filter((pair) => !criticalServices.has(pair.service));
    const outsideCurrent = aggregateWindow(outsideCritical.map((pair) => pair.current));
    const outsidePrevious = aggregateWindow(outsideCritical.map((pair) => pair.previous));
    res.json({
      meta,
      summary: {
        observed: aggregateWindow(currentRows),
        matched: comparison.totals,
        excluding_critical_error_rate: comparison.available
          ? { current: outsideCurrent.error_rate, previous: outsidePrevious.error_rate } : null,
        service_counts: counts,
        per_service: sortedStatuses,
        biggest_error_contributor: contributor,
        headline: headline(sortedStatuses),
        insight,
        thresholds: STATUS_THRESHOLDS,
      },
    });
  });

  app.get('/api/v1/series', (req, res) => {
    const { filters, meta } = requestContext(req);
    const metric = scalar(req.query, 'metric') || 'requests';
    if (!ALLOWED_METRICS.has(metric)) throw new ApiError(400, 'invalid_metric', `Metric must be one of: ${[...ALLOWED_METRICS].join(', ')}.`);
    if (metric === 'p95_ms' && !filters.service) throw new ApiError(400, 'service_required', 'Select one service to view p95 latency; p95 values are not aggregated across services.');
    res.json({ meta, metric, points: buildSeries(rows, filters.windows, { ...filters, metric }) });
  });

  app.get('/api/v1/data-quality', (req, res) => {
    const filters = { windows: resolveWindows(rows), service: '', q: '' };
    res.json({ meta: makeMeta(filters), issues });
  });

  if (clientDist) {
    app.use(express.static(clientDist, { index: false, maxAge: 0, etag: true }));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/healthz') return next();
      res.sendFile(`${clientDist}/index.html`, (error) => { if (error) next(error); });
    });
  }

  app.use((req, res) => res.status(404).json({ meta: fallbackMeta,
    error: { code: 'not_found', message: 'No read-only route matches this request.' },
  }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      return res.status(error.status).json({ meta: fallbackMeta,
        error: { code: error.code, message: error.message } });
    }
    return res.status(500).json({ meta: fallbackMeta,
      error: { code: 'internal_error', message: 'The request could not be completed.' } });
  });
  return app;
}
