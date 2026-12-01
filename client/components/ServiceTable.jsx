import { useMemo, useState } from 'react';
import { formatCount, formatLatency, formatMoney, formatRate, formatServiceName, formatSignedPercent, formatSignedPp } from '../lib/format.js';
import { CustomSelect } from './CustomSelect.jsx';
import { StatusBadge } from './StatusBadge.jsx';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All services' },
  { value: 'critical', label: 'Critical' },
  { value: 'watch', label: 'Watch' },
  { value: 'healthy', label: 'Healthy' },
  { value: 'not_enough_data', label: 'Not enough data' },
];

const STATUS_ORDER = { critical: 0, watch: 1, healthy: 2, not_enough_data: 3 };
const PAGE_SIZE = 20;

function sortValue(item, key) {
  if (key === 'service') return item.service;
  if (key === 'status') return STATUS_ORDER[item.status];
  if (key === 'error_rate') return item.changes.error_rate.delta_pp ?? -Infinity;
  if (key === 'p95_ms') return item.changes.p95_ms.delta ?? -Infinity;
  if (key === 'spend') return item.current.spend;
  if (key === 'requests') return item.current.requests;
  return item.changes.error_rate.relative ?? -Infinity;
}

function compare(a, b, key, direction) {
  const left = sortValue(a, key);
  const right = sortValue(b, key);
  const result = typeof left === 'string' ? left.localeCompare(right) : left - right;
  return result * direction;
}

function SortButton({ label, name, sort, onSort }) {
  const direction = sort.key === name ? sort.direction : 0;
  return <button type="button" className="sort-button" onClick={() => onSort(name)}
    aria-label={`Sort by ${label}`}>
    {label}{direction !== 0 && <span aria-hidden="true">{direction > 0 ? ' ↑' : ' ↓'}</span>}
  </button>;
}

export function ServiceTable({ services, selectedService, onSelectService, status, onStatusChange }) {
  const [sort, setSort] = useState({ key: 'status', direction: 1 });
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => services.filter((item) => status === 'all' || item.status === status)
    .sort((a, b) => compare(a, b, sort.key, sort.direction)
      || (sort.key === 'status' ? compare(a, b, 'error_rate', -1) : 0)
      || a.service.localeCompare(b.service)), [services, status, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const setSortKey = (key) => {
    setSort((current) => ({ key, direction: current.key === key ? -current.direction : 1 }));
    setPage(0);
  };
  const setStatusFilter = (value) => { onStatusChange(value); setPage(0); };
  const rangeStart = filtered.length ? page * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min((page + 1) * PAGE_SIZE, filtered.length);

  return <section className="service-section" aria-labelledby="services-heading">
    <div className="section-heading table-heading">
      <div><h2 id="services-heading">Service status</h2>
        <p>Sorted by status, then error-rate change.</p></div>
      <div className="table-filter">
        <label id="status-filter-label" htmlFor="status-filter">Status</label>
        <CustomSelect id="status-filter" labelId="status-filter-label" value={status}
          options={STATUS_OPTIONS} onChange={setStatusFilter} />
      </div>
    </div>
    <div className="table-scroll" role="region" aria-label="Service status table" tabIndex="0">
      <table className="service-table">
        <thead><tr>
          <th scope="col" aria-sort={sort.key === 'service' ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}><SortButton label="Service" name="service" sort={sort} onSort={setSortKey} /></th>
          <th scope="col" aria-sort={sort.key === 'status' ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}><SortButton label="Status" name="status" sort={sort} onSort={setSortKey} /></th>
          <th scope="col" aria-sort={sort.key === 'p95_ms' ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}><SortButton label="P95 (now / before)" name="p95_ms" sort={sort} onSort={setSortKey} /></th>
          <th scope="col" aria-sort={sort.key === 'error_rate' ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}><SortButton label="Error rate (now / before)" name="error_rate" sort={sort} onSort={setSortKey} /></th>
          <th scope="col" aria-sort={sort.key === 'spend' ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}><SortButton label="Spend (now / before)" name="spend" sort={sort} onSort={setSortKey} /></th>
          <th scope="col" aria-sort={sort.key === 'requests' ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}><SortButton label="Requests (now / before)" name="requests" sort={sort} onSort={setSortKey} /></th>
          <th scope="col" aria-sort={sort.key === 'trend' ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}><SortButton label="Error trend" name="trend" sort={sort} onSort={setSortKey} /></th>
        </tr></thead>
        <tbody>
          {visible.map((item) => <tr key={item.service} className={selectedService === item.service ? 'selected-row' : ''}>
            <th scope="row"><button type="button" className="service-select" aria-pressed={selectedService === item.service}
              onClick={() => onSelectService(selectedService === item.service ? '' : item.service)}>{formatServiceName(item.service)}</button></th>
            <td><StatusBadge status={item.status} /></td>
            <td><span className="cell-primary">{formatLatency(item.current.p95_ms)}</span><span className="cell-secondary">{formatLatency(item.previous.p95_ms)}</span>
              {item.changes.p95_ms.ratio !== null && <span className="cell-delta">{item.changes.p95_ms.ratio.toFixed(1)}x</span>}</td>
            <td><span className="cell-primary">{formatRate(item.current.error_rate)}</span><span className="cell-secondary">{formatRate(item.previous.error_rate)}</span>
              {item.changes.error_rate.delta_pp !== null && <span className={`cell-delta ${item.changes.error_rate.delta_pp > 0 ? 'delta-bad' : ''}`}>{formatSignedPp(item.changes.error_rate.delta_pp)}</span>}</td>
            <td><span className="cell-primary">{formatMoney(item.current.spend)}</span><span className="cell-secondary">{formatMoney(item.previous.spend)}</span>
              {item.changes.spend.relative !== null && <span className="cell-delta">{formatSignedPercent(item.changes.spend.relative)}</span>}</td>
            <td><span className="cell-primary">{formatCount(item.current.requests, true)}</span><span className="cell-secondary">{formatCount(item.previous.requests, true)}</span></td>
            <td>{item.changes.error_rate.ratio === null ? 'No comparison' : <span className={item.changes.error_rate.delta > 0 ? 'trend-up-bad' : 'trend-neutral'}>
              {item.changes.error_rate.ratio.toFixed(1)}x rate</span>}</td>
          </tr>)}
          {!visible.length && <tr><td className="empty-cell" colSpan="7">No services match this status filter.</td></tr>}
        </tbody>
      </table>
    </div>
    <div className="table-pagination" aria-label="Table pagination">
      <p>Showing {rangeStart}–{rangeEnd} of {filtered.length} services</p>
      {pageCount > 1 && <div><button type="button" className="button button-secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous page</button>
        <span aria-live="polite">Page {page + 1} of {pageCount}</span>
        <button type="button" className="button button-secondary" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>Next page</button></div>}
    </div>
  </section>;
}
