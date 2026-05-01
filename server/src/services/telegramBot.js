const config = require('../config');
const fs = require('fs');
const path = require('path');

const DEFAULT_API_BASE = `https://api.telegram.org/bot${config.telegram.botToken}`;
const CHANNEL_FILE = path.resolve(__dirname, '../../data/push-admin.json');

function getPlatformBotToken(platform) {
  if (!platform) return null;
  try {
    if (!fs.existsSync(CHANNEL_FILE)) return null;
    const data = JSON.parse(fs.readFileSync(CHANNEL_FILE, 'utf-8'));
    return data._botTokens?.[platform] || null;
  } catch { return null; }
}

function getApiBase(platform) {
  const token = getPlatformBotToken(platform);
  if (token) return `https://api.telegram.org/bot${token}`;
  return DEFAULT_API_BASE;
}

function getDefaultChatId() {
  return config.telegram.chatId;
}

function getStoredChannels(platform) {
  try {
    if (!fs.existsSync(CHANNEL_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(CHANNEL_FILE, 'utf-8'));
    const channels = data._channels || [];
    if (platform) return channels.filter(c => !c.platform || c.platform === platform);
    return channels;
  } catch { return []; }
}

function getAllChatIds(platform) {
  const ids = [];
  // 默认 .env 配置的（没指定平台时才添加）
  if (!platform && config.telegram.chatId) {
    ids.push({ id: config.telegram.chatId, name: '默认频道（.env）', builtin: true });
  }
  // 后台存储的附加频道（按平台过滤）
  const stored = getStoredChannels(platform);
  for (const ch of stored) {
    if (ch.enabled !== false && ch.chatId) {
      ids.push({ id: ch.chatId, name: ch.name || ch.chatId, builtin: false, platform: ch.platform });
    }
  }
  return ids;
}

async function sendMessage(text, parseMode = 'HTML', targetChatId, platform) {
  const targets = targetChatId ? [{ id: targetChatId, name: '指定' }] : getAllChatIds(platform);
  if (targets.length === 0) {
    console.log('[TG] 未配置任何 Telegram Chat ID，跳过消息发送');
    return null;
  }

  const results = [];
  for (const t of targets) {
    const payload = {
      chat_id: t.id,
      text,
      parse_mode: parseMode,
      disable_web_page_preview: true,
    };
    try {
      const resp = await fetch(`${getApiBase(platform || t.platform)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await resp.json();
      if (!result.ok) {
        console.error(`[TG] 消息发送失败 (${t.name}): ${result.description}`);
        results.push({ chatId: t.id, name: t.name, ok: false, error: result.description });
      } else {
        results.push({ chatId: t.id, name: t.name, ok: true });
        console.log(`[TG] 消息已发送到: ${t.name}`);
      }
    } catch (err) {
      console.error(`[TG] 消息发送异常 (${t.name}): ${err.message}`);
      results.push({ chatId: t.id, name: t.name, ok: false, error: err.message });
    }
  }
  return results;
}

async function sendPhoto(imageBuffer, caption = '', parseMode = 'HTML', targetChatId, platform) {
  const targets = targetChatId ? [{ id: targetChatId, name: '指定' }] : getAllChatIds(platform);
  if (targets.length === 0) {
    console.log('[TG] 未配置任何 Telegram Chat ID，跳过图片发送');
    return null;
  }

  const results = [];
  for (const t of targets) {
    try {
      const form = new FormData();
      form.append('chat_id', t.id);
      form.append('photo', new Blob([imageBuffer], { type: 'image/png' }), 'activity.png');
      if (caption) {
        form.append('caption', caption);
        form.append('parse_mode', parseMode);
      }
      const resp = await fetch(`${getApiBase(platform || t.platform)}/sendPhoto`, {
        method: 'POST',
        body: form,
      });
      let result;
      try { result = await resp.json(); } catch {
        const text = await resp.text().catch(() => '');
        throw new Error(`HTTP ${resp.status}: ${text.slice(0, 200) || '空响应'}`);
      }
      if (!result.ok) {
        console.error(`[TG] 图片发送失败 (${t.name}): ${result.description}`);
      } else {
        console.log(`[TG] 图片已发送到: ${t.name}`);
      }
      results.push({ chatId: t.id, name: t.name, ok: result.ok });
    } catch (err) {
      console.error(`[TG] 图片发送异常 (${t.name}): ${err.message}`);
      results.push({ chatId: t.id, name: t.name, ok: false, error: err.message });
    }
  }
  return results;
}

async function getUpdates(limit = 100) {
  try {
    // 不加 offset 以获取所有可用更新（但 Telegram 会自动标记已返回的更新）
    // 同时监听 my_chat_member 事件（机器人被拉入/移出群组/频道时触发）
    const resp = await fetch(`${DEFAULT_API_BASE}/getUpdates?limit=${limit}&allowed_updates=["message","channel_post","my_chat_member","chat_member"]`,
      { method: 'GET' }
    );
    const result = await resp.json();
    if (result.ok && result.result.length > 0) {
      const chats = new Map();
      for (const update of result.result) {
        // 普通消息 / 频道消息
        const msg = update.message || update.channel_post;
        if (msg && msg.chat) {
          const chat = msg.chat;
          chats.set(chat.id, {
            id: chat.id,
            title: chat.title || `${chat.first_name || ''} ${chat.last_name || ''}`.trim() || '未知',
            type: chat.type,
          });
        }
        // 机器人被拉入群组/频道事件
        const memberUpdate = update.my_chat_member || update.chat_member;
        if (memberUpdate && memberUpdate.chat) {
          const chat = memberUpdate.chat;
          const status = memberUpdate.new_chat_member?.status || '';
          // 只收录机器人还在的群组/频道
          if (['member', 'administrator', 'creator'].includes(status)) {
            chats.set(chat.id, {
              id: chat.id,
              title: chat.title || `${chat.first_name || ''} ${chat.last_name || ''}`.trim() || '未知',
              type: chat.type,
            });
          }
        }
      }
      return Array.from(chats.values());
    }
    return [];
  } catch (err) {
    console.error(`[TG] 获取更新失败: ${err.message}`);
    return [];
  }
}

async function testConnection() {
  try {
    const resp = await fetch(`${DEFAULT_API_BASE}/getMe`);
    const result = await resp.json();
    return result.ok ? result.result : null;
  } catch (err) {
    console.error(`[TG] 连接测试失败: ${err.message}`);
    return null;
  }
}

/**
 * 频道 CRUD — 存储到 push-admin.json
 */
function loadChannels() {
  try {
    if (!fs.existsSync(CHANNEL_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(CHANNEL_FILE, 'utf-8'));
    return data._channels || [];
  } catch { return []; }
}

function saveChannels(channels) {
  try {
    const data = JSON.parse(fs.readFileSync(CHANNEL_FILE, 'utf-8'));
    data._channels = channels;
    fs.writeFileSync(CHANNEL_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch { return false; }
}

function addChannel(chatId, name, platform) {
  const channels = loadChannels();
  if (channels.find(c => c.chatId === chatId && (!platform || c.platform === platform))) throw new Error('该频道已存在');
  channels.push({ chatId, name: name || chatId, platform: platform || '', enabled: true, createdAt: new Date().toISOString() });
  return saveChannels(channels);
}

function removeChannel(chatId) {
  let channels = loadChannels();
  const len = channels.length;
  channels = channels.filter(c => c.chatId !== chatId);
  if (channels.length === len) throw new Error('频道未找到');
  return saveChannels(channels);
}

function updateChannel(chatId, updates) {
  const channels = loadChannels();
  const ch = channels.find(c => c.chatId === chatId);
  if (!ch) throw new Error('频道未找到');
  Object.assign(ch, updates);
  return saveChannels(channels);
}

async function resolveChat(usernameOrId) {
  try {
    const identifier = String(usernameOrId).replace('@', '');
    const resp = await fetch(`${DEFAULT_API_BASE}/getChat?chat_id=${encodeURIComponent(identifier)}`, { method: 'GET' });
    const result = await resp.json();
    if (result.ok && result.result) {
      return {
        id: result.result.id,
        title: result.result.title || `${result.result.first_name || ''} ${result.result.last_name || ''}`.trim() || '未知',
        type: result.result.type,
      };
    }
    return null;
  } catch (err) {
    console.error(`[TG] 解析频道失败: ${err.message}`);
    return null;
  }
}

async function testChannel(chatId) {
  try {
    const result = await sendMessage('✅ 测试消息：机器人可以正常发送消息到此频道', 'HTML', chatId);
    if (result && result[0]) return { ok: result[0].ok, error: result[0].error || null };
    return { ok: false, error: '无响应' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = {
  sendMessage,
  sendPhoto,
  getUpdates,
  testConnection,
  getDefaultChatId,
  getAllChatIds,
  addChannel,
  removeChannel,
  updateChannel,
  loadChannels,
  resolveChat,
  testChannel,
};
