# Panda Analytics - 留存数据分析后台

自动抓取 Panda 后台的留存报告数据，通过 React 仪表盘可视化展示。

## 项目结构

```
panda-analytics/
├── server/          # Node.js + Express + Playwright 后端
│   ├── src/
│   │   ├── services/scraper.js   # Playwright 浏览器自动化（核心）
│   │   ├── services/extractor.js  # 数据提取（网络拦截/DOM）
│   │   └── services/storage.js    # JSON 文件存储
│   └── data/                     # 抓取数据（gitignored）
├── client/          # React + Vite + Recharts 前端
│   └── src/
│       ├── components/           # Dashboard 组件
│       └── hooks/                # 数据获取 hook
└── README.md
```

## 快速开始

### 1. 配置

编辑 `server/.env`（已预填好凭据）：

| 变量 | 说明 |
|------|------|
| `PANDA_USERNAME` | 登录账号 |
| `PANDA_PASSWORD` | 登录密码 |
| `PANDA_TOTP_SECRET` | TOTP 两步验证密钥 |
| `BROWSER_HEADLESS` | `true`=无头模式, `false`=可见浏览器(调试用) |
| `CRON_SCHEDULE` | 定时抓取 cron 表达式，默认每天 8:00 |

### 2. 启动后端

```bash
cd server
npm start
```

API 运行在 http://localhost:3001

### 3. 启动前端（新终端）

```bash
cd client
npm run dev
```

仪表盘在 http://localhost:5173

### 4. 手动触发抓取

```bash
curl -X POST http://localhost:3001/api/scrape
```

或点击仪表盘上的"立即抓取"按钮。

## API 列表

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/status` | 健康检查 |
| POST | `/api/scrape` | 触发抓取 |
| GET | `/api/scrape/status` | 抓取状态 |
| GET | `/api/data/retention` | 最新留存数据 |
| GET | `/api/data/retention/history` | 历史快照列表 |

## 首次运行建议

首次运行时建议设置 `BROWSER_HEADLESS=false`，可以看到浏览器操作过程，便于调试。
# panda-analytics
