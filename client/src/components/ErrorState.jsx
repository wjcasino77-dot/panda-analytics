export default function ErrorState({ error, onRetry, backendOnline }) {
  const isBackendError = !backendOnline;

  return (
    <div className="state-container">
      <div style={{ fontSize: 48 }}>&#9888;&#65039;</div>
      {isBackendError ? (
        <>
          <h2>后端服务离线</h2>
          <p>无法连接到后端服务 (localhost:3001)。请确认后端已经启动。</p>
          <button className="btn btn-outline" onClick={onRetry}>重试连接</button>
        </>
      ) : (
        <>
          <h2>出错了</h2>
          <p>{error?.message || '发生了未知错误'}</p>
          <button className="btn btn-outline" onClick={onRetry}>重试</button>
        </>
      )}
    </div>
  );
}
