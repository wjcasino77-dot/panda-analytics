const { chromium } = require('playwright');
const { authenticator } = require('otplib');
const config = require('../config');
const storage = require('./storage');
const { interceptRetentionData, findRetentionInCollected, extractRetentionFromDOM, setupNetworkInterceptor } = require('./extractor');

const STATUS = {
  isScraping: false,
  lastRunAt: null,
  lastRunSuccess: null,
  lastRunError: null,
};

function getStatus() {
  return { ...STATUS };
}

async function scrape(headlessOverride) {
  if (STATUS.isScraping) {
    throw Object.assign(new Error('Scrape already in progress'), { statusCode: 409 });
  }

  STATUS.isScraping = true;
  let browser;

  try {
    const isHeadless = headlessOverride !== undefined ? headlessOverride : config.browser.headless;

    browser = await chromium.launch({
      headless: isHeadless,
      args: ['--no-sandbox'],
    });

    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
    });

    const cookies = storage.loadCookies();
    if (cookies) {
      await context.addCookies(cookies);
    }

    const page = await context.newPage();

    const { apiResponses, allRequests } = setupNetworkInterceptor(page);

    page.on('console', msg => {
      if (msg.type() === 'error') {
        console.log(`[页面错误] ${msg.text()}`);
      }
    });

    console.log('抓取 正在访问目标网址...');
    await page.goto(config.targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: config.browser.timeout,
    });

    try {
      await page.waitForLoadState('load', { timeout: 15000 });
    } catch {
      // 页面可能保持加载状态（SPA 长连接），不影响
    }
    console.log(`抓取 页面已加载: ${page.url()}`);

    await page.waitForTimeout(3000);

    const isLoggedIn = await checkLoggedIn(page);
    if (!isLoggedIn) {
      console.log('抓取 未登录，正在进行登录...');
      await doLogin(page);
    } else {
      console.log('抓取 Cookie 有效，已登录状态');
    }

    // 登录后导航到留存报告
    console.log(`抓取 当前页面: ${page.url()}`);
    let result = null;
    if (!page.url().includes('retentionReport')) {
      console.log('抓取 正在导航到留存报告...');
      // 在导航前设置拦截，避免错过 API 响应
      const interceptPromise = tryInterceptData(page);
      await navigateToRetentionReport(page);
      console.log('抓取 等待报告数据加载...');
      await page.waitForTimeout(5000);

      // 先在已收集的响应中查找留存数据
      result = await findRetentionInCollected(apiResponses);
      if (!result) {
        try {
          result = await interceptPromise;
        } catch (e) {
          console.log(`抓取 网络拦截未命中: ${e.message}`);
        }
      }
    } else {
      console.log('抓取 等待报告数据加载...');
      await page.waitForTimeout(5000);
    }

    try {
      await page.screenshot({ path: storage.screenshotPath('report'), fullPage: false });
      console.log('抓取 已保存截图');
    } catch {}

    if (!result) {
      result = await tryInterceptData(page);
    }

    if (!result) {
      console.log('抓取 网络拦截未命中，尝试 DOM 提取...');
      result = await tryDomExtraction(page);
    }

    if (!result) {
      console.log('抓取 正在保存网络请求日志用于调试...');
      storage.saveNetworkLog(allRequests);
      throw new Error('无法从页面提取留存数据，网络日志已保存用于调试');
    }

    const currentCookies = await context.cookies();
    storage.saveCookies(currentCookies);

    const enrichedResult = {
      ...result,
      metadata: {
        ...(result.metadata || {}),
        fetchedAt: new Date().toISOString(),
        source: result.source || 'unknown',
      },
    };

    STATUS.lastRunAt = new Date().toISOString();
    STATUS.lastRunSuccess = true;
    STATUS.lastRunError = null;

    return enrichedResult;
  } catch (err) {
    STATUS.lastRunAt = new Date().toISOString();
    STATUS.lastRunSuccess = false;
    STATUS.lastRunError = err.message;
    throw err;
  } finally {
    STATUS.isScraping = false;
    if (browser) {
      try { await browser.close(); } catch {}
    }
  }
}

