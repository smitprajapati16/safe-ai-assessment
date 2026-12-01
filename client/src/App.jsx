import { useEffect, useMemo, useState } from 'react';
import { DecisionNumbers } from '../components/DecisionNumbers.jsx';
import { DataQualityNote } from '../components/DataQualityNote.jsx';
import { FilterBar } from '../components/FilterBar.jsx';
import { ServiceTable } from '../components/ServiceTable.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { TrendPanel } from '../components/TrendPanel.jsx';
import { formatDate, formatServiceName, formatWindow } from '../lib/format.js';

function initialFilters() {
  const params = new URLSearchParams(window.location.search);
  return {
    service: params.get('service') || '', from: params.get('from') || '', to: params.get('to') || '',
    q: params.get('q') || '', status: params.get('status') || 'all',
    preset: params.get('preset') || (params.has('from') || params.has('to') ? 'custom' : '7')
  };
}

function queryFor(filters) {
  const params = new URLSearchParams();
  if (filters.service) params.set('service', filters.service);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.q) params.set('q', filters.q);
  if (filters.status !== 'all') params.set('status', filters.status);
  return params.toString();
}

async function getJson(path, signal) {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message || `The request failed with status ${response.status}.`);
  return body;
}

function ThresholdInfo({ thresholds }) {
  return <details className="threshold-info">
    <summary>How status is set</summary>
    <div className="threshold-popover">
      <h3>Status thresholds</h3>
      <p><strong>Critical</strong> when p95 is at least {thresholds.critical.p95Ratio}x and +{thresholds.critical.p95DeltaMs} ms, or error rate is at least {thresholds.critical.errorRateRatio}x and +{thresholds.critical.errorRateDeltaPp} pp.</p>
      <p><strong>Watch</strong> when p95 is at least {thresholds.watch.p95Ratio}x and +{thresholds.watch.p95DeltaMs} ms, or error rate is at least {thresholds.watch.errorRateRatio}x and +{thresholds.watch.errorRateDeltaPp} pp.</p>
      <p>Classification requires {thresholds.minimumMatchedDays} matched days and {thresholds.minimumRequestsPerWindow.toLocaleString('en-US')} requests in each window. Otherwise status is Not enough data.</p>
      <p>p95 is compared within each service. The baseline is the median p95 from its first {thresholds.baselineDays} data days.</p>
    </div>
  </details>;
}

function pageStatus(summary) {
  const counts = summary.service_counts;
  if (counts.critical) return 'critical';
  if (counts.watch) return 'watch';
  if (counts.not_enough_data) return 'not_enough_data';
  return 'healthy';
}

