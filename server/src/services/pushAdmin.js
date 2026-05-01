const fs = require('fs');
const path = require('path');
const config = require('../config');

const ADMIN_FILE = path.join(config.storage.dir, 'push-admin.json');
const IMAGE_DIR = path.join(config.storage.dir, 'push-images');

function ensureImageDir() {
  if (!fs.existsSync(IMAGE_DIR)) {
    fs.mkdirSync(IMAGE_DIR, { recursive: true });
  }
}

function ensureDefaults() {
  if (!fs.existsSync(ADMIN_FILE)) {
    fs.writeFileSync(ADMIN_FILE, JSON.stringify({
      platforms: {},
      promotional: { manualActivities: [] },
    }, null, 2), 'utf-8');
  }
}

function load() {
  ensureDefaults();
  return JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf-8'));
}

function save(data) {
  fs.writeFileSync(ADMIN_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function ensureType(data) {
  if (!data.platforms) data.platforms = {};
  if (!data.promotional) data.promotional = { manualActivities: [] };
  if (!data.promotional.manualActivities) data.promotional.manualActivities = [];
  // 清理旧 promotional 数据（已迁移完毕）
  data.promotional.manualActivities = [];
  let dirty = false;
  // 确保每个平台的活动格式正确
  Object.keys(data.platforms).forEach(pkey => {
    if (!data.platforms[pkey].manualActivities) data.platforms[pkey].manualActivities = [];
    data.platforms[pkey].manualActivities.forEach(a => {
      if (!a.groups) {
        a.groups = [{ id: genId(), copy: a.copy || '', image: a.image || '' }];
        a.pushIndex = 0;
        delete a.copy;
        delete a.image;
        dirty = true;
      }
    });
  });
  if (dirty) save(data);
}

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function listPlatforms() {
  const data = load();
  ensureType(data);
  return Object.keys(data.platforms);
}

// ===== 活动 CRUD（按平台） =====

function getManualActivities(platform) {
  const data = load();
  ensureType(data);
  // null/undefined = 返回 default 平台（兼容旧数据）
  const target = platform || 'bx19';
  if (data.platforms[target]) {
    return data.platforms[target].manualActivities || [];
  }
  return [];
}

function addManualActivity(activity, platform) {
  if (!platform) platform = 'bx19';
  const data = load();
  ensureType(data);
  if (!data.platforms[platform]) {
    data.platforms[platform] = { manualActivities: [] };
  }
  const id = genId();
  const groupId = genId();
  data.platforms[platform].manualActivities.push({
    id,
    name: activity.name || '',
    type: activity.type || 'Custom',
    enabled: true,
    createdAt: new Date().toISOString(),
    pushIndex: 0,
    platform,
    groups: [
      { id: groupId, copy: activity.copy || '', image: '' },
    ],
  });
  save(data);
  return id;
}

function updateManualActivity(id, updates) {
  const data = load();
  ensureType(data);
  // 在所有平台中查找
  for (const pkey of Object.keys(data.platforms)) {
    const list = data.platforms[pkey].manualActivities || [];
    const idx = list.findIndex(a => a.id === id);
    if (idx !== -1) {
      const { groups, pushIndex, ...safe } = updates;
      Object.assign(list[idx], safe);
      save(data);
      return true;
    }
  }
  return false;
}

function deleteManualActivity(id) {
  const data = load();
  ensureType(data);
  for (const pkey of Object.keys(data.platforms)) {
    const list = data.platforms[pkey].manualActivities || [];
    const len = list.length;
    data.platforms[pkey].manualActivities = list.filter(a => a.id !== id);
    if (data.platforms[pkey].manualActivities.length !== len) {
      save(data);
      return;
    }
  }
}

// ===== 活动分组 =====

function getGroups(activityId) {
  const data = load();
  ensureType(data);
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (a) return a.groups || [];
  }
  return [];
}

function addGroup(activityId, copy) {
  const data = load();
  ensureType(data);
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a) continue;
    if (!a.groups) a.groups = [];
    const gid = genId();
    a.groups.push({ id: gid, copy: copy || '', image: '' });
    save(data);
    return gid;
  }
  return null;
}

