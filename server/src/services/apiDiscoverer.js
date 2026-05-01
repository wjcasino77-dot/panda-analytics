const { chromium } = require('playwright');
const { authenticator } = require('otplib');
const config = require('../config');
const storage = require('./storage');
const path = require('path');
const fs = require('fs');

// 待探索的路由列表（后台 SPA hash 路由，作为菜单点击的补充）
const EXTRA_ROUTES = [
  '/reportQuery/retentionReport',
  '/reportQuery/allReport',
  '/dashboard',
];

async function discoverApis() {
  console.log('='.repeat(50));
  console.log('API 探索工具启动');
  console.log('='.repeat(50));

  // 收集所有 API 信息
  const discoveredApis = {};
  const navigationLog = [];

  let browser;
  try {
    browser = await chromium.launch({
      headless: false,
      args: ['--no-sandbox'],
    });

    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
    });

    const page = await context.newPage();

    // ---- 网络拦截：记录所有 API 请求/响应 ----
    page.on('response', async resp => {
      const url = resp.url();
      // 只关注后端 API
      if (url.includes('api2.b-4-s-f.com') || url.includes('/api/backend/')) {
        try {
          const json = await resp.json();
          // 提取 tRPC 过程名
          const procMatch = url.match(/trpc\/([^?]+)/);
          const procName = procMatch ? procMatch[1] : url;

          if (!discoveredApis[procName]) {
            discoveredApis[procName] = {
              procedure: procName,
              firstSeen: new Date().toISOString(),
              url,
              method: 'POST',
              sampleInput: null,
              sampleResponse: null,
              hitCount: 0,
              visitedFrom: [],
            };
          }

          discoveredApis[procName].hitCount++;

          // 提取请求参数（从 URL）
          const urlObj = new URL(url);
          const inputParam = urlObj.searchParams.get('input');
          if (inputParam && !discoveredApis[procName].sampleInput) {
            try {
              discoveredApis[procName].sampleInput = JSON.parse(decodeURIComponent(inputParam));
            } catch {}
          }

          // 保存示例响应（只保留结构，不保存大量数据）
          if (!discoveredApis[procName].sampleResponse) {
            discoveredApis[procName].sampleResponse = summarizeResponse(json);
          }
        } catch {
          // 不是 JSON 或解析失败，跳过
        }
      }
    });

    // ---- 控制台错误 ----
    page.on('console', msg => {
      if (msg.type() === 'error' && msg.text().includes('api2')) {
        // 只记录 API 相关的错误
      }
    });

    // ---- 第一步：登录 ----
    console.log('\n📌 第一步：登录后台');
    navigationLog.push({ step: 'login', time: new Date().toISOString() });
    await doLogin(page);
    console.log('✅ 登录成功');

    // 等待页面加载
    await page.waitForTimeout(3000);

    // ---- 第二步：展开菜单 → 点击所有子项 ----
    console.log('\n📌 第二步：遍历各页面');
    await page.waitForTimeout(3000);

    // 先收集菜单结构
    const allMenuItems = await page.evaluate(() => {
      const items = [];
      const seen = new Set();
      const selectors = [
        '.ant-menu-submenu-title',
        '.ant-menu-item',
        '[class*="menu-item"]',
        '[class*="submenu-title"]',
        '[class*="menu"] span',
        '[class*="menu"] a',
      ];
      for (const sel of selectors) {
        document.querySelectorAll(sel).forEach(el => {
          const text = (el.textContent || '').trim().slice(0, 25);
          if (text && text.length > 1 && !seen.has(text) && !/^\d{6,}$/.test(text)) {
            seen.add(text);
            items.push(text);
          }
        });
      }
      return items;
    });
    console.log(`找到 ${allMenuItems.length} 个菜单项: ${allMenuItems.slice(0, 15).join(', ')}...`);

    // 展开父菜单（重复多轮确保全部展开）
    console.log('\n  展开父菜单...');
    for (let round = 0; round < 5; round++) {
      const expanded = await page.evaluate(() => {
        let count = 0;
        const candidates = document.querySelectorAll(
          '.ant-menu-submenu-title, ' +
          '[class*="submenu-title"], ' +
          '[class*="submenu"] > div, ' +
          '[class*="menu-item-group"]'
        );
        candidates.forEach(el => {
          const parent = el.closest('[class*="submenu"]');
          if (!parent || parent.getAttribute('aria-expanded') !== 'true') {
            el.click();
            count++;
          }
        });
        return count;
      });
      console.log(`  第 ${round + 1} 轮: 展开 ${expanded} 个`);
      if (expanded === 0) break;
      await page.waitForTimeout(2000);
    }

    // 收集叶子菜单
    const leafItems = await page.evaluate(() => {
      const items = [];
      const seen = new Set();
      document.querySelectorAll(
        '.ant-menu-item, ' +
        '[class*="menu-item"]:not([class*="submenu"]):not([class*="group"])'
      ).forEach(el => {
        const text = (el.textContent || '').trim().slice(0, 25);
        if (text && text.length > 1 && !seen.has(text) && !/^\d+$/.test(text)) {
          seen.add(text);
          items.push(text);
        }
      });
      return items;
    });
    console.log(`\n  共 ${leafItems.length} 个业务页面:`);

    for (let i = 0; i < leafItems.length; i++) {
      const text = leafItems[i];
      console.log(`  [${i + 1}/${leafItems.length}] ${text}`);
      navigationLog.push({ step: `page:${text}`, time: new Date().toISOString() });
      try {
        const clicked = await page.evaluate((itemText) => {
          const all = document.querySelectorAll(
            '.ant-menu-item, ' +
            '[class*="menu-item"]:not([class*="submenu"])'
          );
          const target = Array.from(all).find(el =>
            (el.textContent || '').trim().slice(0, 25) === itemText
          );
          if (target) { target.click(); return true; }
          return false;
        }, text);
        if (clicked) {
          await page.waitForTimeout(4000);
          await page.evaluate(() => {
            document.querySelectorAll('.ant-tabs-tab').forEach((tab, i) => {
              if (i < 3 && tab.offsetParent !== null) {
                setTimeout(() => { try { tab.click(); } catch {} }, 100);
              }
            });
          });
          await page.waitForTimeout(3000);
        }
      } catch (err) {
        console.log(`    ⚠️: ${err.message}`);
      }
    }

    // 额外补充一些已知路由
    console.log('\n  补充探索已知路由...');
    for (const route of EXTRA_ROUTES) {
      try {
        await page.evaluate((h) => { window.location.hash = h; }, route);
        await page.waitForTimeout(3000);
        console.log(`  🔀 路由: ${route}`);
      } catch {}
    }

    // ---- 第三步：截图保存 ----
    try {
      await page.screenshot({ path: storage.screenshotPath('discovery'), fullPage: false });
      console.log('\n✅ 已保存探索截图');
    } catch {}

    await browser.close();

    // ---- 第四步：生成报告 ----
    console.log('\n' + '='.repeat(50));
    console.log('📊 API 探索结果');
    console.log('='.repeat(50));

    const apiList = Object.values(discoveredApis).sort((a, b) => a.procedure.localeCompare(b.procedure));
    console.log(`共发现 ${apiList.length} 个 API 接口:\n`);
    apiList.forEach(api => {
      console.log(`  📡 ${api.procedure}`);
      console.log(`     请求次数: ${api.hitCount}`);
      if (api.sampleInput) {
        const inputStr = JSON.stringify(api.sampleInput).slice(0, 200);
        console.log(`     参数: ${inputStr}`);
      }
    });

    // ---- 保存到文件 ----
    const discoveryDir = path.join(config.storage.dir, 'api-discovery');
    if (!fs.existsSync(discoveryDir)) {
      fs.mkdirSync(discoveryDir, { recursive: true });
    }

    const timestamp = Date.now();
    const report = {
      discoveredAt: new Date().toISOString(),
      totalApis: apiList.length,
      apis: apiList,
      navigationLog,
      routesVisited: [],
    };

    const reportPath = path.join(discoveryDir, `api-catalog-${timestamp}.json`);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\n📁 API 目录已保存: ${reportPath}`);

    // 同时保存简化的纯文本版本
    const summaryPath = path.join(discoveryDir, `api-summary-${timestamp}.txt`);
    const summaryLines = apiList.map((api, i) => {
      const input = api.sampleInput
        ? JSON.stringify(api.sampleInput).slice(0, 150)
        : '(无参数)';
      return `${i + 1}. ${api.procedure}\n   请求次数: ${api.hitCount}\n   参数: ${input}\n`;
    });
    fs.writeFileSync(summaryPath, `Panda Admin API 发现报告\n${'='.repeat  (40)}\n发现时间: ${report.discoveredAt}\n接口总数: ${apiList.length}\n\n${summaryLines.join('\n')}`, 'utf8');
    console.log(`📁 API 摘要已保存: ${summaryPath}`);

    // 每类 API 单独保存详细请求/响应示例
    const detailsDir = path.join(discoveryDir, `details-${timestamp}`);
    if (!fs.existsSync(detailsDir)) {
      fs.mkdirSync(detailsDir, { recursive: true });
    }
    for (const api of apiList) {
      const safeName = api.procedure.replace(/[^a-zA-Z0-9]/g, '_');
      const detailPath = path.join(detailsDir, `${safeName}.json`);
      fs.writeFileSync(detailPath, JSON.stringify(api, null, 2), 'utf8');
    }
    console.log(`📁 API 详情已保存到: ${detailsDir}/`);

    return report;
  } catch (err) {
    console.error('\n❌ 探索失败:', err.message);
    if (browser) {
      try { await browser.close(); } catch {}
    }
    throw err;
  }
}

async function doLogin(page) {
  const { username, password, totpSecret } = config.login;
  const targetUrl = config.targetUrl;

  // 加载缓存的 cookies
  const cookies = storage.loadCookies();
  if (cookies) {
    await page.context().addCookies(cookies);
  }

  await page.goto(targetUrl, {
    waitUntil: 'domcontentloaded',
    timeout: config.browser.timeout,
  });

  try {
    await page.waitForLoadState('load', { timeout: 15000 });
  } catch {}

  await page.waitForTimeout(3000);

  // 检查是否已登录
  const currentUrl = page.url().toLowerCase();
  const isLoggedIn = !(
    currentUrl.includes('login') ||
    (await page.$('input[type="password"]'))
  );

  if (isLoggedIn) {
    console.log('  Cookie 有效，已登录');
    return;
  }

  console.log('  需要登录...');

  // 查找登录表单
  const usernameInput = await page.$('input[type="text"], input[name="username"], input[name="account"], input[placeholder*="账号"], input[placeholder*="用户"]');
  const passwordInput = await page.$('input[type="password"]');

  if (!usernameInput || !passwordInput) {
    throw new Error('未找到登录表单');
  }

  // 查找安全密钥输入框
  const allInputs = await page.$$('input');
  let secretInput = null;
  for (const inp of allInputs) {
    const ph = ((await inp.getAttribute('placeholder')) || '').toLowerCase();
    const name = ((await inp.getAttribute('name')) || '').toLowerCase();
    if (/安全|密钥|secret|token|totp|code/.test(ph) || /安全|密钥|secret|token|totp|code/.test(name)) {
      secretInput = inp;
      break;
    }
  }

  // 填入安全密钥（TOTP 动态码）
  if (secretInput && totpSecret) {
    const code = authenticator.generate(totpSecret);
    console.log(`  填入 TOTP 动态码到安全密钥`);
    await secretInput.click();
    await secretInput.fill(code);
  }

  await usernameInput.click();
  await usernameInput.fill(username);
  await passwordInput.click();
  await passwordInput.fill(password);

  // 点击登录按钮
  let submitBtn = await page.$('button[type="submit"], button:has-text("登录"), button:has-text("Login"), button:has-text("Sign in"), input[type="submit"], button:has-text("登 录"), button:has-text("确认"), button');
  if (!submitBtn) {
    submitBtn = await page.$('[class*="login"] button, [class*="login"] a, [class*="submit"], [class*="btn-primary"], .el-button--primary');
  }
  if (!submitBtn) {
    throw new Error('未找到登录按钮');
  }

  await submitBtn.click();
  await page.waitForTimeout(2000);

  // 检查 TOTP 弹窗
  const totpInputEl = await page.$('input[type="text"], input[name="code"], input[placeholder*="验证"], input[placeholder*="code"], input[maxlength="6"]');
  if (totpInputEl && totpSecret) {
    console.log('  需要 TOTP 验证，填入动态码...');
    const totpCode = authenticator.generate(totpSecret);
    await page.evaluate((code) => {
      const inputs = document.querySelectorAll('input');
      const codeInput = Array.from(inputs).find(i =>
        /code|验证|token|totp|6/.test(i.placeholder || '') ||
        (i.type === 'text' && i.maxLength === 6)
      ) || inputs[inputs.length - 1];
      if (codeInput) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(codeInput, code);
        codeInput.dispatchEvent(new Event('input', { bubbles: true }));
        codeInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const btns = document.querySelectorAll('button');
      const confirmBtn = Array.from(btns).find(b =>
        /确定|验证|确认|提交|Verify|Confirm/.test(b.textContent)
      );
      if (confirmBtn) { confirmBtn.click(); return true; }
      return false;
    }, totpCode);
    await page.waitForTimeout(3000);
  }

  // 检查指纹绑定
  const pageText = await page.evaluate(() => document.body?.innerText || '');
  if (pageText.includes('指纹ID') || pageText.includes('安全密钥')) {
    console.log('  指纹绑定，点击"登 录"...');
    const fingerprintBtn = await page.$('button:has-text("登 录")');
    if (fingerprintBtn) {
      await fingerprintBtn.click();
      await page.waitForTimeout(3000);
    }
  }

  // 等待跳转
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(1000);
    const url = page.url().toLowerCase();
    if (!url.includes('login') && !url.includes('auth')) {
      console.log(`  已跳转到: ${page.url()}`);
      const newCookies = await page.context().cookies();
      storage.saveCookies(newCookies);
      return;
    }
  }

  throw new Error('登录失败，无法进入后台');
}

// 汇总响应结构（只提取 key 和类型，不保存大量数据）
function summarizeResponse(json) {
  if (!json || typeof json !== 'object') return json;

  function summarize(obj, depth = 0) {
    if (depth > 5) return '[max depth]';
    if (obj === null) return null;
    if (typeof obj !== 'object') return typeof obj;

    if (Array.isArray(obj)) {
      if (obj.length === 0) return '[]';
      return [summarize(obj[0], depth + 1)];
    }

    const result = {};
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'object' && value !== null) {
        result[key] = summarize(value, depth + 1);
      } else {
        result[key] = typeof value;
      }
    }
    return result;
  }

  return summarize(json);
}

// 直接运行
if (require.main === module) {
  discoverApis().then(report => {
    console.log(`\n🎉 API 探索完成！共发现 ${report.totalApis} 个接口`);
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { discoverApis };
