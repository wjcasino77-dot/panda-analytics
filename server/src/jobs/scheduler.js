const cron = require('node-cron');
const config = require('../config');
const scraper = require('../services/scraper');
const activityPush = require('../services/activityPush');
const storage = require('../services/storage');

let scrapeJob = null;
let pushJobs = []; // [{type, job}]
let currentPushSchedules = [{ type: '__all__', cron: '0 */2 * * *' }]; // 默认每2小时

function init() {
  // ---- 留存数据抓取 ----
  if (scrapeJob) {
    console.log('[定时] 抓取任务已经初始化');
    return;
  }

  if (cron.validate(config.cron.schedule)) {
    scrapeJob = cron.schedule(config.cron.schedule, async () => {
      console.log(`[定时] 开始定时抓取: ${new Date().toISOString()}`);
      try {
        const data = await scraper.scrape(true);
        storage.saveRetentionData(data);
        console.log(`[定时] 抓取完成: ${data.cohorts?.length || 0} 个群组`);
        storage.saveScrapeStatus({
          lastScheduledRun: data.metadata?.fetchedAt,
          cohortCount: data.cohorts?.length || 0,
          success: true,
        });
      } catch (err) {
        console.error(`[定时] 抓取失败:`, err.message);
        storage.saveScrapeStatus({
          lastScheduledRun: new Date().toISOString(),
          success: false,
          error: err.message,
        });
      }
    });
    console.log(`[定时] 已注册抓取任务: "${config.cron.schedule}"`);
  } else {
    console.error(`[定时] 无效的抓取表达式: "${config.cron.schedule}"，抓取已禁用`);
  }

  // ---- 推送任务默认不启动，由管理员从后台控制 ----
  if (!config.telegram.botToken || !config.telegram.chatId) {
    console.log('[定时] 未配置 Telegram Bot Token 或 Chat ID，活动推送已禁用');
  } else {
    console.log('[定时] 推送任务未启动，请从管理后台配置');
  }
}

function startPushJobs(schedules) {
  // 停止所有现有推送任务
  for (const pj of pushJobs) {
    pj.job.stop();
  }
  pushJobs = [];

  if (!schedules || schedules.length === 0) {
    currentPushSchedules = [];
    console.log('[定时] 未配置推送任务');
    return true;
  }

  for (const s of schedules) {
    if (!cron.validate(s.cron)) {
      console.error(`[定时] 无效的推送表达式: "${s.cron}" (类型: ${s.type})`);
      continue;
    }
    const job = cron.schedule(s.cron, async () => {
      console.log(`[定时] 开始活动推送 (${s.type}): ${new Date().toISOString()}`);
      try {
        const result = await activityPush.pushSavedActivities({ silent: true, type: s.type });
        console.log(`[定时] 推送完成 (${s.type}): ${result?.length || 0} 个活动`);
      } catch (err) {
        console.error(`[定时] 活动推送失败 (${s.type}): ${err.message}`);
      }
    });
    pushJobs.push({ type: s.type, job });
    console.log(`[定时] 已注册推送任务: "${s.cron}" (类型: ${s.type})`);
  }

  currentPushSchedules = schedules;
  return true;
}

function getSchedule() {
  return {
    pushSchedules: currentPushSchedules,
    isRunning: pushJobs.length > 0,
  };
}

function updatePushSchedule(schedules) {
  if (!Array.isArray(schedules) || schedules.length === 0) return false;
  return startPushJobs(schedules);
}

function stop() {
  if (scrapeJob) {
    scrapeJob.stop();
    scrapeJob = null;
  }
  for (const pj of pushJobs) {
    pj.job.stop();
  }
  pushJobs = [];
  console.log('[定时] 已停止所有任务');
}

module.exports = { init, stop, getSchedule, updatePushSchedule };
