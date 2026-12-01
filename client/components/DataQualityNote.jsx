import { formatDate, formatMoney } from '../lib/format.js';

function issueDescription(issue, affected) {
  const date = affected?.date ? formatDate(affected.date) : 'Unknown date';
  const service = affected?.service || 'Unknown service';
  if (issue.type === 'exact_duplicate') return `${date}, ${service}: an exact repeated observation was counted once.`;
  if (issue.type === 'label_collision') return `${date}, ${service}: conflicting case-folded label was quarantined.`;
  if (issue.type === 'missing_day') return `${date}, ${service}: missing service-day; no value was invented.`;
  if (issue.type === 'missing_p95') return `${date}, ${service}: p95 is null and omitted only from latency calculations.`;
  if (issue.type === 'negative_cost') return `${date}, ${service}: ${formatMoney(affected.cost_usd)} excluded from spend; requests and errors remain.`;
  return `${date}, ${service}: malformed row excluded from calculations.`;
}

export function DataQualityNote({ issues }) {
  const occurrences = issues.reduce((total, issue) => total + issue.count, 0);
  return <section className="quality-section" aria-labelledby="quality-heading">
    <details className="quality-details">
      <summary id="quality-heading">{occurrences} data issues handled <span className="summary-chevron" aria-hidden="true">⌄</span></summary>
      <ul>{issues.flatMap((issue) => issue.affected.map((affected, index) => <li key={`${issue.type}-${affected.date}-${affected.service}-${index}`}>
        <strong>{issue.type.replaceAll('_', ' ')}</strong><span>{issueDescription(issue, affected.row ?? affected)}</span>
        <small>{issue.treatment}</small>
      </li>))}</ul>
    </details>
  </section>;
}
