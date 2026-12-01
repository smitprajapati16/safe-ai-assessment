import { formatCount, formatMoney, formatRate, formatServiceName, formatSignedPercent, formatSignedPp } from '../lib/format.js';
import { StatusBadge } from './StatusBadge.jsx';

function DecisionNumber({ label, value, comparison, detail, meaning, tone = 'neutral' }) {
  return <article className="decision-number">
    <h2>{label}</h2>
    <div className="decision-value-row"><p className="decision-value">{value}</p>{comparison && <p className={`delta delta-${tone}`}>{comparison}</p>}</div>
    {detail && <p className="decision-detail">{detail}</p>}
    <p className="decision-meaning">{meaning}</p>
  </article>;
}

export function DecisionNumbers({ summary }) {
  const counts = summary.service_counts;
  const attention = counts.critical + counts.watch;
  const total = summary.per_service.length;
  const error = summary.matched?.error_rate;
  const spend = summary.matched?.spend;
  const traffic = summary.matched?.requests;
  const otherRate = summary.excluding_critical_error_rate;
  const contributor = summary.biggest_error_contributor;
  const errorDetail = error
    ? `${formatRate(error.previous)} to ${formatRate(error.current)}, ${formatSignedPp(error.delta_pp)}, ${error.ratio === null ? 'no baseline' : `${error.ratio.toFixed(1)}x`}`
    : 'A comparison needs at least two days.';
  const spendDetail = spend
    ? `${formatMoney(spend.previous)} to ${formatMoney(spend.current)}, ${formatSignedPercent(spend.relative)}`
    : 'A comparison needs at least two days.';
  const contributorName = contributor ? `${contributor.service} added ${formatCount(contributor.additional_errors)} errors.` : 'No service added errors.';
  const outsideMeaning = otherRate
    ? `Outside Critical services, error rate moved ${formatRate(otherRate.previous)} to ${formatRate(otherRate.current)}.`
    : contributorName;
  const requestDetail = traffic ? `Matched traffic ${formatCount(traffic.previous, true)} to ${formatCount(traffic.current, true)} (${formatSignedPercent(traffic.relative)}).` : 'Traffic comparison unavailable.';
  const attentionNames = summary.per_service.filter((item) => ['critical', 'watch'].includes(item.status)).map((item) => formatServiceName(item.service));
  const attentionMeaning = attention === 0
    ? counts.not_enough_data ? 'There is not enough matched history to classify services.' : 'No service crossed a change threshold.'
    : `${attentionNames.join(', ')} ${attention === 1 ? 'is' : 'are'} the service${attention === 1 ? '' : 's'} crossing a change threshold.`;

  return <section className="decision-grid" aria-label="Decision numbers">
    <DecisionNumber label="Services needing attention" value={`${attention} of ${total}`}
      detail={`${counts.critical} critical, ${counts.watch} watch, ${counts.healthy} healthy${counts.not_enough_data ? `, ${counts.not_enough_data} not enough data` : ''}`}
      meaning={attention ? `${attentionNames.join(', ')} ${attention === 1 ? 'is' : 'are'} crossing an incident threshold.` : attentionMeaning}
      tone={attention ? 'bad' : 'neutral'} />
    <DecisionNumber label="Error rate" value={formatRate(error?.current)} comparison={error ? `${formatSignedPp(error.delta_pp)}, ${error.ratio?.toFixed(1) ?? '—'}x` : null}
      detail={errorDetail} meaning={outsideMeaning} tone={error?.delta > 0 ? 'bad' : 'neutral'} />
    <DecisionNumber label="Spend" value={formatMoney(spend?.current)} comparison={spend ? formatSignedPercent(spend.relative) : null}
      detail={spendDetail} meaning={`${requestDetail} Cost per 1,000 requests: ${formatMoney(summary.matched?.cost_per_1k?.current)}.`} tone="neutral" />
  </section>;
}