async function checkLoggedIn(page) {
  const currentUrl = page.url().toLowerCase();
  if (currentUrl.includes('login') || currentUrl.includes('signin') || currentUrl.includes('auth')) {
    return false;
  }

  const passwordField = await page.$('input[type="password"]');
  if (passwordField) {
    return false;
  }

  const loginBtnCheck = await page.evaluate(() => {
    const btns = document.querySelectorAll('button');
    return Array.from(btns).some(b => /登\s*录|login|sign\s*in/i.test(b.textContent));
  });
  if (loginBtnCheck) {
    return false;
  }

  return true;
}

async function doLogin(page) {
  const { username, password, totpSecret } = config.login;

  if (!username || !password) {
    throw new Error('请在 .env 中设置 PANDA_USERNAME 和 PANDA_PASSWORD');
  }

  await page.waitForTimeout(1000);

  const usernameInput = await page.$('input[type="text"], input[name="username"], input[name="account"], input[placeholder*="账号"], input[placeholder*="用户"]');
  const passwordInput = await page.$('input[type="password"]');

  if (!usernameInput || !passwordInput) {
    const pageContent = await page.content();
    console.log(`抓取 页面 URL: ${page.url()}`);
    throw new Error('未找到登录表单，页面结构可能不兼容');
  }

  // 查找安全密钥输入框
  const allInputs = await page.$$('input');
  let secretInput = null;
  for (const inp of allInputs) {
    const type = await inp.getAttribute('type');
    const ph = ((await inp.getAttribute('placeholder')) || '').toLowerCase();
    const name = ((await inp.getAttribute('name')) || '').toLowerCase();
    if (/安全|密钥|secret|token|totp|code/.test(ph) || /安全|密钥|secret|token|totp|code/.test(name)) {
      secretInput = inp;
      break;
    }
  }

  // 如果找到安全密钥输入框，填入 TOTP 动态码
  let preTotpCode = null;
  if (secretInput && totpSecret) {
    preTotpCode = authenticator.generate(totpSecret);
    console.log(`抓取 检测到安全密钥输入框，正在填入 TOTP 动态码: ${preTotpCode}`);
    await secretInput.click();
    await secretInput.fill(preTotpCode);
  }

  await usernameInput.click();
  await usernameInput.fill(username);
  await passwordInput.click();
  await passwordInput.fill(password);

  let submitBtn = await page.$('button[type="submit"], button:has-text("登录"), button:has-text("Login"), button:has-text("Sign in"), input[type="submit"], button:has-text("登 录"), button:has-text("确认"), button');
  if (!submitBtn) {
    submitBtn = await page.$('[class*="login"] button, [class*="login"] a, [class*="submit"], [class*="btn-primary"], .el-button--primary');
  }
  if (!submitBtn) {
    const formBtn = await findSubmitButton(page);
    if (formBtn) submitBtn = formBtn;
  }
  if (!submitBtn) {
    throw new Error('未找到登录按钮');
  }

  await submitBtn.click();
  await page.waitForTimeout(2000);

  // Step 2: 检查是否需要 TOTP 两步验证
  const totpInput = await page.$('input[type="text"], input[name="code"], input[placeholder*="验证"], input[placeholder*="code"], input[maxlength="6"]');
  if (totpInput) {
    console.log('抓取 需要 TOTP 验证，正在生成动态码...');

    if (!totpSecret) {
      throw new Error('需要 TOTP 验证，但 .env 中未设置 PANDA_TOTP_SECRET');
    }

    const totpCode = authenticator.generate(totpSecret);
    console.log(`抓取 生成的 TOTP 动态码: ${totpCode}`);

    // 用 fill 直接填充（不需点击聚焦，因为 modal 遮罩会拦截点击）
    // 使用 DOM API 绕过 modal 遮罩层填写 TOTP 并提交
    const submitted = await page.evaluate((code) => {
      // 找到 TOTP 输入框（密码框或 6 位数字框）
      const inputs = document.querySelectorAll('input');
      const codeInput = Array.from(inputs).find(i =>
        /code|验证|token|totp|6/.test(i.placeholder || '') ||
        (i.type === 'text' && i.maxLength === 6)
      ) || inputs[inputs.length - 1];

      if (codeInput) {
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype, 'value'
        ).set;
        nativeInputValueSetter.call(codeInput, code);
        codeInput.dispatchEvent(new Event('input', { bubbles: true }));
        codeInput.dispatchEvent(new Event('change', { bubbles: true }));
      }

      // 点击确认按钮
      const btns = document.querySelectorAll('button');
      const confirmBtn = Array.from(btns).find(b =>
        /确定|验证|确认|提交|Verify|Confirm/.test(b.textContent)
      );
      if (confirmBtn) {
        confirmBtn.click();
        return true;
      }
      return false;
    }, totpCode);

    if (!submitted) {
      // 输入6位数字后尝试回车提交
      await page.keyboard.press('Enter');
    }

    await page.waitForTimeout(3000);

    // 检查 auth.login 的 API 响应
    const lastResponse = await page.evaluate(() => {
      // 从页面全局变量获取 tRPC 响应（如果框架有记录）
      return window.__lastAuthResponse || null;
    });

    // 检查 TOTP 弹窗是否还在，以及页面按钮详情
    const afterTotpInfo = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button')).map(b => ({
        text: b.textContent?.trim().slice(0, 30),
        classes: b.className.slice(0, 40),
        visible: b.offsetParent !== null,
        rect: b.getBoundingClientRect(),
      }));
      const modals = document.querySelectorAll('[class*="modal"]').length;
      const pageText = (document.body?.innerText || '').slice(0, 200);
      return { btns, modals, pageText };
    });
    console.log(`抓取 TOTP 后页面状态: ${JSON.stringify(afterTotpInfo, null, 2)}`);

    // 检查是否出现指纹绑定页面，先填写安全密钥再点击"登 录"完成绑定
    const hasFingerprint = afterTotpInfo.pageText.includes('指纹ID') || afterTotpInfo.pageText.includes('安全密钥');
    if (hasFingerprint) {
      console.log('抓取 检测到指纹绑定页面，正在填写安全密钥并绑定...');

      // 先填写安全密钥输入框
      const secretFilled = await page.evaluate((secret) => {
        // 查找安全密钥输入框（可能是 text 或 password 类型）
        const inputs = document.querySelectorAll('input');
        const secretInput = Array.from(inputs).find(i =>
          /安全|密钥|secret|key|token/.test(i.placeholder || '') ||
          (i.type === 'text' && i.maxLength >= 16) ||
          (i.type === 'password' && !document.querySelector('input[type="password"]'))
        );
        if (secretInput) {
          const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
          ).set;
          nativeInputValueSetter.call(secretInput, secret);
          secretInput.dispatchEvent(new Event('input', { bubbles: true }));
          secretInput.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
        return false;
      }, totpSecret);

      console.log(`抓取 安全密钥填写${secretFilled ? '成功' : '（未找到输入框）'}`);

      await page.waitForTimeout(500);

      // 点击"登 录"完成绑定
      const bound = await page.evaluate(() => {
        const btns = document.querySelectorAll('button');
        const loginBtn = Array.from(btns).find(b =>
          /登\s*录/.test(b.textContent) && b.offsetParent !== null
        );
        if (loginBtn) {
          loginBtn.click();
          return true;
        }
        return false;
      });
      console.log(`抓取 指纹绑定按钮点击${bound ? '成功' : '失败'}`);
      await page.waitForTimeout(3000);
    }

    // 关闭可能残留的安全密钥弹窗（ant-modal-close）
    await page.evaluate(() => {
      const closeBtns = document.querySelectorAll('.ant-modal-close, [class*="modal-close"]');
      closeBtns.forEach(btn => btn.click());
    });

    await page.waitForTimeout(2000);
  }

  // 等待 SPA 处理登录状态
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(1000);
    const url = page.url();
    if (!url.includes('login') && !url.includes('auth')) {
      console.log(`抓取 SPA 已跳转到: ${url}`);
      return;
    }
  }

  // 仍然在登录页 - 但我们已经完成了所有步骤，直接导航到报告
  console.log('抓取 SPA 未自动跳转，手动导航到报告页...');
  await page.evaluate(() => { window.location.hash = '/reportQuery/retentionReport'; });
  await page.waitForTimeout(4000);
  const finalUrl = page.url();
  if (finalUrl.includes('login')) {
    const pageText = await page.evaluate(() => document.body?.innerText?.slice(0, 200) || '');
    console.log(`抓取 页面内容: ${pageText}`);
    throw new Error('登录失败，无法进入管理后台');
  }
  console.log(`抓取 已到达页面: ${finalUrl}`);
}

