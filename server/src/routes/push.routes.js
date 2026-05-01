const { Router } = require('express');
const activityPush = require('../services/activityPush');
const tg = require('../services/telegramBot');

const router = Router();

// 推送状态
router.get('/status', (req, res) => {
  res.json(activityPush.getStatus());
});

// 手动触发推送
router.post('/trigger', async (req, res) => {
  try {
    const result = await activityPush.pushActivities();
    res.json({
      success: true,
      pushed: result,
      message: `成功推送 ${result?.length || 0} 个活动`,
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      success: false,
      error: err.message,
    });
  }
});

// 发现 Telegram Chat ID（将机器人加入群组/频道后调用）
router.get('/discover-chat', async (req, res) => {
  const chats = await tg.getUpdates();
  res.json({
    success: true,
    chats,
    hint: '将机器人加入频道/群组后，在此处获取 chat_id，然后设置到 .env 的 TELEGRAM_CHAT_ID',
  });
});

// 通过 @用户名 解析频道/群组
router.get('/resolve-chat', async (req, res) => {
  const { username } = req.query;
  if (!username) return res.status(400).json({ success: false, error: '缺少 username' });
  const chat = await tg.resolveChat(username);
  res.json({ success: !!chat, chat });
});

// 测试机器人连接
router.get('/test-bot', async (req, res) => {
  const botInfo = await tg.testConnection();
  res.json({
    success: !!botInfo,
    bot: botInfo,
  });
});

module.exports = router;
