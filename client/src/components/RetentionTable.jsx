function retentionColor(value) {
  if (value == null) return 'transparent';
  const hue = Math.round(value * 120);
  return `hsl(${hue}, 50%, 88%)`;
}

function formatCell(value) {
  if (value == null) return '---';
  if (value >= 0 && value <= 1) {
    return `${(value * 100).toFixed(1)}%`;
  }
  return `${value}`;
}

export default function RetentionTable({ cohorts }) {
  if (!cohorts || cohorts.length === 0) {
    return (
      <div className="card">
        <h2>留存明细</h2>
        <div className="state-container" style={{ minHeight: 200 }}>
          <p>暂无表格数据</p>
        </div>
      </div>
    );
  }

  const maxPeriods = Math.max(...cohorts.map(c => (c.periods || []).length));
  const periodHeaders = Array.from({ length: maxPeriods }, (_, i) => `Day ${i}`);

  return (
    <div className="card">
      <h2>留存明细</h2>
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th style={{ position: 'sticky', left: 0, zIndex: 2, background: '#f5f6fa' }}>日期</th>
              <th style={{ textAlign: 'right' }}>用户数</th>
              {periodHeaders.map(h => (
                <th key={h} style={{ textAlign: 'right', minWidth: 70 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cohorts.map((cohort, i) => (
              <tr key={i}>
                <td style={{ position: 'sticky', left: 0, background: '#fff', fontWeight: 500, zIndex: 1 }}>
                  {cohort.label}
                </td>
                <td style={{ textAlign: 'right', fontWeight: 500 }}>
                  {cohort.size != null ? cohort.size.toLocaleString() : '--'}
                </td>
                {(cohort.periods || []).map((val, j) => (
                  <td
                    key={j}
                    style={{
                      textAlign: 'right',
                      background: retentionColor(val),
                      fontWeight: val != null && j > 0 ? 500 : 400,
                    }}
                  >
                    {formatCell(val)}
                  </td>
                ))}
                {Array.from({ length: maxPeriods - (cohort.periods || []).length }, (_, j) => (
                  <td key={`empty-${j}`} style={{ textAlign: 'right', color: '#d1d5db' }}>---</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