export function App() {
  const [filters, setFilters] = useState(initialFilters);
  const [searchDraft, setSearchDraft] = useState(filters.q);
  const [services, setServices] = useState([]);
  const [quality, setQuality] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((current) => current.q === searchDraft
      ? current : { ...current, q: searchDraft }), 200);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  useEffect(() => {
    const params = queryFor(filters);
    const target = `${window.location.pathname}${params ? `?${params}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', target);
  }, [filters]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setLoading(true);
    setError('');
    const query = queryFor({ ...filters, status: 'all' });
    const suffix = query ? `?${query}` : '';
    getJson(`/api/v1/summary${suffix}`, signal).then(async (summaryResponse) => {
      const windows = summaryResponse.meta.window;
      const chartFrom = windows.previous?.from || windows.current.from;
      const chartParams = new URLSearchParams();
      if (filters.service) chartParams.set('service', filters.service);
      if (filters.q) chartParams.set('q', filters.q);
      chartParams.set('from', chartFrom);
      chartParams.set('to', windows.current.to);
      const chartQuery = chartParams.toString();
      const [requestSeries, errorSeries, serviceResponse, qualityResponse] = await Promise.all([
        getJson(`/api/v1/series?${chartQuery}&metric=requests`, signal),
        getJson(`/api/v1/series?${chartQuery}&metric=error_rate`, signal),
        getJson('/api/v1/services', signal),
        getJson('/api/v1/data-quality', signal),
      ]);
      if (signal.aborted) return;
      setData({
        summary: summaryResponse.summary, meta: summaryResponse.meta,
        requests: requestSeries.points, errors: errorSeries.points
      });
      setServices(serviceResponse.services);
      setQuality(qualityResponse.issues);
      setLoading(false);
    }).catch((reason) => {
      if (signal.aborted) return;
      setError(reason.message);
      setLoading(false);
    });
    return () => controller.abort();
  }, [filters.service, filters.from, filters.to, filters.q]);

  const summary = data?.summary;
  const currentWindow = data?.meta.window.current;
  const status = summary ? pageStatus(summary) : 'not_enough_data';
  const statusLabel = status === 'critical' ? 'Critical service detected'
    : status === 'watch' ? 'Service needs watching'
      : status === 'healthy' ? 'All services healthy' : 'Not enough data';
  const statusCounts = summary?.service_counts;
  const actionableNames = summary?.per_service
    ?.filter((item) => ['critical', 'watch'].includes(item.status))
    .map((item) => formatServiceName(item.service)) || [];
  const resultsAnnouncement = useMemo(() => summary
    ? `Showing ${filters.service ? formatServiceName(filters.service) : 'all services'}, ${formatWindow(currentWindow)}. ${statusCounts.critical} critical, ${statusCounts.watch} watch, ${statusCounts.healthy} healthy.`
    : 'Loading service data.', [summary, filters.service, currentWindow, statusCounts]);

  const updateFilters = (next) => setFilters(next);
  const resetFilters = () => {
    setSearchDraft('');
    setFilters({ service: '', from: '', to: '', q: '', status: 'all', preset: '7' });
  };
  const chooseService = (service) => setFilters((current) => ({ ...current, service, status: 'all' }));

  const exportCsv = () => {
    if (!summary) return;
    const header = ['service', 'status', 'matched_days', 'requests_now', 'requests_before', 'error_rate_now', 'error_rate_before',
      'p95_ms_now', 'p95_ms_before', 'spend_now', 'spend_before'];
    const records = summary.per_service.map((row) => [row.service, row.status, row.matched_days, row.current.requests,
    row.previous.requests, row.current.error_rate ?? '', row.previous.error_rate ?? '', row.current.p95_ms ?? '',
    row.previous.p95_ms ?? '', row.current.spend, row.previous.spend]);
    const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
    const content = [header, ...records].map((row) => row.map(quote).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `pulse-services-${data.meta.window.current.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <aside className="sidebar" aria-label="Pulse workspace">
      <a className="sidebar-brand" href="#main-content" aria-label="Pulse overview">
        <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 17h5l3-8 5 15 4-11 2 4h5" /></svg><span>Pulse</span>
      </a>
      <p className="workspace-label">Workspace</p>
      <nav className="sidebar-nav" aria-label="Dashboard sections">
        <a href="#main-content" aria-current="page">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" /><circle cx="10" cy="10" r="2.2" /></svg>
          <span>Overview</span>
        </a>
        <a href="#services-heading">
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="6" height="5" rx="1" /><rect x="11" y="4" width="6" height="5" rx="1" /><rect x="3" y="11" width="6" height="5" rx="1" /><rect x="11" y="11" width="6" height="5" rx="1" /></svg>
          <span>Services</span>
        </a>
        <a href="#trend-heading">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 14l4.5-4.5 3 3L17 6" /><path d="M13 6h4v4" /></svg>
          <span>Trends</span>
        </a>
      </nav>
      <section className="sidebar-status" aria-label="Overall service status">
        <p>Current status</p>
        {summary && <><StatusBadge status={status} />
          <span>{statusCounts.critical} critical, {statusCounts.watch} watch, {statusCounts.healthy} healthy</span></>}
      </section>
    </aside>
    <div className="main-content">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="Pulse dashboard home">
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 17h5l3-8 5 15 4-11 2 4h5" /></svg>
          <span>Pulse</span>
        </a>
        <div className="breadcrumb"><span>Operations</span><span aria-hidden="true">/</span><strong>Overview</strong></div>
        <div className="topbar-date"><span>{data?.meta.as_of ? formatDate(data.meta.as_of, { month: 'long', year: 'numeric' }) : 'Loading date'}</span>
          <p className="as-of">{data?.meta.as_of ? `Data as of ${formatDate(data.meta.as_of)}` : 'Loading latest data date'}</p></div>
        <button type="button" className="button button-secondary export-button" onClick={exportCsv} disabled={!summary}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9" /><path d="M6.5 8.5L10 12l3.5-3.5" /><path d="M4 15.5h12" /></svg>
          <span>Export CSV</span>
        </button>
      </header>
      <main id="main-content" className="page" aria-busy={loading}>
        <section className="page-heading" aria-labelledby="page-title">
          <div className="headline-copy">
            <p className="eyebrow">Service operations</p>
            <h1 id="page-title">{summary?.headline || 'Loading service status'}</h1>
            {summary && <p className="headline-evidence">{summary.insight?.title || statusLabel}.
              {summary.service_counts.not_enough_data ? ' Choose a longer range to compare matched service-days.' : ''}</p>}
          </div>
          {summary?.insight && <div className="incident-date"><span>Incident signal</span><strong>{formatDate(summary.insight.incident_start)}</strong></div>}
        </section>

        <div className="comparison-context">
          <p><strong>Current window</strong> {formatWindow(currentWindow)}</p>
          <p><strong>Compared with</strong> {formatWindow(data?.meta.window.previous)}</p>
          {data?.meta.excluded.length > 0 && <p className="exclusion-note" role="status">
            {data.meta.excluded.length} service-day excluded: {data.meta.excluded.map((item) => item.message).join('; ')}.
          </p>}
        </div>

        <div className="filters-heading"><h2>Filters</h2>{summary?.thresholds && <ThresholdInfo thresholds={summary.thresholds} />}</div>
        <FilterBar services={services} filters={filters} onChange={updateFilters} onReset={resetFilters}
          searchDraft={searchDraft} onSearchDraft={setSearchDraft} effectiveWindow={currentWindow}
          asOf={data?.meta.as_of} clamped={data?.meta.clamped} />
        <p className="visually-hidden" aria-live="polite">{resultsAnnouncement}</p>

        {summary && <DecisionNumbers summary={summary} />}

        {error && <section className="error-panel" role="alert" aria-labelledby="error-title">
          <h2 id="error-title">Service data could not be loaded</h2>
          <p>{error} Check that the dashboard server is running, then retry.</p>
          <button type="button" className="button button-secondary" onClick={() => setFilters((current) => ({ ...current }))}>Retry</button>
        </section>}
        {loading && !summary && <section className="loading-state" aria-live="polite"><p>Loading service data…</p><div className="loading-lines" aria-hidden="true"><span /><span /><span /></div></section>}
        {summary && <>
          <div className="dashboard-grid">
            <TrendPanel requests={data.requests} errors={data.errors} windowLabel={formatWindow({
              from: data.requests[0]?.date || currentWindow.from, to: data.requests.at(-1)?.date || currentWindow.to,
            })} incidentStart={summary.insight?.incident_start} selectedService={filters.service}
              takeaway={summary.insight ? `${summary.insight.title}. ${summary.insight.evidence}` : summary.headline} />
            <section className="service-health-panel" aria-labelledby="service-health-heading">
              <div className="service-health-heading"><h2 id="service-health-heading">Service health</h2><p>Current view</p></div>
              <div className="health-counts">
                <div><strong className="critical-count">{summary.service_counts.critical}</strong><span>Critical</span></div>
                <div><strong className="watch-count">{summary.service_counts.watch}</strong><span>Watch</span></div>
                <div><strong className="healthy-count">{summary.service_counts.healthy}</strong><span>Healthy</span></div>
              </div>
              {summary.insight ? <div className="health-incident">
                <StatusBadge status={summary.insight.status} />
                <h3>{summary.insight.title}</h3>
                <p>{summary.insight.evidence}</p>
                <p className="next-action">{summary.insight.next_step}</p>
              </div> : <p className="health-incident">{summary.headline}</p>}
              <a className="service-detail-link" href="#services-heading">View service details</a>
            </section>
          </div>
          <ServiceTable services={summary.per_service} selectedService={filters.service} onSelectService={chooseService}
            status={filters.status} onStatusChange={(status) => setFilters((current) => ({ ...current, status }))} />
          {quality.length > 0 && <DataQualityNote issues={quality} />}
        </>}
        <footer className="page-footer"><p>Usage data is treated as UTC calendar days. No latency values are combined across services.</p>
          <a href="/api/v1/data-quality">Data quality API</a></footer>
      </main>
    </div>
  </div>;
}
