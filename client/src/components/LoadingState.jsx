export default function LoadingState() {
  return (
    <div>
      <div className="summary-grid" style={{ marginBottom: 20 }}>
        {[1, 2, 3].map(i => (
          <div key={i} className="summary-card">
            <div className="skeleton" style={{ height: 14, width: 60, margin: '0 auto 12px' }} />
            <div className="skeleton" style={{ height: 32, width: 80, margin: '0 auto 8px' }} />
            <div className="skeleton" style={{ height: 12, width: 100, margin: '0 auto' }} />
          </div>
        ))}
      </div>
      <div className="card">
        <div className="skeleton" style={{ height: 16, width: 200, marginBottom: 16 }} />
        <div className="skeleton" style={{ height: 320, width: '100%' }} />
      </div>
      <div className="card">
        <div className="skeleton" style={{ height: 16, width: 200, marginBottom: 16 }} />
        <div className="skeleton" style={{ height: 200, width: '100%' }} />
      </div>
    </div>
  );
}
