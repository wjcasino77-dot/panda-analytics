import { useMemo, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer,
} from 'recharts';

const COLORS = [
  '#4f6ef7', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1',
];

function transformToChartData(cohorts, maxCohorts) {
  const displayCohorts = cohorts.slice(0, maxCohorts);
  const maxPeriods = Math.max(...displayCohorts.map(c => (c.periods || []).length));

  const dataPoints = [];
  for (let i = 0; i < maxPeriods; i++) {
    const point = { period: `Day ${i}` };
    for (const cohort of displayCohorts) {
      const label = cohort.label.length > 10 ? cohort.label.slice(0, 10) : cohort.label;
      point[label] = cohort.periods[i] != null ? cohort.periods[i] * 100 : null;
    }
    dataPoints.push(point);
  }
  return dataPoints;
}

export default function RetentionChart({ cohorts }) {
  const [showAll, setShowAll] = useState(false);

  const maxCohorts = showAll ? Infinity : 10;
  const chartData = useMemo(() => transformToChartData(cohorts || [], maxCohorts), [cohorts, maxCohorts]);

  const displayCohorts = (cohorts || []).slice(0, maxCohorts);

  if (!cohorts || cohorts.length === 0) {
    return (
      <div className="card">
        <h2>留存趋势</h2>
        <div className="state-container" style={{ minHeight: 300 }}>
          <p>暂无图表数据</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>留存趋势</h2>
        {cohorts.length > 10 && (
          <button className="btn btn-outline" onClick={() => setShowAll(!showAll)}
            style={{ padding: '4px 12px', fontSize: 12 }}>
            {showAll ? `显示最近10条` : `显示全部 (${cohorts.length}条)`}
          </button>
        )}
      </div>
      <div className="chart-wrapper">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis
              dataKey="period"
              tick={{ fontSize: 12, fill: '#6b7280' }}
              tickLine={false}
            />
            <YAxis
              domain={[0, 100]}
              tick={{ fontSize: 12, fill: '#6b7280' }}
              tickLine={false}
              tickFormatter={v => `${v}%`}
            />
            <Tooltip
              formatter={(value) => value != null ? `${value.toFixed(1)}%` : '--'}
              contentStyle={{
                background: '#fff',
                border: '1px solid #e5e7eb',
                borderRadius: 8,
                fontSize: 13,
              }}
            />
            <Legend
              wrapperStyle={{ fontSize: 12 }}
            />
            {displayCohorts.map((cohort, idx) => {
              const label = cohort.label.length > 10 ? cohort.label.slice(0, 10) : cohort.label;
              return (
                <Line
                  key={label}
                  type="monotone"
                  dataKey={label}
                  stroke={COLORS[idx % COLORS.length]}
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
