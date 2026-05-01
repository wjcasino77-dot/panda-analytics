import { useState } from 'react';
import { triggerPush, testBot, discoverChat } from '../api/client';

export default function PushManager({ onBack }) {
  const [pushing, setPushing] = useState(false);
  const [pushResult, setPushResult] = useState(null);
  const [testing, setTesting] = useState(false);
  const [botInfo, setBotInfo] = useState(null);
  const [chatList, setChatList] = useState(null);
  const [discovering, setDiscovering] = useState(false);

  const handleTrigger = async () => {
    setPushing(true);
    setPushResult(null);
    try {
      const res = await triggerPush();
      setPushResult({ ok: true, message: res.message || `成功推送 ${res.pushed?.length || 0} 个活动` });
    } catch (err) {
      setPushResult({ ok: false, message: err.message });
    }
    setPushing(false);
  };

  const handleTestBot = async () => {
    setTesting(true);
    setBotInfo(null);
    try {
      const res = await testBot();
      setBotInfo(res.bot || null);
    } catch (err) {
      setBotInfo(null);
    }
    setTesting(false);
  };

  const handleDiscoverChat = async () => {
    setDiscovering(true);
    setChatList(null);
    try {
      const res = await discoverChat();
      setChatList(res.chats || []);
    } catch (err) {
      setChatList([]);
    }
    setDiscovering(false);
  };

  return (
    <div className="card push-manager">
      <div className="push-manager-header">
        <h2>📢 推送管理</h2>
        <button className="btn btn-outline btn-sm" onClick={onBack}>← 返回</button>
      </div>

      <div className="push-actions">
        <div className="push-action-group">
          <h3>手动推送</h3>
          <p>立即抓取最新活动并推送到 Telegram 频道</p>
          <button className="btn btn-primary" onClick={handleTrigger} disabled={pushing}>
            {pushing ? '⏳ 推送中...' : '🚀 立即推送'}
          </button>
          {pushResult && (
            <div className={`push-toast ${pushResult.ok ? 'toast-success' : 'toast-error'}`}>
              {pushResult.ok ? `✅ ${pushResult.message}` : `❌ ${pushResult.message}`}
            </div>
          )}
        </div>

        <div className="push-action-group">
          <h3>测试机器人</h3>
          <p>检查 Telegram 机器人连接是否正常</p>
          <button className="btn btn-outline" onClick={handleTestBot} disabled={testing}>
            {testing ? '⏳ 测试中...' : '🤖 测试连接'}
          </button>
          {botInfo && (
            <div className="push-toast toast-success">
              ✅ 机器人 @{botInfo.username || botInfo.first_name} 在线
            </div>
          )}
          {botInfo === null && testing === false && (
            <div className="push-toast toast-error">❌ 机器人连接失败，请检查 TELEGRAM_BOT_TOKEN</div>
          )}
        </div>

        <div className="push-action-group">
          <h3>发现频道</h3>
          <p>获取机器人可发送的频道/群组列表（将机器人加入频道后使用）</p>
          <button className="btn btn-outline" onClick={handleDiscoverChat} disabled={discovering}>
            {discovering ? '⏳ 扫描中...' : '📡 扫描频道'}
          </button>
          {chatList && chatList.length > 0 && (
            <div className="push-chat-list">
              <h4>发现以下频道/群组：</h4>
              <table>
                <thead>
                  <tr>
                    <th>Chat ID</th>
                    <th>名称</th>
                    <th>类型</th>
                  </tr>
                </thead>
                <tbody>
                  {chatList.map(chat => (
                    <tr key={chat.id}>
                      <td><code>{chat.id}</code></td>
                      <td>{chat.title}</td>
                      <td>{chat.type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="push-hint">
                将 Chat ID 填入 <code>.env</code> 的 <code>TELEGRAM_CHAT_ID</code>
              </p>
            </div>
          )}
          {chatList && chatList.length === 0 && (
            <div className="push-toast toast-error">
              ❌ 未发现频道。请先将机器人加入频道/群组，然后重试。
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
