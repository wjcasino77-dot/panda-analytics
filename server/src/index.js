const express = require('express');
const cors = require('cors');
const config = require('./config');
const routes = require('./routes/index');
const adminRoutes = require('./routes/admin.routes');
const authMiddleware = require('./middleware/auth');
const errorHandler = require('./middleware/errorHandler');
const scheduler = require('./jobs/scheduler');
const { ensureAdminUser } = require('./services/auth');

const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.use('/api', routes);
app.use('/admin', authMiddleware, adminRoutes);

app.use(errorHandler);

// 初始化：确保默认管理员和定时任务
ensureAdminUser();
scheduler.init();

app.listen(config.port, () => {
  console.log(`[服务] Panda Analytics API 已启动: http://localhost:${config.port}`);
  console.log(`[服务] 环境: ${config.nodeEnv}`);
  console.log(`[服务] 浏览器模式: ${config.browser.headless ? '无头' : '可见'}`);
});
