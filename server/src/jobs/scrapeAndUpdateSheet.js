/**
 * bx18 短信云表更新
 * 1. 读取云表获取需要更新的日期范围
 * 2. 登录 bx18 → 获取 channel.dayReportList API 数据（遍历所需日期）
 * 3. 将 API 渠道数据按规则映射到对应标签页
 * 4. 按日期聚合后更新云表
 */
const { chromium } = require('playwright');
const scraper = require('../services/scraper');
const storage = require('../services/storage');
const { google } = require('googleapis');
const { GoogleAuth } = require('google-auth-library');
const path = require('path');

const SHEET_ID = '1M6W5G90UgEED7VCto7A2HJgy6gpNvopAJHi3rGDZkzY';
const SERVICE_ACCOUNT_PATH = path.resolve(__dirname, '../../data/service-account.json');
const CONFIG = { targetUrl: 'https://admin-2268-1875ab.j-d-0-q.com' };

// 渠道 → 标签页映射规则
const TAB_KEYWORDS = {
  '节点ws测试01': ['节点'],
  '952ws': ['952'],
  '晓倩ws': ['晓倩'],
  '海盛ws测试': ['海盛'],
};

// API 字段 → 云表列名
const API_FIELD_MAP = {
  registerCount: '注册人数',
  firstRechargeCount: '首冲人数',
  firstRechargeAmount: '首冲金额',
  rechargeCount: '充值人数',
  rechargeAmount: '充值金额',
  withdrawCount: '提现人数',
  withdrawAmount: '提现金额',
  betAmount: '投注金额',
  rechargeWithdrawDiff: '总冲提差',
};

// ===== 工具函数 =====

function channelMatchesTab(channelName, tabName) {
  const keywords = TAB_KEYWORDS[tabName];
  if (!keywords || !keywords.length) return false;
  const lower = channelName.toLowerCase();
  return keywords.some(kw => lower.includes(kw.toLowerCase()));
}

function findTabForChannel(channelName) {
  for (const tabName of Object.keys(TAB_KEYWORDS)) {
    if (channelMatchesTab(channelName, tabName)) return tabName;
  }
  return null;
}

