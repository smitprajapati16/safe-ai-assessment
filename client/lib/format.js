import { APP_CONFIG } from '../../shared/config.js';

export const LOCALE = APP_CONFIG.locale;
const integer = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 });

export function formatServiceName(service) {
  if (!service) return '';
  return service.split('-').map((word) => word === 'api' ? 'API' : `${word[0].toUpperCase()}${word.slice(1)}`).join('-');
}

export function formatCount(value, useCompact = false) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Not available';
  return (useCompact ? compact : integer).format(value);
}

export function formatMoney(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Not available';
  return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: APP_CONFIG.currency,
    minimumFractionDigits: Math.abs(value) < 1000 ? 2 : 0,
    maximumFractionDigits: Math.abs(value) < 1000 ? 2 : 0 }).format(value);
}

export function formatRate(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Not available';
  const fractionDigits = value < 0.01 ? 3 : value < 0.1 ? 2 : 1;
  return new Intl.NumberFormat(LOCALE, { style: 'percent', minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits }).format(value);
}

export function formatSignedPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'No comparison';
  const formatted = new Intl.NumberFormat(LOCALE, { style: 'percent', signDisplay: 'always',
    minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
  return formatted.replace('-0.0%', '0.0%');
}

export function formatSignedPp(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'No comparison';
  const amount = new Intl.NumberFormat(LOCALE, { signDisplay: 'always', minimumFractionDigits: 2,
    maximumFractionDigits: 2 }).format(value);
  return `${amount} pp`;
}

export function formatLatency(value) {
  return value === null || value === undefined || !Number.isFinite(value)
    ? 'Not available' : `${integer.format(value)} ms`;
}

export function formatDate(isoDate, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!isoDate) return 'Not available';
  return new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: 'UTC' })
    .format(new Date(`${isoDate}T00:00:00.000Z`));
}

export function formatWindow(window) {
  if (!window) return 'No comparison window';
  return `${formatDate(window.from)}\u2013${formatDate(window.to)}`;
}

export function formatCompactValue(value, metric) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Not available';
  if (metric === 'error_rate') return formatRate(value);
  if (metric === 'spend') return formatMoney(value);
  if (metric === 'p95_ms') return formatLatency(value);
  return compact.format(value);
}

export function relativeRatio(value) {
  return value === null || value === undefined || !Number.isFinite(value) ? 'No comparison' : `${value.toFixed(1)}x`;
}