function removeGroup(activityId, groupId) {
  const data = load();
  ensureType(data);
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a || !a.groups) continue;
    if (a.groups.length <= 1) return false;
    const removed = a.groups.find(g => g.id === groupId);
    a.groups = a.groups.filter(g => g.id !== groupId);
    if (removed?.image) {
      const p = path.join(IMAGE_DIR, removed.image);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    if (a.pushIndex >= a.groups.length) a.pushIndex = 0;
    save(data);
    return true;
  }
  return false;
}

function updateGroup(activityId, groupId, updates) {
  const data = load();
  ensureType(data);
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a || !a.groups) continue;
    const g = a.groups.find(x => x.id === groupId);
    if (!g) continue;
    Object.assign(g, updates);
    save(data);
    return true;
  }
  return false;
}

// ===== 图片上传 =====

function saveGroupImage(activityId, groupId, filename) {
  const data = load();
  ensureType(data);
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a || !a.groups) continue;
    const g = a.groups.find(x => x.id === groupId);
    if (!g) continue;
    // 只删除旧文件（不同文件名），避免覆盖上传时误删自己刚创建的文件
    if (g.image && g.image !== filename) {
      const oldPath = path.join(IMAGE_DIR, g.image);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    g.image = filename;
    save(data);
    return true;
  }
  return false;
}

function getGroupImagePath(activityId, groupId) {
  const data = load();
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a || !a.groups) continue;
    const g = a.groups.find(x => x.id === groupId);
    if (!g || !g.image) continue;
    const fullPath = path.join(IMAGE_DIR, g.image);
    return fs.existsSync(fullPath) ? fullPath : null;
  }
  return null;
}

// ===== 推送索引 =====

function incrementPushIndex(activityId) {
  const data = load();
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a || !a.groups || a.groups.length === 0) continue;
    const oldIdx = a.pushIndex || 0;
    a.pushIndex = (oldIdx + 1) % a.groups.length;
    // pushIndex 归零时表示轮完一轮，标记 cycleCount
    if (a.pushIndex === 0) a.cycleCount = (a.cycleCount || 0) + 1;
    save(data);
    return;
  }
}

function getActivityCycleCount(activityId) {
  const data = load();
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (a) return a.cycleCount || 0;
  }
  return 0;
}

function saveAiConfig(apiKey, provider, baseUrl) {
  const data = load();
  if (!data._aiConfig) data._aiConfig = {};
  if (apiKey !== undefined) data._aiConfig.apiKey = apiKey;
  if (provider !== undefined) data._aiConfig.provider = provider;
  if (baseUrl !== undefined) data._aiConfig.baseUrl = baseUrl;
  save(data);
  return true;
}

function getAiConfig() {
  const data = load();
  return data._aiConfig || {};
}

function getCurrentGroup(activityId) {
  const data = load();
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a || !a.groups || a.groups.length === 0) continue;
    const idx = a.pushIndex || 0;
    return { group: a.groups[idx % a.groups.length], pushIndex: idx, totalGroups: a.groups.length };
  }
  return null;
}

// ===== 获取所有平台待推送活动 =====

function getAllPushableActivities() {
  const data = load();
  ensureType(data);
  const result = [];
  Object.keys(data.platforms).forEach(pkey => {
    (data.platforms[pkey].manualActivities || [])
      .filter(a => a.enabled !== false)
      .forEach(a => {
        const groups = a.groups || [{ copy: '', image: '' }];
        const idx = a.pushIndex || 0;
        const current = groups[idx % groups.length] || groups[0];
        result.push({
          id: a.id,
          groupId: current.id,
          name: a.name,
          type: a.type || 'Custom',
          customCopy: current.copy || '',
          image: current.image || '',
          isManual: true,
          currentGroup: idx % groups.length,
          totalGroups: groups.length,
          platform: a.platform || pkey,
        });
      });
  });
  return result;
}

function getPlatformNames() {
  const data = load();
  ensureType(data);
  return Object.keys(data.platforms);
}

// ===== 活动排序 =====

function reorderActivities(platform, orderedIds) {
  const data = load();
  ensureType(data);
  const acts = data.platforms[platform]?.manualActivities || [];
  const map = {};
  acts.forEach(a => { map[a.id] = a; });
  const reordered = orderedIds.map(id => map[id]).filter(Boolean);
  const remaining = acts.filter(a => !orderedIds.includes(a.id));
  data.platforms[platform].manualActivities = [...reordered, ...remaining];
  save(data);
  return true;
}

