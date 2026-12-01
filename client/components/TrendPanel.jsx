import { useEffect, useMemo, useRef, useState } from 'react';
import { formatCompactValue, formatDate, formatServiceName } from '../lib/format.js';
import { APP_CONFIG } from '../../shared/config.js';

const HEIGHT = 196;
const PLOT = { left: 60, right: 76, top: 22, bottom: 32 };

function isWeekend(isoDate) {
  const day = new Date(`${isoDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 || day === 6;
}

function coordinates(points, maximum, width, leftPad, rightPad) {
  const plotWidth = width - leftPad - rightPad;
  const plotHeight = HEIGHT - PLOT.top - PLOT.bottom;
  return points.map((point, index) => ({
    ...point,
    x: leftPad + (points.length <= 1 ? plotWidth / 2 : index * plotWidth / (points.length - 1)),
    y: point.value === null ? null : PLOT.top + plotHeight - point.value / maximum * plotHeight,
  }));
}

function pathFor(points) {
  let path = '';
  let open = false;
  for (const point of points) {
    if (point.y === null) { open = false; continue; }
    path += `${open ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)} `;
    open = true;
  }
  return path.trim();
}

function axisValue(metric, ratio, maximum) {
  return formatCompactValue(maximum * ratio, metric);
}

function SvgSeries({ points, metric, label, colorClass, incidentStart, hovered, onHover, describedBy, width }) {
  const values = points.map((point) => point.value).filter((value) => value !== null);
  const maximum = Math.max(...values, 0.000001) * 1.08;
  const compact = width < 520;
  const leftPad = compact ? 50 : PLOT.left;
  const rightPad = compact ? 16 : PLOT.right;
  const chartWidth = points.length > 35
    ? Math.max(width, points.length * 18 + leftPad + rightPad)
    : Math.max(240, width);
  const plotted = coordinates(points, maximum, chartWidth, leftPad, rightPad);
  const plotWidth = chartWidth - leftPad - rightPad;
  const plotHeight = HEIGHT - PLOT.top - PLOT.bottom;
  const slotWidth = plotWidth / Math.max(1, points.length - 1);
  const maxTicks = compact ? 3 : 7;
  const tickStep = Math.max(1, Math.ceil(points.length / maxTicks));
  const lastIndex = plotted.length - 1;
  const eventIndex = points.findIndex((point) => point.date === incidentStart);
  const eventNearRight = eventIndex >= 0 && eventIndex >= points.length - 3;
  const hoverPoint = hovered === null ? null : plotted[hovered];
  return <svg className="series-chart" width={chartWidth} height={HEIGHT} viewBox={`0 0 ${chartWidth} ${HEIGHT}`} role="group"
    aria-label={`${label} daily series, ${formatDate(points[0]?.date)} through ${formatDate(points.at(-1)?.date)}`} aria-describedby={describedBy}>
    {[0, 0.5, 1].map((ratio) => {
      const y = PLOT.top + plotHeight * (1 - ratio);
      return <g key={ratio} className="chart-gridline"><line x1={leftPad} x2={chartWidth - rightPad} y1={y} y2={y} />
        <text x={leftPad - 8} y={y + 4} textAnchor="end">{axisValue(metric, ratio, maximum)}</text></g>;
    })}
    {plotted.map((point) => {
      if (!isWeekend(point.date)) return null;
      const bandLeft = Math.max(leftPad, point.x - slotWidth / 2);
      const bandRight = Math.min(chartWidth - rightPad, point.x + slotWidth / 2);
      const bandWidth = Math.max(0, bandRight - bandLeft);
      return bandWidth > 0 && <rect key={`weekend-${point.date}`}
        className="weekend-band" x={bandLeft} y={PLOT.top} width={bandWidth} height={plotHeight} />;
    })}
    <line className={`series-baseline ${colorClass}`} x1={leftPad} x2={chartWidth - rightPad}
      y1={PLOT.top + plotHeight} y2={PLOT.top + plotHeight} />
    {eventIndex >= 0 && <g className="incident-marker"><line x1={plotted[eventIndex].x} x2={plotted[eventIndex].x}
      y1={PLOT.top} y2={PLOT.top + plotHeight} /><text x={plotted[eventIndex].x + (eventNearRight ? -5 : 5)}
        textAnchor={eventNearRight ? 'end' : 'start'} y={PLOT.top + 12}>Incident signal</text></g>}
    {hoverPoint?.y !== null && hoverPoint && <line className="crosshair" x1={hoverPoint.x} x2={hoverPoint.x}
      y1={PLOT.top} y2={PLOT.top + plotHeight} />}
    <path className={`series-line ${colorClass}`} d={pathFor(plotted)} />
    {plotted.map((point, index) => point.value !== null && <g key={point.date}>
      <circle className="chart-hit-target" cx={point.x} cy={point.y} r="22" tabIndex="0" role="button"
        aria-label={`${formatDate(point.date)}: ${formatCompactValue(point.value, metric)}`}
        onPointerEnter={() => onHover(index)} onFocus={() => onHover(index)} onBlur={() => onHover(null)} />
      <circle className={`series-point ${colorClass}${hovered === index ? ' is-active' : ''}`}
        cx={point.x} cy={point.y} r={hovered === index ? 5 : 3.5} />
    </g>)}
    {plotted.map((point, index) => {
      const crowdedPenultimate = index === lastIndex - 1 && index % tickStep === 0;
      if (crowdedPenultimate || (index % tickStep !== 0 && index !== lastIndex)) return null;
      return <text key={`date-${point.date}`} className="chart-date" x={point.x} y={HEIGHT - 8}
        textAnchor={index === 0 ? 'start' : index === lastIndex ? 'end' : 'middle'}>
        {new Intl.DateTimeFormat(APP_CONFIG.locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
          .format(new Date(`${point.date}T00:00:00.000Z`))}</text>;
    })}
    {!compact && <text className={`series-end-label ${colorClass}`} x={chartWidth - rightPad + 8}
      y={plotted.at(-1)?.y ?? PLOT.top + plotHeight / 2 + 4}>{label}</text>}
  </svg>;
}

export function TrendPanel({ requests, errors, windowLabel, incidentStart, selectedService, takeaway }) {
  const [hovered, setHovered] = useState(null);
  const [showTable, setShowTable] = useState(false);
  const [width, setWidth] = useState(760);
  const chartContainer = useRef(null);
  useEffect(() => {
    if (!chartContainer.current || !window.ResizeObserver) return undefined;
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0].contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(chartContainer.current);
    return () => observer.disconnect();
  }, []);
  const points = useMemo(() => requests.map((point, index) => ({ ...point, errorRate: errors[index]?.value ?? null })), [requests, errors]);
  const summary = incidentStart && points.some((point) => point.date === incidentStart)
    ? `Incident signal begins ${formatDate(incidentStart)}.` : 'The incident signal began before this comparison window.';
  const active = hovered === null ? null : points[hovered];

  return <section className="trend-section" aria-labelledby="trend-heading">
    <div className="section-heading trend-heading-row">
      <div><h2 id="trend-heading">Daily service trend</h2>
        <p>{windowLabel}. Matched current and previous windows are shown above.</p></div>
      <button type="button" className="text-button" aria-pressed={showTable} onClick={() => setShowTable(!showTable)}>
        {showTable ? 'Show charts' : 'View as table'}
      </button>
    </div>
    {incidentStart && <p className="incident-context">{summary}</p>}
    {showTable ? <div className="chart-table-wrap"><table className="chart-table">
      <caption className="visually-hidden">Daily requests and error rate for {selectedService || 'all services'}</caption>
      <thead><tr><th scope="col">Date</th><th scope="col">Requests</th><th scope="col">Error rate</th></tr></thead>
      <tbody>{points.map((point) => <tr key={point.date}><th scope="row">{formatDate(point.date)}</th>
        <td>{formatCompactValue(point.value, 'requests')}</td><td>{formatCompactValue(point.errorRate, 'error_rate')}</td></tr>)}</tbody>
    </table></div> : <div className="trend-charts" ref={chartContainer} aria-describedby="trend-summary">
      <p id="trend-summary" className="visually-hidden">{selectedService ? `${formatServiceName(selectedService)}: ` : ''}{takeaway} {summary}</p>
      <div className="chart-viewport" role="region" aria-label="Scrollable aligned charts" tabIndex="0"><div className="chart-stack">
        <div className="chart-panel">
          <h3>Requests <span>per day</span></h3>
          <SvgSeries points={requests} metric="requests" label="Requests" colorClass="requests-series"
            incidentStart={incidentStart} hovered={hovered} onHover={setHovered} describedBy="trend-summary" width={width} />
        </div>
        <div className="chart-panel">
          <h3>Error rate <span>per day</span></h3>
          <SvgSeries points={points.map((point) => ({ date: point.date, value: point.errorRate }))} metric="error_rate"
            label="Error rate" colorClass="errors-series" incidentStart={incidentStart}
            hovered={hovered} onHover={setHovered} describedBy="trend-summary" width={width} />
        </div>
      </div></div>
      <p className="chart-tooltip" aria-live="polite">{active ? `${formatDate(active.date)}: ${formatCompactValue(active.value, 'requests')} requests; ${formatCompactValue(active.errorRate, 'error_rate')} error rate.` : 'Focus or point to a chart point for its exact value.'}</p>
    </div>}
  </section>;
}
