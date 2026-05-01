const { Router } = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const activityPush = require('../services/activityPush');
const pushAdmin = require('../services/pushAdmin');
const scheduler = require('../jobs/scheduler');
const aiCopy = require('../services/aiCopy');
const auth = require('../services/auth');
const { requirePermission } = require('../middleware/permission');
const { resolvePermissions, getPermissionMap } = require('../services/permissions');

const router = Router();
if (!fs.existsSync(pushAdmin.IMAGE_DIR)) {
  fs.mkdirSync(pushAdmin.IMAGE_DIR, { recursive: true });
}
const upload = multer({ dest: pushAdmin.IMAGE_DIR });

// ===== 登录相关 =====

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, error: '请输入用户名和密码' });
    }
    const user = await auth.authenticate(username, password);
    if (!user) {
      return res.status(401).json({ success: false, error: '用户名或密码错误' });
    }
    user.permissions = resolvePermissions(user);
    const token = auth.generateToken(user);
    res.json({
      success: true,
      token,
      user: {
        username: user.username,
        role: user.role,
        permissions: user.permissions,
        platforms: user.platforms && user.platforms.length > 0 ? user.platforms :
                   user.platform ? [user.platform] : [],
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 用户管理 =====

router.get('/users', requirePermission('user:view'), (req, res) => {
  try {
    const users = auth.getUsers();
    res.json({ success: true, users });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/users', requirePermission('user:create'), async (req, res) => {
  try {
    const user = await auth.createUser(req.body);
    res.json({ success: true, user });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/users/:id', requirePermission('user:delete'), (req, res) => {
  try {
    auth.deleteUser(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 平台管理（仅 super_admin） =====

router.get('/platforms', requirePermission('platform:view'), (req, res) => {
  try {
    const names = pushAdmin.getPlatformNames();
    // super_admin 看到所有平台，普通用户只看自己的
    if (req.user.role === 'super_admin') {
      return res.json({ success: true, platforms: names });
    }
    const userPlatforms = req.user.platforms && req.user.platforms.length > 0
      ? req.user.platforms : (req.user.platform ? [req.user.platform] : []);
    // 只返回该用户有权限的平台中确实有数据的
    const filtered = names.filter(n => userPlatforms.includes(n));
    res.json({ success: true, platforms: filtered.length > 0 ? filtered : userPlatforms });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 管理后台主页
router.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../../admin.html'));
});

// ===== 活动 CRUD =====

function resolvePlatform(user, queryPlatform) {
  if (user.role === 'super_admin') {
    return queryPlatform || null; // null = all, 有值 = 指定平台
  }
  const userPlatforms = user.platforms && user.platforms.length > 0
    ? user.platforms : (user.platform ? [user.platform] : ['bx19']);
  // 普通用户只看第一个绑定平台
  return userPlatforms[0] || 'bx19';
}

router.get('/activities', requirePermission('activity:view'), (req, res) => {
  try {
    const platform = resolvePlatform(req.user, req.query.platform);
    const activities = pushAdmin.getManualActivities(platform);
    res.json({ success: true, activities });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/activities', requirePermission('activity:create'), (req, res) => {
  try {
    const { name, copy, activityType } = req.body;
    const platform = resolvePlatform(req.user, req.body.platform);
    const id = pushAdmin.addManualActivity(
      { name, copy, type: activityType || 'Custom' },
      platform
    );
    res.json({ success: true, id, platform });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/activities/:id', requirePermission('activity:edit'), (req, res) => {
  try {
    const ok = pushAdmin.updateManualActivity(req.params.id, req.body);
    if (!ok) return res.status(404).json({ success: false, error: '活动未找到' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/activities/:id', requirePermission('activity:delete'), (req, res) => {
  try {
    pushAdmin.deleteManualActivity(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 活动分组 =====

router.get('/activities/:id/groups', requirePermission('group:view'), (req, res) => {
  try {
    const groups = pushAdmin.getGroups(req.params.id);
    res.json({ success: true, groups });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/activities/:id/groups', requirePermission('group:create'), (req, res) => {
  try {
    const gid = pushAdmin.addGroup(req.params.id, req.body.copy || '');
    if (!gid) return res.status(404).json({ success: false, error: '活动未找到' });
    res.json({ success: true, id: gid });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/activities/:id/groups/:gid', requirePermission('group:delete'), (req, res) => {
  try {
    const ok = pushAdmin.removeGroup(req.params.id, req.params.gid);
    if (!ok) return res.status(400).json({ success: false, error: '无法删除，至少保留一组' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/activities/:id/groups/:gid', requirePermission('group:edit'), (req, res) => {
  try {
    const ok = pushAdmin.updateGroup(req.params.id, req.params.gid, req.body);
    if (!ok) return res.status(404).json({ success: false, error: '分组未找到' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/activities/reorder', requirePermission('activity:reorder'), (req, res) => {
  try {
    const { platform, orderedIds } = req.body;
    if (!platform || !orderedIds) return res.status(400).json({ success: false, error: '缺少参数' });
    pushAdmin.reorderActivities(platform, orderedIds);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/activities/:id/groups/reorder', requirePermission('group:reorder'), (req, res) => {
  try {
    const { orderedIds } = req.body;
    if (!orderedIds) return res.status(400).json({ success: false, error: '缺少参数' });
    pushAdmin.reorderGroups(req.params.id, orderedIds);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 图片 =====

router.post('/activities/:id/groups/:gid/image', requirePermission('image:upload'), upload.single('image'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: '请上传图片' });
    const ext = path.extname(req.file.originalname) || '.png';
    const filename = req.params.gid + ext;
    const dest = path.join(pushAdmin.IMAGE_DIR, filename);
    fs.copyFileSync(req.file.path, dest);
    try { fs.unlinkSync(req.file.path); } catch {}
    pushAdmin.saveGroupImage(req.params.id, req.params.gid, filename);
    res.json({ success: true, filename });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/images/:filename', (req, res) => {
  const imagePath = path.join(pushAdmin.IMAGE_DIR, req.params.filename);
  if (fs.existsSync(imagePath)) {
    res.sendFile(imagePath);
  } else {
    res.status(404).json({ success: false, error: '图片未找到' });
  }
});

// ===== 海报预览 =====

router.post('/preview', requirePermission('poster:preview'), (req, res) => {
  try {
    const { activity } = req.body;
    const html = activityPush.buildPosterHtml(activity);
    res.send(html);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/preview-image', requirePermission('poster:generate-image'), async (req, res) => {
  try {
    const { activity } = req.body;
    const buf = await activityPush.generatePosterImage(activity);
    if (buf) {
      res.set('Content-Type', 'image/png');
      res.send(buf);
    } else {
      res.status(500).json({ success: false, error: '生成海报失败' });
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 推送 =====

router.post('/push', requirePermission('push:execute'), async (req, res) => {
  try {
    const result = await activityPush.pushSavedActivities();
    res.json({ success: true, pushed: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/status', requirePermission('push:view-status'), (req, res) => {
  res.json(activityPush.getStatus());
});

// ===== 定时配置 =====

router.get('/schedule', requirePermission('schedule:view'), (req, res) => {
  res.json(scheduler.getSchedule());
});

router.put('/schedule', requirePermission('schedule:edit'), (req, res) => {
  try {
    const { schedules } = req.body;
    if (!schedules || !Array.isArray(schedules)) return res.status(400).json({ success: false, error: '缺少 schedules 参数（数组）' });
    const ok = scheduler.updatePushSchedule(schedules);
    if (!ok) return res.status(400).json({ success: false, error: '更新调度失败，请检查 cron 表达式' });
    // 读回新的状态
    const schema = scheduler.getSchedule();
    res.json({ success: true, schedule: schema.pushSchedules || [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 站点管理 =====

router.get('/sites', requirePermission('site:view'), (req, res) => {
  try {
    const sites = pushAdmin.getSites();
    res.json({ success: true, sites });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/sites/:key', requirePermission('site:edit'), (req, res) => {
  try {
    pushAdmin.updateSite(req.params.key, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/sites', requirePermission('site:create'), (req, res) => {
  try {
    const { key } = req.body;
    if (!key) return res.status(400).json({ success: false, error: '缺少站点标识' });
    pushAdmin.addSite(key);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/sites/:key', requirePermission('site:delete'), (req, res) => {
  try {
    pushAdmin.deleteSite(req.params.key);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 站点 Bot Token =====

router.put('/sites/:key/bot-token', requirePermission('bot-token:edit'), (req, res) => {
  try {
    const { botToken } = req.body;
    pushAdmin.saveBotToken(req.params.key, botToken);
    res.json({ success: true, hasBotToken: !!botToken });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 用户编辑 =====

router.put('/users/:id', requirePermission('user:edit'), async (req, res) => {
  try {
    const ok = await auth.updateUser(req.params.id, req.body);
    if (!ok) return res.status(404).json({ success: false, error: '用户未找到' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== AI 生成文案 =====

router.post('/ai-generate', requirePermission('ai:generate-copy'), async (req, res) => {
  try {
    const { activity, prompt, apiKey, provider, baseUrl } = req.body;
    if (!activity) return res.status(400).json({ success: false, error: '缺少 activity' });
    const copy = await aiCopy.generateCopy(activity, prompt, apiKey, provider, baseUrl);
    res.json({ success: true, copy });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/ai-generate-image', requirePermission('image:ai-generate'), async (req, res) => {
  try {
    const { prompt, apiKey, activityId, groupId } = req.body;
    if (!prompt) return res.status(400).json({ success: false, error: '缺少图片描述' });
    if (!activityId || !groupId) return res.status(400).json({ success: false, error: '缺少活动或分组 ID' });
    const imageUrl = await aiCopy.generateImage(prompt, apiKey);
    if (!imageUrl) return res.status(500).json({ success: false, error: '生成图片失败' });
    // 下载并保存图片
    const resp = await fetch(imageUrl);
    const buffer = await resp.arrayBuffer();
    const filename = groupId + '.png';
    const dest = path.join(pushAdmin.IMAGE_DIR, filename);
    fs.writeFileSync(dest, Buffer.from(buffer));
    pushAdmin.saveGroupImage(activityId, groupId, filename);
    res.json({ success: true, filename });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== AI 配置存储（用于自动生成） =====

router.put('/ai-config', requirePermission('ai:configure'), (req, res) => {
  try {
    const { apiKey, provider, baseUrl } = req.body;
    pushAdmin.saveAiConfig(apiKey, provider, baseUrl);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 频道管理 =====

router.get('/channels', requirePermission('channel:view'), (req, res) => {
  try {
    const tg = require('../services/telegramBot');
    const channels = tg.loadChannels();
    const defaultId = tg.getDefaultChatId();
    res.json({ success: true, channels, defaultChatId: defaultId || '' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/channels', requirePermission('channel:create'), async (req, res) => {
  try {
    const tg = require('../services/telegramBot');
    let { chatId, name, platform } = req.body;
    if (!chatId) return res.status(400).json({ success: false, error: '请填写 Chat ID' });
    // 如果是 @username 格式，自动解析为数字 ID
    if (String(chatId).startsWith('@') || isNaN(String(chatId))) {
      const resolved = await tg.resolveChat(chatId);
      if (!resolved) return res.status(400).json({ success: false, error: '无法解析频道，请确认机器人已在频道内' });
      chatId = String(resolved.id);
      if (!name) name = resolved.title;
    }
    tg.addChannel(chatId, name || chatId, platform || '');
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/channels/:chatId', requirePermission('channel:edit'), (req, res) => {
  try {
    const tg = require('../services/telegramBot');
    tg.updateChannel(req.params.chatId, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/channels/:chatId', requirePermission('channel:delete'), (req, res) => {
  try {
    const tg = require('../services/telegramBot');
    tg.removeChannel(req.params.chatId);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/channels/test', requirePermission('channel:test'), async (req, res) => {
  try {
    const tg = require('../services/telegramBot');
    const { chatId } = req.body;
    if (!chatId) return res.status(400).json({ success: false, error: '缺少 chatId' });
    const result = await tg.testChannel(chatId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===== 链接池管理 =====

router.get('/links', requirePermission('link:view'), (req, res) => {
  try {
    const links = pushAdmin.getLinks();
    res.json({ success: true, links });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/links', requirePermission('link:create'), (req, res) => {
  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ success: false, error: '请输入链接' });
    pushAdmin.addLink(url);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/links/:id', requirePermission('link:delete'), (req, res) => {
  try {
    pushAdmin.removeLink(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ===== 活动类型管理 =====

router.get('/types', requirePermission('type:view'), (req, res) => {
  try {
    const types = pushAdmin.getTypes();
    res.json({ success: true, types });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/types', requirePermission('type:create'), (req, res) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ success: false, error: '缺少类型名称' });
    pushAdmin.addType(name);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/types/:name', requirePermission('type:edit'), (req, res) => {
  try {
    const { newName } = req.body;
    if (!newName) return res.status(400).json({ success: false, error: '缺少新名称' });
    pushAdmin.renameType(req.params.name, newName);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/types/:name', requirePermission('type:delete'), (req, res) => {
  try {
    pushAdmin.removeType(req.params.name);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ===== 权限映射（返回权限分组供前端渲染） =====

router.get('/permissions', (req, res) => {
  try {
    res.json({ success: true, groups: getPermissionMap() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