function reorderGroups(activityId, orderedGroupIds) {
  const data = load();
  for (const pkey of Object.keys(data.platforms)) {
    const a = (data.platforms[pkey].manualActivities || []).find(x => x.id === activityId);
    if (!a || !a.groups) continue;
    const map = {};
    a.groups.forEach(g => { map[g.id] = g; });
    const reordered = orderedGroupIds.map(id => map[id]).filter(Boolean);
    const remaining = a.groups.filter(g => !orderedGroupIds.includes(g.id));
    a.groups = [...reordered, ...remaining];
    if (a.pushIndex >= a.groups.length) a.pushIndex = 0;
    save(data);
    return true;
  }
  return false;
}

// ===== 顺序推送状态 =====

function getNextActivityIndex(platform, type) {
  const data = load();
  const pkey = platform || 'bx19';
  if (type && type !== '__all__') {
    return data._pushOrder?.[pkey]?.byType?.[type]?.nextIndex || 0;
  }
  return data._pushOrder?.[pkey]?.nextIndex || 0;
}

function advanceActivityIndex(platform, total, type) {
  const data = load();
  const pkey = platform || 'bx19';
  if (!data._pushOrder) data._pushOrder = {};
  if (!data._pushOrder[pkey]) data._pushOrder[pkey] = {};
  if (type && type !== '__all__') {
    if (!data._pushOrder[pkey].byType) data._pushOrder[pkey].byType = {};
    if (!data._pushOrder[pkey].byType[type]) data._pushOrder[pkey].byType[type] = {};
    data._pushOrder[pkey].byType[type].nextIndex = ((data._pushOrder[pkey].byType[type].nextIndex || 0) + 1) % Math.max(total, 1);
  } else {
    data._pushOrder[pkey].nextIndex = ((data._pushOrder[pkey].nextIndex || 0) + 1) % Math.max(total, 1);
  }
  save(data);
}

// ===== 站点/平台元数据管理 =====

function getSites() {
  const data = load();
  ensureType(data);
  if (!data._sites) data._sites = {};
  let dirty = false;
  Object.keys(data.platforms).forEach(pkey => {
    if (!data._sites[pkey]) {
      data._sites[pkey] = { displayName: pkey, remark: '', createdAt: new Date().toISOString() };
      dirty = true;
    }
  });
  if (dirty) save(data);
  return Object.entries(data._sites).map(([key, site]) => ({
    key,
    displayName: site.displayName || key,
    remark: site.remark || '',
    createdAt: site.createdAt,
    activityCount: (data.platforms[key]?.manualActivities || []).length,
    hasBotToken: !!(data._botTokens?.[key]),
  }));
}

function updateSite(key, { displayName, remark }) {
  const data = load();
  ensureType(data);
  if (!data._sites) data._sites = {};
  if (!data._sites[key]) {
    data._sites[key] = { createdAt: new Date().toISOString() };
  }
  if (displayName !== undefined) data._sites[key].displayName = displayName;
  if (remark !== undefined) data._sites[key].remark = remark;
  save(data);
  return true;
}

function addSite(key) {
  if (!key || !key.trim()) throw new Error('请填写站点标识');
  const data = load();
  ensureType(data);
  if (data.platforms[key]) throw new Error('站点已存在');
  data.platforms[key] = { manualActivities: [] };
  if (!data._sites) data._sites = {};
  data._sites[key] = { displayName: key, remark: '', createdAt: new Date().toISOString() };
  save(data);
  return true;
}

function deleteSite(key) {
  if (key === 'bx19') throw new Error('不能删除默认站点');
  const data = load();
  ensureType(data);
  if (!data.platforms[key]) return false;
  delete data.platforms[key];
  if (data._sites) delete data._sites[key];
  save(data);
  return true;
}

// ===== 活动类型管理 =====

function getTypes() {
  const data = load();
  if (!data._types || data._types.length === 0) {
    // 默认给几个示例
    data._types = ['Custom', 'Promotion', 'Bonus', 'Event'];
    save(data);
  }
  return data._types || [];
}

function addType(name) {
  if (!name || !name.trim()) throw new Error('请输入类型名称');
  const data = load();
  if (!data._types) data._types = [];
  if (data._types.includes(name.trim())) throw new Error('类型已存在');
  data._types.push(name.trim());
  save(data);
  return true;
}

