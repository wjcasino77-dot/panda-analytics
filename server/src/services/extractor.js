const config = require('../config');

const API_PATTERN = config.browser.apiPattern || 'trpc|report|retention|query';
const TABLE_SELECTOR = config.browser.tableSelector || 'table';

function setupNetworkInterceptor(page) {
  const apiResponses = [];
  const allRequests = [];

  page.on('request', req => {
    const url = req.url();
    allRequests.push({ url, method: req.method(), type: req.resourceType() });
  });

  page.on('response', async resp => {
    const url = resp.url();
    const pattern = new RegExp(API_PATTERN, 'i');
    if (pattern.test(url)) {
      try {
        const json = await resp.json();
        apiResponses.push({ url, data: json });
      } catch {
        // not JSON, skip
      }
    }
  });

  return { apiResponses, allRequests, getNetworkLog: () => allRequests };
}

async function interceptRetentionData(page, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error('Network intercept timeout: no matching API response found'));
    }, timeout);

    const retentionPattern = /retention/i;

    page.on('response', async resp => {
      const url = resp.url();
      if (retentionPattern.test(url)) {
        try {
          const json = await resp.json();
          clearTimeout(timeoutId);
          const transformed = transformDayRetention(json);
          if (transformed) {
            console.log(`抓取 成功转换留存数据: ${transformed.cohorts.length} 个群组`);
            resolve(transformed);
          } else {
            resolve({ source: 'network', url, data: json });
          }
        } catch (e) {
          console.log(`抓取 API 响应解析失败: ${e.message}`);
        }
      }
    });
  });
}

function transformDayRetention(apiResponse) {
  try {
    const retentionList = apiResponse?.result?.data?.json?.data?.retentionList;
    if (!retentionList || !Array.isArray(retentionList) || retentionList.length === 0) {
      return null;
    }

    // 留存天数映射: count1 → 第1天, count2 → 第2天, ...
    const retentionDays = [1, 2, 3, 4, 5, 6, 9, 13, 29, 59];
    const headers = retentionDays.map(d => `第${d}天`);

    const cohorts = retentionList.map(entry => {
      const label = entry.time;
      const size = entry.count || 0;

      const periods = retentionDays.map(d => {
        const countKey = `count${d}`;
        const count = entry[countKey];
        if (count === undefined || count === null || size === 0) return null;
        return count / size;
      });

      // 同时也提取其他维度的原始数据
      const repeatPeriods = retentionDays.map(d => {
        const key = `repeatCount${d}`;
        const val = entry[key];
        if (val === undefined || val === null || size === 0) return null;
        return val / size;
      });

      return {
        label,
        size,
        periods,
        repeatRate: repeatPeriods,
        raw: {
          recharge: entry.recharge,
          withdrawCount: entry.withdrawCount,
          betting: entry.betting,
          validBetting: entry.validBetting,
          repeatRechargeCount: entry.repeatRechargeCount,
        },
      };
    });

    return {
      cohorts,
      headers,
      source: 'network',
      fetchedAt: new Date().toISOString(),
    };
  } catch (e) {
    console.log(`抓取 数据转换失败: ${e.message}`);
    return null;
  }
}

async function findRetentionInCollected(collectedResponses) {
  const retentionPattern = /retention/i;
  for (const resp of collectedResponses) {
    if (retentionPattern.test(resp.url) && resp.data) {
      const transformed = transformDayRetention(resp.data);
      if (transformed) {
        return transformed;
      }
      return { source: 'network', url: resp.url, data: resp.data };
    }
  }
  return null;
}

async function extractRetentionFromDOM(page) {
  const result = await page.evaluate((selector) => {
    function extractTableData(table) {
      const rows = table.querySelectorAll('tr');
      if (rows.length === 0) return null;

      const headerCells = rows[0].querySelectorAll('th, td');
      const headers = Array.from(headerCells).map(c => c.textContent.trim());

      const cohorts = [];
      for (let i = 1; i < rows.length; i++) {
        const cells = rows[i].querySelectorAll('td');
        if (cells.length < 2) continue;

        const label = cells[0]?.textContent?.trim() || '';
        const sizeText = cells[1]?.textContent?.replace(/[,\s]/g, '') || '0';
        const size = parseInt(sizeText, 10);
        const periods = [];

        for (let j = 2; j < cells.length; j++) {
          const val = cells[j]?.textContent?.trim();
          if (val && val !== '-' && val !== '---' && val !== '') {
            const num = parseFloat(val.replace('%', ''));
            periods.push(isNaN(num) ? null : (num > 1 ? num / 100 : num));
          } else {
            periods.push(null);
          }
        }

        if (label) {
          cohorts.push({ label, size: isNaN(size) ? 0 : size, periods });
        }
      }

      return { headers, cohorts };
    }

    // Try configured selector first
    const tables = document.querySelectorAll(selector);
    if (tables.length > 0) {
      const data = extractTableData(tables[0]);
      if (data && data.cohorts.length > 0) return data;
    }

    // Try data tables commonly used in admin panels
    const possibleSelectors = [
      '.el-table__body table',
      '.ant-table table',
      '.data-table table',
      'table.table',
      '.ivu-table table',
      'main table',
      '.content table',
      '[class*="table"] table',
      'table:not([style*="display: none"])',
    ];

    for (const sel of possibleSelectors) {
      const found = document.querySelector(sel);
      if (found) {
        const data = extractTableData(found);
        if (data && data.cohorts.length > 0) return data;
      }
    }

    // Last resort: any visible table
    const allTables = document.querySelectorAll('table');
    for (const tbl of allTables) {
      if (tbl.offsetParent !== null) {
        const data = extractTableData(tbl);
        if (data && data.cohorts.length > 0) return data;
      }
    }

    return null;
  }, TABLE_SELECTOR);

  if (result && result.cohorts && result.cohorts.length > 0) {
    return { ...result, source: 'dom', fetchedAt: new Date().toISOString() };
  }
  return null;
}

module.exports = {
  interceptRetentionData,
  findRetentionInCollected,
  extractRetentionFromDOM,
  setupNetworkInterceptor,
};
