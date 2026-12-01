const statusText = {
  critical: 'Critical', watch: 'Watch', healthy: 'Healthy', not_enough_data: 'Not enough data',
};

export function StatusBadge({ status }) {
  const value = statusText[status] ?? 'Not enough data';
  return <span className={`status-badge status-${status}`}>
    <svg aria-hidden="true" viewBox="0 0 16 16" focusable="false">
      {status === 'critical' && <><path d="M8 1.5 14.4 13H1.6L8 1.5Z" /><path d="M8 5.4v3.3m0 2.1v.1" /></>}
      {status === 'watch' && <><path d="M8 2.2 14.1 13H1.9L8 2.2Z" /><path d="M8 5.8v3m0 1.7v.1" /></>}
      {status === 'healthy' && <><circle cx="8" cy="8" r="6" /><path d="m5.2 8.1 1.8 1.8 3.8-4" /></>}
      {status === 'not_enough_data' && <><circle cx="8" cy="8" r="6" /><path d="M8 7.1v3m0-5v.1" /></>}
    </svg>
    {value}
  </span>;
}
