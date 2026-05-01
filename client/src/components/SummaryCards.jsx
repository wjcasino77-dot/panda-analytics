export default function SummaryCards({ cohorts }) {
  if (!cohorts || cohorts.length === 0) {
    return (
      <div className="summary-grid">
        {['Day 1', 'Day 7', 'Day 30', '用户数'].map(label => (
          <div key={label} className="summary-card">
            <div className="label">{label}</div>
            <div className="value">--</div>
          </div>
        ))}
      </div>
    );
  }

  const latest = cohorts[0];
  const periods = latest.periods || [];

  const d1 = periods[1] != null ? periods[1] : null;
  const d7 = periods[7] != null ? periods[7] : null;
  const d30 = periods[30] != null ? periods[30] : null;

  const formatPct = (v) => v != null ? `${(v * 100).toFixed(1)}%` : '--';
  const formatNum = (n) => n != null ? n.toLocaleString() : '--';

  const metrics = [
    { label: 'Day 1 留存', value: formatPct(d1), sub: `最新: ${d1 != null ? `${(d1 * 100).toFixed(1)}%` : '--'}` },
    { label: 'Day 7 留存', value: formatPct(d7), sub: `最新: ${d7 != null ? `${(d7 * 100).toFixed(1)}%` : '--'}` },
    { label: 'Day 30 留存', value: formatPct(d30), sub: `最新: ${d30 != null ? `${(d30 * 100).toFixed(1)}%` : '--'}` },
    { label: '最新批次用户', value: formatNum(latest.size), sub: `日期: ${latest.label}` },
  ];

  return (
    <div className="summary-grid">
      {metrics.map(m => (
        <div key={m.label} className="summary-card">
          <div className="label">{m.label}</div>
          <div className="value">{m.value}</div>
          {m.sub && <div className="sub">{m.sub}</div>}
        </div>
      ))}
    </div>
  );
}
