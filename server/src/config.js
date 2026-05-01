const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const config = {
  port: parseInt(process.env.PORT, 10) || 3001,
  nodeEnv: process.env.NODE_ENV || 'development',
  targetUrl: process.env.TARGET_URL || 'https://admin-2268-1875ab.j-d-0-q.com',
  login: {
    username: process.env.PANDA_USERNAME || '',
    password: process.env.PANDA_PASSWORD || '',
    totpSecret: process.env.PANDA_TOTP_SECRET || '',
  },
  browser: {
    headless: process.env.BROWSER_HEADLESS !== 'false',
    timeout: parseInt(process.env.SCRAPE_TIMEOUT, 10) || 90000,
  },
  cron: {
    schedule: process.env.CRON_SCHEDULE || '0 8 * * *',
  },
  storage: {
    dir: path.resolve(__dirname, '../data'),
    maxHistory: parseInt(process.env.MAX_HISTORY, 10) || 30,
  },
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    chatId: process.env.TELEGRAM_CHAT_ID || '',
  },
  push: {
    schedule: process.env.PUSH_SCHEDULE || '0 */2 * * *',
  },
  ai: {
    claudeApiKey: process.env.CLAUDE_API_KEY || '',
    imageGenerator: process.env.IMAGE_GENERATOR || 'h2s',
  },
};

module.exports = config;