function removeType(name) {
  const data = load();
  if (!data._types) return false;
  const idx = data._types.indexOf(name);
  if (idx === -1) throw new Error('类型未找到');
  // 检查是否有活动在使用此类型
  for (const pkey of Object.keys(data.platforms)) {
    const activities = data.platforms[pkey].manualActivities || [];
    if (activities.some(a => a.type === name)) {
      throw new Error(`类型「${name}」正在被活动使用，无法删除`);
    }
    for (const a of activities) {
      if ((a.groups || []).some(g => g.type === name)) {
        throw new Error(`类型「${name}」正在被文案组使用，无法删除`);
      }
    }
  }
  data._types.splice(idx, 1);
  save(data);
  return true;
}

function renameType(oldName, newName) {
  if (!newName || !newName.trim()) throw new Error('请输入新名称');
  const data = load();
  if (!data._types || !data._types.includes(oldName)) throw new Error('类型未找到');
  if (data._types.includes(newName.trim())) throw new Error('新名称已存在');
  const idx = data._types.indexOf(oldName);
  data._types[idx] = newName.trim();
  // 更新所有活动中的类型名
  for (const pkey of Object.keys(data.platforms)) {
    (data.platforms[pkey].manualActivities || []).forEach(a => {
      if (a.type === oldName) a.type = newName.trim();
      (a.groups || []).forEach(g => {
        if (g.type === oldName) g.type = newName.trim();
      });
    });
  }
  save(data);
  return true;
}

// ===== 链接池 =====

function getLinks() {
  const data = load();
  return data._links || [];
}

function addLink(url) {
  if (!url || !url.trim()) throw new Error('请输入链接');
  const data = load();
  if (!data._links) data._links = [];
  data._links.push({ id: genId(), url: url.trim(), createdAt: new Date().toISOString() });
  save(data);
  return true;
}

function removeLink(id) {
  const data = load();
  if (!data._links) throw new Error('链接未找到');
  const idx = data._links.findIndex(l => l.id === id);
  if (idx === -1) throw new Error('链接未找到');
  data._links.splice(idx, 1);
  save(data);
  return true;
}

function getNextLink(total) {
  const data = load();
  const idx = data._linkIndex || 0;
  const links = data._links || [];
  if (links.length === 0) return null;
  const safeIdx = idx % links.length;
  return links[safeIdx];
}

function advanceLinkIndex(total) {
  const data = load();
  const links = data._links || [];
  if (links.length === 0) return;
  data._linkIndex = ((data._linkIndex || 0) + 1) % links.length;
  save(data);
}

// ===== 站点 Bot Token 管理 =====

function getBotToken(platform) {
  if (!platform) return null;
  const data = load();
  return data._botTokens?.[platform] || null;
}

function saveBotToken(platform, token) {
  if (!platform) throw new Error('缺少平台标识');
  const data = load();
  if (!data._botTokens) data._botTokens = {};
  if (token === '' || token === null || token === undefined) {
    delete data._botTokens[platform];
  } else {
    data._botTokens[platform] = token;
  }
  save(data);
  return true;
}

function replaceVariables(text) {
  if (!text) return text;
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const vars = {
    date: `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
    datetime: `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
  };
  let result = text;
  for (const [key, val] of Object.entries(vars)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), val);
  }
  result = result.replace(/\{random:(\d+)\}/g, (_, len) => {
    const n = parseInt(len, 10) || 6;
    return Math.random().toString(36).slice(2, 2 + n).toUpperCase();
  });
  return result;
}

module.exports = {
  IMAGE_DIR,
  listPlatforms,
  getManualActivities,
  addManualActivity,
  updateManualActivity,
  deleteManualActivity,
  getGroups,
  addGroup,
  removeGroup,
  updateGroup,
  saveGroupImage,
  getGroupImagePath,
  incrementPushIndex,
  getCurrentGroup,
  getAllPushableActivities,
  getPlatformNames,
  getSites,
  updateSite,
  addSite,
  deleteSite,
  getTypes,
  addType,
  removeType,
  renameType,
  ensureImageDir,
  reorderActivities,
  reorderGroups,
  getNextActivityIndex,
  advanceActivityIndex,
  getActivityCycleCount,
  saveAiConfig,
  getAiConfig,
  getLinks,
  addLink,
  removeLink,
  getNextLink,
  advanceLinkIndex,
  getBotToken,
  saveBotToken,
  replaceVariables,
};
