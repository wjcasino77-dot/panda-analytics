const { chromium } = require('playwright');
const scraper = require('./src/services/scraper');
const storage = require('./src/services/storage');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });

  const cookies = storage.loadCookies();
  if (cookies) await context.addCookies(cookies);

  const page = await context.newPage();
  const allResponses = [];

  page.on('response', async resp => {
    const url = resp.url();
    if (url.includes('api2.b-4-s-f.com')) {
      try {
        const json = await resp.json();
        allResponses.push({ url, data: json });
      } catch {}
    }
  });

  // Login
  console.log('登录中...');
  await page.goto('https://admin-2268-1875ab.j-d-0-q.com', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(2000);

  const isLoggedIn = await scraper.checkLoggedIn(page);
  if (!isLoggedIn) {
    await scraper.doLogin(page);
  }
  console.log('已登录:', page.url().slice(0, 100));

  // Navigate to retention report to trigger data load
  console.log('\n导航到留存报告...');
  await page.evaluate(() => { window.location.hash = '/reportQuery/retentionReport'; });
  await page.waitForTimeout(8000);
  try { await page.waitForLoadState('networkidle', { timeout: 10000 }); } catch {}
  await page.waitForTimeout(3000);

  // Find and print the key API responses
  for (const r of allResponses) {
    const url = r.url;

    // Print channelPromoter.list full response
    if (url.includes('channelPromoter.list')) {
      console.log('\n=== channelPromoter.list (推广商列表) ===');
      const data = r.data?.result?.data?.json?.data;
      if (data) {
        console.log('总数:', data.total || data.length);
        if (Array.isArray(data)) {
          data.forEach((item, i) => {
            console.log(`  [${i+1}] id=${item.id} name=${item.name} channelId=${item.channelId}`);
          });
        } else if (data.list) {
          data.list.forEach((item, i) => {
            console.log(`  [${i+1}] id=${item.id} name=${item.name} channelId=${item.channelId}`);
          });
        }
      } else {
        console.log(JSON.stringify(r.data).slice(0, 2000));
      }
    }

    // Print channel.channelIdList
    if (url.includes('channel.channelIdList')) {
      console.log('\n=== channel.channelIdList (渠道ID列表) ===');
      console.log(JSON.stringify(r.data).slice(0, 2000));
    }

    // Print dayRetention for data structure
    if (url.includes('channel.dayRetention')) {
      console.log('\n=== channel.dayRetention (日留存 - 部分数据) ===');
      const str = JSON.stringify(r.data);
      console.log(str.slice(0, 3000));
    }
  }

  await browser.close();
  process.exit(0);
})().catch(e => { console.error('错误:', e.message); process.exit(1); });