function sheetDateToApi(sheetDate, year) {
  if (!sheetDate) return '';
  const m = sheetDate.match(/(\d+)月(\d+)日/);
  if (!m) return '';
  const month = m[1].padStart(2, '0');
  const day = m[2].padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function getSheets() {
  const auth = new GoogleAuth({
    keyFile: SERVICE_ACCOUNT_PATH,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  return google.sheets({ version: 'v4', auth });
}

// ===== 核心逻辑 =====

/** 读取云表，提取所有标签页中存在的日期 */
async function getSheetDates(sheets) {
  const sheetInfo = await sheets.spreadsheets.get({ spreadsheetId: SHEET_ID });
  const tabs = sheetInfo.data.sheets.map(s => s.properties.title);
  const allDates = new Set();

  for (const tab of tabs) {
    // 只处理有映射的标签页
    if (!TAB_KEYWORDS[tab]) continue;
    try {
      const data = (await sheets.spreadsheets.values.get({
        spreadsheetId: SHEET_ID,
        range: `${tab}!D:D`, // 日期列
      })).data.values || [];
      for (let i = 1; i < data.length; i++) {
        const d = (data[i][0] || '').trim();
        if (d) allDates.add(d);
      }
    } catch {}
  }

  // 转换为 API 日期格式
  const year = '2026';
  const apiDates = [...allDates]
    .map(d => sheetDateToApi(d, year))
    .filter(Boolean)
    .sort();

  console.log(`云表中共 ${apiDates.length} 个日期需要更新: ${apiDates.slice(0, 5).join(', ')}${apiDates.length > 5 ? '...' : ''}`);
  return [...new Set(apiDates)];
}

/** 登录 bx18 并获取指定日期的 dayReport 数据 */
async function scrapeDayReports(targetDates) {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  await page.route('**/*.{png,jpg,jpeg,gif,svg,woff,woff2,ttf,eot}', route => route.abort());

  const dayReports = {};
  let capturedInput = null;

  // 监听 API 请求和响应
  page.on('request', (req) => {
    if (req.url().includes('channel.dayReportList')) {
      console.log(`  ➡️ 请求: ${req.method()} ${req.url().substring(0, 120)}...`);
      console.log(`     Headers:`, JSON.stringify(req.headers()));
    }
  });
  page.on('response', async (resp) => {
    if (resp.url().includes('channel.dayReportList')) {
      try {
        const json = await resp.json();
        const recs = json?.result?.data?.json?.reportList || json?.result?.data?.json?.data || [];
        const url = new URL(resp.url());
        const inputParam = url.searchParams.get('input');
        if (inputParam) {
          const parsed = JSON.parse(decodeURIComponent(inputParam));
          const date = parsed?.json?.time;
          if (date && !dayReports[date]) {
            dayReports[date] = json;
            console.log(`  ⬅️ 捕获到 ${date} 的数据 (${recs.length} 条)`);
            if (!capturedInput) capturedInput = inputParam;
          }
        }
      } catch {}
    }
  });

  // 登录
  const cookies = storage.loadCookies();
  if (cookies) await context.addCookies(cookies);
  await page.goto(CONFIG.targetUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(3000);
  try { await page.waitForLoadState('load', { timeout: 15000 }); } catch {}
  if (!await scraper.checkLoggedIn(page)) await scraper.doLogin(page);
  console.log('已登录');

  // 导航到报表页触发首次 API 调用
  console.log('导航到推广渠道报表...');
  await page.evaluate(() => { window.location.hash = '/promotionChannelManage/promotionalChannelReport'; });
  await page.waitForTimeout(6000);
  try { await page.waitForLoadState('networkidle', { timeout: 10000 }); } catch {}
  await page.waitForTimeout(2000);

  // 主动请求各日期的数据
  for (let i = 0; i < targetDates.length; i++) {
    const dateStr = targetDates[i];
    if (dayReports[dateStr]) continue; // 已通过监听获取

    try {
      const payload = { json: { time: dateStr, tenantId: 5448941, regionId: 1, channelId: [], page: 1, pageSize: 50 } };
      const resp = await page.evaluate(async (input) => {
        const r = await fetch('https://api2.b-4-s-f.com/api/backend/trpc/channel.dayReportList', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(input),
        });
        return await r.json();
      }, payload);
      const recs = resp?.result?.data?.json?.reportList || resp?.result?.data?.json?.data || [];
      dayReports[dateStr] = resp;
      console.log(`  获取 ${dateStr} 成功 (${recs.length} 条)`);
      if (recs.length > 0) {
        // 打印前 5 个渠道名
        const names = recs.slice(0, 5).map(r => r.channelName || '?').join(', ');
        console.log(`    渠道: ${names}${recs.length > 5 ? '...' : ''}`);
      }
    } catch (e) {
      console.log(`  获取 ${dateStr} 失败: ${e.message}`);
    }
    // 每 3 个请求间隔一下
    if (i % 3 === 2) await page.waitForTimeout(1000);
  }

  await browser.close();
  return dayReports;
}

/** 将 API 记录按标签页和日期聚合 */
function aggregateByTabAndDate(dayReports) {
  const tabData = {};
  for (const tabName of Object.keys(TAB_KEYWORDS)) {
    tabData[tabName] = {};
  }

  for (const [dateStr, report] of Object.entries(dayReports)) {
    const records = report?.result?.data?.json?.reportList
      || report?.result?.data?.json?.data
      || [];
    if (!records.length) continue;

    for (const rec of records) {
      const channelName = rec.channelName || '';
      const tabName = findTabForChannel(channelName);
      if (!tabName) continue;

      if (!tabData[tabName][dateStr]) {
        tabData[tabName][dateStr] = { count: 0 };
      }
      const agg = tabData[tabName][dateStr];
      agg.count++;

      for (const field of Object.keys(API_FIELD_MAP)) {
        const val = parseFloat(rec[field]) || 0;
        if (agg[field] === undefined) agg[field] = 0;
        agg[field] += val;
      }
    }
  }

  return tabData;
}

/** 将聚合数据写入云表 */
async function updateSheetWithAggregated(sheets, tabData) {
  const sheetInfo = await sheets.spreadsheets.get({ spreadsheetId: SHEET_ID });
  const allTabs = sheetInfo.data.sheets.map(s => s.properties.title);

  for (const [tabName, dateMap] of Object.entries(tabData)) {
    if (!allTabs.includes(tabName)) {
      console.log(`  跳过 ${tabName}：云表中无此标签页`);
      continue;
    }
    const hasData = Object.values(dateMap).some(a => a.count > 0);
    if (!hasData) {
      console.log(`  跳过 ${tabName}：无匹配渠道数据`);
      continue;
    }

    let existingData = [];
    try {
      existingData = (await sheets.spreadsheets.values.get({
        spreadsheetId: SHEET_ID,
        range: `${tabName}!A:AZ`,
      })).data.values || [];
    } catch {
      console.log(`  ${tabName}：读取失败，跳过`);
      continue;
    }
    if (existingData.length < 2) {
      console.log(`  ${tabName}：无数据行，跳过`);
      continue;
    }

    const headers = existingData[0];
    const matchedDays = Object.keys(dateMap).filter(d => dateMap[d].count > 0);
    console.log(`\n  ${tabName}：${existingData.length - 1} 行，${matchedDays.length} 天有匹配数据 [${matchedDays.join(', ')}]`);

    const newRows = [headers];
    let updateCount = 0;
    const dateIdx = headers.indexOf('日期');

    for (let i = 1; i < existingData.length; i++) {
      const oldRow = existingData[i];
      const newRow = [...oldRow];

      const sheetDate = (oldRow[dateIdx] || '').trim();
      if (!sheetDate) { newRows.push(newRow); continue; }

      const apiDate = sheetDateToApi(sheetDate, '2026');
      const agg = dateMap[apiDate];

      if (agg && agg.count > 0) {
        let hasChanges = false;
        for (const [apiField, sheetCol] of Object.entries(API_FIELD_MAP)) {
          if (agg[apiField] === undefined) continue;
          const colIdx = headers.indexOf(sheetCol);
          if (colIdx >= 0) {
            const formatted = String(Math.round(agg[apiField] * 100) / 100);
            if (newRow[colIdx] !== formatted) hasChanges = true;
            newRow[colIdx] = formatted;
          }
        }
        if (hasChanges) updateCount++;
      }

      newRows.push(newRow);
    }

    await sheets.spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `${tabName}!A1`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: newRows },
    });
    console.log(`  ✅ ${tabName}：已更新 ${updateCount} 行`);
  }
}

async function updateSheet() {
  console.log('=== bx18 短信云表更新 ===\n');

  const sheets = await getSheets();

  // 1. 读取云表获取需要更新的日期
  const targetDates = await getSheetDates(sheets);
  if (!targetDates.length) { console.log('云表中无日期，跳过'); return; }

  // 2. 登录 bx18 获取 API 数据
  const dayReports = await scrapeDayReports(targetDates);
  const totalRecords = Object.values(dayReports).reduce(
    (sum, r) => sum + ((r?.result?.data?.json?.reportList || r?.result?.data?.json?.data || []).length), 0
  );
  console.log(`\n共获取 ${Object.keys(dayReports).length} 天，${totalRecords} 条记录`);
  if (!totalRecords) { console.log('无数据可更新'); return; }

  // 3. 按标签页 + 日期聚合
  const tabData = aggregateByTabAndDate(dayReports);

  // 4. 更新云表
  await updateSheetWithAggregated(sheets, tabData);

  console.log('\n=== 完成 ===');
}

if (require.main === module) {
  updateSheet().catch(e => { console.error('失败:', e.message); process.exit(1); });
}

module.exports = { updateSheet };
