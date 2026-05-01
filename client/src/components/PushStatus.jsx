import { useState, useEffect, useCallback } from 'react';
import { getPushStatus, testBot, discoverChat } from '../api/client';

function timeAgo(iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  return new Date(iso).toLocaleDateString('zh-CN');
}

export default function PushStatus({ onNavigate }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [botInfo, setBotInfo] = useState(null);
  const [testing, setTesting] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const s = await getPushStatus();
      setStatus(s);
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  const handleTestBot = async () => {
    setTesting(true);
    setBotInfo(null);
    try {
      const res = await testBot();
      setBotInfo(res.bot || { error: '连接失败' });
    } catch (err) {
      setBotInfo({ error: err.message });
    }
    setTesting(false);
  };

  return (
    <div className="card push-panel">
      <div className="push-panel-header">
        <h2>
          <span>📢 TG 官媒推送</span>
        </h2>
        <button className="btn btn-outline btn-sm" onClick={onNavigate}>
          管理推送
        </button>
      </div>

      {loading ? (
        <div className="push-skeleton" />
      ) : (
        <div className="push-summary">
          <div className="push-stat">
            <span className="push-stat-value">
              <span className={`status-dot ${status?.isPushing ? 'running' : status?.lastPushSuccess === false ? 'error' : status?.lastPushAt ? 'ok' : ''}`} />
            </span>
            <span className="push-stat-label">
              {status?.isPushing ? '推送中...' : status?.lastPushAt ? '上次已推送' : '尚未推送'}
            </span>
          </div>
          <div className="push-stat">
            <span className="push-stat-value">{status?.lastActivityCount ?? '—'}</span>
            <span className="push-stat-label">推送活动数</span>
          </div>
          <div className="push-stat">
            <span className="push-stat-value">{timeAgo(status?.lastPushAt)}</span>
            <span className="push-stat-label">上次推送</span>
          </div>
          <div className="push-stat-actions">
            <button className="btn btn-outline btn-sm" onClick={handleTestBot} disabled={testing}>
              {testing ? '测试中...' : '🤖 测试机器人'}
            </button>
          </div>
        </div>
      )}

      {botInfo && (
        <div className={`push-toast ${botInfo.error ? 'toast-error' : 'toast-success'}`}>
          {botInfo.error
            ? `❌ 机器人连接失败: ${botInfo.error}`
            : `✅ 机器人 @${botInfo.username || botInfo.first_name} 已连接`}
          <button className="toast-close" onClick={() => setBotInfo(null)}>×</button>
        </div>
      )}
    </div>
  );
}