async function findSubmitButton(page) {
  const buttons = await page.evaluate(() => {
    const all = document.querySelectorAll('button, input[type="submit"], a[class*="btn"], [class*="button"], [class*="btn-"], [role="button"]');
    return Array.from(all).map(el => ({
      tag: el.tagName,
      type: el.type || '',
      text: el.textContent?.trim().slice(0, 30) || '',
      className: el.className?.slice(0, 50) || '',
      id: el.id || '',
      visible: el.offsetParent !== null,
    }));
  });
  console.log(`抓取 页面按钮列表: ${JSON.stringify(buttons, null, 2)}`);
  const form = await page.$('form');
  if (form) {
    const formButtons = await form.$$('button, [type="submit"], [role="button"]');
    if (formButtons.length > 0) {
      return formButtons[formButtons.length - 1];
    }
  }
  return null;
}

async function navigateToRetentionReport(page) {
  const hashRoute = '/reportQuery/retentionReport';
  const fullUrl = config.targetUrl + '#/reportQuery/retentionReport';

  const currentUrl = page.url();
  if (currentUrl.includes(hashRoute)) {
    return;
  }

  if (currentUrl.includes(config.targetUrl.split('#')[0])) {
    await page.evaluate((route) => {
      window.location.hash = route;
    }, hashRoute);
  } else {
    await page.goto(fullUrl, {
      waitUntil: 'domcontentloaded',
      timeout: config.browser.timeout,
    });
  }

  // Wait for the SPA to load the report component
  await page.waitForTimeout(5000);

  // Wait for no network activity for 500ms, but don't fail if it keeps going
  try {
    await page.waitForLoadState('networkidle', { timeout: 10000 });
  } catch {
    // ignore - SPA likely has persistent connections
  }
}

async function tryInterceptData(page) {
  try {
    const result = await interceptRetentionData(page, 15000);
    console.log(`抓取 通过 API 拦截到数据: ${result.cohorts?.length || 0} 个群组`);
    return result;
  } catch (err) {
    console.log(`抓取 API 拦截未命中: ${err.message}`);
    return null;
  }
}

async function tryDomExtraction(page) {
  try {
    const result = await extractRetentionFromDOM(page);
    if (result && result.cohorts && result.cohorts.length > 0) {
      console.log(`抓取 从 DOM 提取到 ${result.cohorts.length} 个群组`);
      return result;
    }
    if (result && result.error) {
      console.log(`抓取 DOM 提取失败: ${result.error}`);
    }
    return null;
  } catch (err) {
    console.log(`抓取 DOM 提取异常: ${err.message}`);
    return null;
  }
}

async function runOnce(headless = false) {
  const data = await scrape(headless);
  storage.saveRetentionData(data);
  console.log(`抓取 数据已保存: ${data.cohorts?.length || 0} 个群组`);
  return data;
}

module.exports = {
  scrape,
  runOnce,
  getStatus,
  doLogin,
  checkLoggedIn,
};
