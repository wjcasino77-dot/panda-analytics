const { chromium } = require('playwright');
const scraper = require('./src/services/scraper');
const config = require('./src/config');
const storage = require('./src/services/storage');
const path = require('path');
const fs = require('fs');

const TARGET_URL = 'https://admin-2268-1875ab.j-d-0-q.com';

// Capture API response from page's own JS calls (works with CORS)
function captureApi(page, urlPattern, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout: ${urlPattern}`)), timeout);
    const handler = async (resp) => {
      if (resp.url().includes(urlPattern)) {
        try {
          const json = await resp.json();
          clearTimeout(timer);
          page.removeListener('response', handler);
          resolve(json);
        } catch {}
      }
    };
    page.on('response', handler);
  });
}

// Extract table data from DOM
async function extractTableData(page) {
  return page.evaluate(() => {
    const rows = [];
    const trs = document.querySelectorAll('.ant-table-tbody tr, table tbody tr');
    trs.forEach(tr => {
      const cells = tr.querySelectorAll('td');
      if (cells.length < 3) return;
      const row = Array.from(cells).map(c => c.textContent.trim());
      rows.push(row);
    });
    return rows;
  });
}

async function main() {
  console.log('bx18 全推广商数据抓取 (DOM方式)\n');

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  await page.route('**/*.{png,jpg,jpeg,gif,svg,woff,woff2,ttf,eot}', route => route.abort());

  try {
    // 1. Login
    console.log('登录中...');
    const cookies = storage.loadCookies();
    if (cookies) await context.addCookies(cookies);
    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(3000);
    try { await page.waitForLoadState('load', { timeout: 15000 }); } catch {}
    const isLoggedIn = await scraper.checkLoggedIn(page);
    if (!isLoggedIn) await scraper.doLogin(page);
    console.log('已登录');

    // Known promoters
    const promoters = [
      '外部短信', '官媒引流', '1122', '1773', '3117', '5117', '5363', '9425',
      '劫持数据', '日常维护', '综合测试', '跳站量', '风声'
    ];

    // ========== PART 1: 推广渠道报表 (promotionalChannelReport) ==========
    console.log('\n====== 推广渠道报表 ======');
    await page.evaluate(() => { window.location.hash = '/promotionChannelManage/promotionalChannelReport'; });
    await page.waitForTimeout(6000);
    try { await page.waitForLoadState('networkidle', { timeout: 10000 }); } catch {}
    await page.waitForTimeout(2000);

    // Get table headers
    const headers = await page.evaluate(() => {
      const ths = [];
      document.querySelectorAll('th, .ant-table-cell[class*="ant-table-cell"]').forEach(el => {
        const t = el.textContent.trim();
        if (t && t.length < 30 && !ths.includes(t)) ths.push(t);
      });
      return ths;
    });
    console.log('表头:', headers.join(' | '));

    const dayReportResults = [];

    for (const pName of promoters) {
      console.log(`\n[${pName}]...`);

      // Try API interception first
      const apiPromise = captureApi(page, 'dayReportList', 10000);

      // Click promoter button
      const clicked = await page.evaluate((btnText) => {
        const btns = document.querySelectorAll('button, [class*="ant-btn"]');
        const target = Array.from(btns).find(el =>
          el.offsetParent !== null && el.textContent.trim() === btnText
        );
        if (target) { target.click(); return true; }
        return false;
      }, pName);

      if (!clicked) {
        console.log('  找不到按钮');
        continue;
      }

      await page.waitForTimeout(3000);

      // Try to get API data
      let apiData = null;
      try {
        const resp = await apiPromise;
        const records = resp?.result?.data?.json?.data?.records || [];
        apiData = records;
        console.log(`  API: ${records.length} 条`);
      } catch {
        // API interception failed, try DOM extraction
      }

      // Extract DOM table data
      const tableData = await extractTableData(page);
      console.log(`  DOM: ${tableData.length} 行`);

      dayReportResults.push({
        promoter: pName,
        apiRecords: apiData,
        tableRows: tableData,
        tableHeaders: headers,
      });
    }

    // ========== PART 2: 推广效果报表 (promotionalEffectReport) ==========
    console.log('\n====== 推广效果报表 ======');
    await page.evaluate(() => { window.location.hash = '/promotionChannelManage/promotionalEffectReport'; });
    await page.waitForTimeout(6000);
    try { await page.waitForLoadState('networkidle', { timeout: 10000 }); } catch {}
    await page.waitForTimeout(2000);

    const effectHeaders = await page.evaluate(() => {
      const ths = [];
      document.querySelectorAll('th, .ant-table-cell[class*="ant-table-cell"]').forEach(el => {
        const t = el.textContent.trim();
        if (t && t.length < 20 && !ths.includes(t)) ths.push(t);
      });
      return ths;
    });
    console.log('效果报表表头:', effectHeaders.join(' | '));

    const effectResults = [];

    for (const pName of promoters) {
      console.log(`\n[${pName}]...`);

      const apiPromise = captureApi(page, 'channel.effect', 10000);

      const clicked = await page.evaluate((btnText) => {
        const btns = document.querySelectorAll('button, [class*="ant-btn"]');
        const target = Array.from(btns).find(el =>
          el.offsetParent !== null && el.textContent.trim() === btnText
        );
        if (target) { target.click(); return true; }
        return false;
      }, pName);

      if (!clicked) {
        console.log('  找不到按钮');
        continue;
      }

      await page.waitForTimeout(3000);

      let apiData = null;
      try {
        const resp = await apiPromise;
        apiData = resp?.result?.data?.json?.data;
        console.log(`  API: 成功`);
      } catch {
        console.log('  API超时');
      }

      const tableData = await extractTableData(page);
      console.log(`  DOM: ${tableData.length} 行`);

      effectResults.push({
        promoter: pName,
        apiData,
        tableRows: tableData,
        tableHeaders: effectHeaders,
      });
    }

    // ========== SAVE ==========
    const dataDir = config.storage.dir;
    const output = {
      fetchedAt: new Date().toISOString(),
      dayReport: { headers, results: dayReportResults },
      effectReport: { headers: effectHeaders, results: effectResults },
    };
    fs.writeFileSync(path.join(dataDir, 'bx18-all.json'), JSON.stringify(output, null, 2), 'utf-8');

    // Generate clean CSV from effect report (API data if available, else DOM)
    const effCsv = ['推广商,注册人数,首充人数,首充金额,充值人数,充值金额,提现人数,提现金额,充提差,投注人数,投注金额,有效投注'];
    for (const r of effectResults) {
      if (r.apiData) {
        const d = Array.isArray(r.apiData) ? (r.apiData[0] || {}) : r.apiData;
        effCsv.push([
          r.promoter,
          d.registerCount ?? 0, d.firstRechargeCount ?? 0,
          d.firstRechargeAmount ?? 0, d.rechargeCount ?? 0,
          d.rechargeAmount ?? 0, d.withdrawCount ?? 0,
          d.withdrawAmount ?? 0, d.rechargeWithdrawDiff ?? 0,
          d.betCount ?? 0, d.betAmount ?? 0, d.validBetAmount ?? 0,
        ].join(','));
      } else if (r.tableRows.length > 0) {
        // DOM fallback - first row has aggregate data
        const row = r.tableRows[0];
        effCsv.push([r.promoter, ...row.slice(0, 12)].join(','));
      } else {
        effCsv.push(r.promoter + ',,,,,,,,,,,');
      }
    }
    fs.writeFileSync(path.join(dataDir, 'bx18-effect.csv'), effCsv.join('\n'), 'utf-8');

    // Generate CSV from day report
    const dayCsv = [`推广商,${headers.join(',')}`];
    for (const r of dayReportResults) {
      if (r.apiRecords && r.apiRecords.length > 0) {
        for (const rec of r.apiRecords) {
          dayCsv.push([r.promoter, JSON.stringify(Object.values(rec)).slice(0, 200)].join(','));
        }
      } else if (r.tableRows.length > 0) {
        for (const row of r.tableRows) {
          dayCsv.push([r.promoter, ...row].join(','));
        }
      }
    }
    fs.writeFileSync(path.join(dataDir, 'bx18-day-report.csv'), dayCsv.join('\n'), 'utf-8');

    console.log(`\n✅ 数据已保存`);
    console.log(`  ${path.join(dataDir, 'bx18-all.json')}`);
    console.log(`  ${path.join(dataDir, 'bx18-effect.csv')}`);

  } finally {
    await browser.close();
  }
  process.exit(0);
}

main().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
