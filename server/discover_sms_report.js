const { chromium } = require('playwright');
const scraper = require('./src/services/scraper');
const config = require('./src/config');
const storage = require('./src/services/storage');

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();

  // Collect all API responses
  const apiResponses = [];
  page.on('response', async (resp) => {
    const url = resp.url();
    if (url.includes('api2.b-4-s-f.com') || url.includes('trpc')) {
      try {
        const json = await resp.json();
        apiResponses.push({ url: url.slice(0, 350), time: Date.now() });
      } catch {}
    }
  });

  try {
    // Login
    console.log('登录中...');
    const cookies = storage.loadCookies();
    if (cookies) await context.addCookies(cookies);
    await page.goto(config.targetUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(3000);
    try { await page.waitForLoadState('load', { timeout: 15000 }); } catch {}
    const isLoggedIn = await scraper.checkLoggedIn(page);
    if (!isLoggedIn) await scraper.doLogin(page);
    console.log('已登录:', page.url().slice(0, 100));
    await page.waitForTimeout(2000);

    await page.waitForTimeout(1000);
    await page.screenshot({ path: storage.screenshotPath('bx18-full-menu'), fullPage: false });

    // Try to click "推广渠道报表" or "推广渠道报表新" menu items
    const reportPages = ['推广渠道报表新', '推广渠道报表', '推广效果报表', '多日用户数据', '每日用户数据'];
    for (const pageName of reportPages) {
      console.log(`\n=== 尝试点击 [${pageName}] ===`);
      const clicked = await page.evaluate((name) => {
        // Click parent submenus to expand
        const submenus = document.querySelectorAll('.ant-menu-submenu-title, [class*="submenu-title"]');
        Array.from(submenus).forEach(el => {
          const text = el.textContent.trim();
          if (text.includes('报表') || text.includes('查询') || text.includes('推广') || text.includes('渠道')) {
            el.click();
          }
        });
        return new Promise(r => setTimeout(() => {
          const items = document.querySelectorAll('.ant-menu-item, [class*="menu-item"]');
          const target = Array.from(items).find(el => el.textContent.trim() === name);
          if (target) { target.click(); r(true); }
          else r(false);
        }, 1000));
      }, pageName);

      if (clicked) {
        await page.waitForTimeout(5000);
        try { await page.waitForLoadState('networkidle', { timeout: 8000 }); } catch {}
        await page.waitForTimeout(3000);
        console.log('路由:', page.url().slice(0, 200));

        const analysis = await page.evaluate(() => {
          const ths = [];
          document.querySelectorAll('th, .ant-table-cell').forEach(el => {
            const t = el.textContent.trim();
            if (t && t.length < 30) ths.push(t);
          });
          const selects = [];
          document.querySelectorAll('.ant-select-selector').forEach(el => {
            const t = el.textContent.trim().slice(0, 80);
            if (t) selects.push(t);
          });
          const btns = [];
          document.querySelectorAll('button').forEach(el => {
            if (el.offsetParent !== null) {
              const t = el.textContent.trim().slice(0, 20);
              if (t) btns.push(t);
            }
          });
          const tableData = [];
          document.querySelectorAll('table tbody tr').forEach(tr => {
            const row = Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim()).filter(Boolean);
            if (row.length > 2) tableData.push(row.slice(0, 8));
          });
          return {
            selectors: [...new Set(selects)].slice(0, 20),
            headers: [...new Set(ths)].slice(0, 30),
            buttons: [...new Set(btns)].slice(0, 20),
            sampleRows: tableData.slice(0, 3),
          };
        });
        console.log('页面结构:', JSON.stringify(analysis, null, 2));
        await page.screenshot({ path: storage.screenshotPath(`bx18-${pageName}`), fullPage: false });
      } else {
        console.log(`  [${pageName}] 未找到菜单项`);
      }
    }
    console.log('\n=== 尝试点击 [每日用户数据] ===');
    const menuClicked = await page.evaluate(() => {
      // First find and click parent menus that might contain it
      const allMenuItems = document.querySelectorAll('.ant-menu-item, [class*="menu-item"]');
      const menuItems = Array.from(allMenuItems);
      const target = menuItems.find(el => el.textContent.trim() === '每日用户数据');
      if (target) { target.click(); return true; }
      return false;
    });
    if (menuClicked) {
      await page.waitForTimeout(5000);
      try { await page.waitForLoadState('networkidle', { timeout: 8000 }); } catch {}
      await page.waitForTimeout(3000);
      console.log('路由:', page.url().slice(0, 150));
    } else {
      console.log('未找到直接菜单项，尝试展开父菜单...');
      // Try to expand submenus under 报表查询
      await page.evaluate(() => {
        const allSubmenuTitles = document.querySelectorAll('.ant-menu-submenu-title, [class*="submenu-title"]');
        Array.from(allSubmenuTitles).forEach(el => {
          const text = el.textContent.trim();
          if (text.includes('报表') || text.includes('查询')) {
            el.click();
          }
        });
      });
      await page.waitForTimeout(2000);

      // Try again
      const clicked2 = await page.evaluate(() => {
        const allMenuItems = document.querySelectorAll('.ant-menu-item, [class*="menu-item"]');
        const target = Array.from(allMenuItems).find(el => el.textContent.trim() === '每日用户数据');
        if (target) { target.click(); return true; }
        return false;
      });
      if (clicked2) {
        await page.waitForTimeout(5000);
        try { await page.waitForLoadState('networkidle', { timeout: 8000 }); } catch {}
        await page.waitForTimeout(3000);
        console.log('路由:', page.url().slice(0, 150));
      }
    }

    // Check what route we're on and what data is displayed
    const currentRoute = page.url();
    console.log('当前URL:', currentRoute.slice(0, 200));

    // Analyze page content
    const pageAnalysis = await page.evaluate(() => {
      // Form elements
      const selects = [];
      document.querySelectorAll('.ant-select-selector, select').forEach(el => {
        const txt = el.textContent.trim().slice(0, 80);
        if (txt) selects.push(txt);
      });

      // Table headers
      const ths = [];
      document.querySelectorAll('th, .ant-table-cell').forEach(el => {
        const t = el.textContent.trim();
        if (t && t.length < 30) ths.push(t);
      });

      // Buttons
      const btns = [];
      document.querySelectorAll('button').forEach(el => {
        if (el.offsetParent !== null) {
          const t = el.textContent.trim().slice(0, 20);
          if (t) btns.push(t);
        }
      });

      // Tabs
      const tabs = [];
      document.querySelectorAll('.ant-tabs-tab').forEach(el => {
        const t = el.textContent.trim();
        if (t) tabs.push(t);
      });

      // Inputs
      const inputs = [];
      document.querySelectorAll('input:not([type="hidden"])').forEach(el => {
        const ph = el.placeholder || '';
        const val = el.value || '';
        if (ph || val) inputs.push({ placeholder: ph.slice(0, 30), value: val.slice(0, 30) });
      });

      return {
        selects: [...new Set(selects)].slice(0, 20),
        tableHeaders: [...new Set(ths)].slice(0, 40),
        buttons: [...new Set(btns)].slice(0, 20),
        tabs: [...new Set(tabs)].slice(0, 10),
        inputs: inputs.slice(0, 15),
      };
    });
    console.log('\n页面分析:', JSON.stringify(pageAnalysis, null, 2));

    // Take screenshot
    await page.screenshot({ path: storage.screenshotPath('bx18-daily-user'), fullPage: true });
    console.log('\n截图已保存');

    // Print recent API calls
    console.log('\n=== 最近的API调用 ===');
    const recentApis = apiResponses.filter(r => r.url.includes('trpc'));
    const seen = new Set();
    recentApis.forEach(r => {
      const key = r.url.split('?')[0];
      if (!seen.has(key)) {
        seen.add(key);
        console.log(r.url.slice(0, 350));
      }
    });

  } finally {
    await browser.close();
  }
  process.exit(0);
})().catch(e => { console.error('错误:', e.message); process.exit(1); });
