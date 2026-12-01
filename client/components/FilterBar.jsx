import { useEffect, useState } from 'react';
import { formatDate, formatServiceName } from '../lib/format.js';
import { CustomSelect } from './CustomSelect.jsx';

const RANGE_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
];

function initialOpen() {
  return typeof window === 'undefined' || window.matchMedia('(min-width: 48em)').matches;
}

export function FilterBar({ services, filters, onChange, onReset, searchDraft, onSearchDraft, effectiveWindow, asOf, clamped }) {
  const [open, setOpen] = useState(initialOpen);
  const [desktop, setDesktop] = useState(initialOpen);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 48em)');
    const sync = () => { setDesktop(query.matches); setOpen(query.matches); };
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  const choosePreset = (days) => {
    if (days === 'custom') { onChange({ ...filters, preset: 'custom' }); return; }
    if (!asOf) return;
    const length = Number(days);
    const end = asOf;
    const startDate = new Date(`${end}T00:00:00.000Z`);
    startDate.setUTCDate(startDate.getUTCDate() - length + 1);
    const start = startDate.toISOString().slice(0, 10);
    onChange({ ...filters, from: start, to: end, preset: String(days) });
  };

  const onDate = (key, value) => onChange({ ...filters, [key]: value, preset: 'custom' });
  const active = [filters.service && formatServiceName(services.find((service) => service === filters.service)),
    effectiveWindow && `${formatDate(effectiveWindow.from, { month: 'short', day: 'numeric' })}–${formatDate(effectiveWindow.to)}`,
    filters.q && `Search: ${filters.q}`].filter(Boolean).join(', ') || 'All services, Last 7 days';

  return <details className="filter-sheet" open={open} onToggle={(event) => { if (!desktop) setOpen(event.currentTarget.open); }}>
    <summary>
      <span>Filters</span><span className="filter-summary">{active}</span>
      <span className="summary-chevron" aria-hidden="true">⌄</span>
    </summary>
    <div className="filter-controls">
      <div className="filter-control">
        <label id="service-filter-label" htmlFor="service-filter">Service</label>
        <CustomSelect id="service-filter" labelId="service-filter-label" value={filters.service}
          options={[{ value: '', label: 'All services' }, ...services.map((service) => ({ value: service, label: formatServiceName(service) }))]}
          onChange={(value) => onChange({ ...filters, service: value })} />
      </div>
      <div className="filter-control">
        <label id="range-preset-label" htmlFor="range-preset">Date range</label>
        <CustomSelect id="range-preset" labelId="range-preset-label" value={filters.preset || '7'}
          options={RANGE_OPTIONS} onChange={choosePreset} />
      </div>
      <div className="filter-control date-field">
        <label htmlFor="from-date">From</label>
        <input id="from-date" type="date" value={filters.from || effectiveWindow?.from || ''}
          max={filters.to || effectiveWindow?.to || asOf} onChange={(event) => onDate('from', event.target.value)} />
      </div>
      <div className="filter-control date-field">
        <label htmlFor="to-date">To</label>
        <input id="to-date" type="date" value={filters.to || effectiveWindow?.to || ''}
          min={filters.from || effectiveWindow?.from || undefined} max={asOf}
          onChange={(event) => onDate('to', event.target.value)} />
      </div>
      <div className="filter-control search-control">
        <label htmlFor="service-search">Search services or regions</label>
        <input id="service-search" type="search" value={searchDraft} onChange={(event) => onSearchDraft(event.target.value)}
          placeholder="Search by name or region" autoComplete="off" />
      </div>
      <button type="button" className="button button-secondary reset-button" onClick={onReset}>Reset filters</button>
      {clamped && (clamped.from || clamped.to) && <p className="range-notice" role="status">Dates outside the available data were clamped to the dataset range.</p>}
    </div>
  </details>;
}
