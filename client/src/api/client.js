const BASE_URL = '/api';

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.message || res.statusText, res.status);
  }

  return res.json();
}

export function getRetentionData() {
  return request('/data/retention');
}

export function getRetentionHistory() {
  return request('/data/retention/history');
}

export function getScrapeStatus() {
  return request('/scrape/status');
}

export function triggerScrape(options = {}) {
  return request('/scrape', {
    method: 'POST',
    body: JSON.stringify(options),
  });
}

export function getApiStatus() {
  return request('/status');
}

// ---- Push / TG 推送 ----

export function getPushStatus() {
  return request('/push/status');
}

export function triggerPush() {
  return request('/push/trigger', { method: 'POST' });
}

export function testBot() {
  return request('/push/test-bot');
}

export function discoverChat() {
  return request('/push/discover-chat');
}

export { ApiError };
