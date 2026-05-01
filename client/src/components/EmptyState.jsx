export default function EmptyState({ onScrape, scraping }) {
  return (
    <div className="state-container">
      <div style={{ fontSize: 48, opacity: 0.3 }}>&#128202;</div>
      <h2>暂无留存数据</h2>
      <p>还没有抓取过数据。点击下方按钮触发首次抓取，或等待定时任务自动运行。</p>
      <button className="btn btn-primary" onClick={onScrape} disabled={scraping}>
        {scraping ? '抓取中...' : '立即抓取'}
      </button>
    </div>
  );
}
