export default function ScrapeControls({ scraping, scrapeStatus, lastRunSuccess, onTrigger }) {
  const formatTime = (iso) => {
    if (!iso) return '从未运行';
    try {
      const d = new Date(iso);
      return d.toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const dotClass = scraping ? 'running' : lastRunSuccess === false ? 'error' : lastRunSuccess ? 'ok' : '';

  return (
    <div className="status-bar">
      <span className={`status-dot ${dotClass}`} />
      <span>
        上次抓取: {formatTime(scrapeStatus?.lastRunAt)}
        {scraping && ' (抓取中...)'}
        {lastRunSuccess === false && ' (失败)'}
      </span>
      <button
        className="btn btn-primary"
        onClick={onTrigger}
        disabled={scraping}
        style={{ marginLeft: 'auto' }}
      >
        {scraping ? '抓取中...' : '立即抓取'}
      </button>
    </div>
  );
}
