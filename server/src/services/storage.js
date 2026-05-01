const fs = require('fs');
const path = require('path');
const config = require('../config');

const DATA_DIR = config.storage.dir;
const HISTORY_DIR = path.join(DATA_DIR, 'history');
const LATEST_FILE = path.join(DATA_DIR, 'retention-latest.json');
const COOKIES_FILE = path.join(DATA_DIR, 'cookies.json');
const STATUS_FILE = path.join(DATA_DIR, 'scrape-status.json');
const SCREENSHOT_DIR = path.join(DATA_DIR, 'screenshots');
const NETWORK_LOG_DIR = path.join(DATA_DIR, 'network-logs');

function screenshotPath(name) {
  ensureDir(SCREENSHOT_DIR);
  return path.join(SCREENSHOT_DIR, `${name}-${Date.now()}.png`);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function saveRetentionData(data) {
  ensureDir(DATA_DIR);
  ensureDir(HISTORY_DIR);

  const tmpFile = LATEST_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, LATEST_FILE);

  const fetchedAt = data.metadata?.fetchedAt || new Date().toISOString();
  const safeDate = fetchedAt.replace(/[:.]/g, '-');
  const historyFile = path.join(HISTORY_DIR, `retention-${safeDate}.json`);
  fs.writeFileSync(historyFile, JSON.stringify(data, null, 2), 'utf-8');

  pruneHistory();

  return { latestFile: LATEST_FILE, historyFile };
}

function loadLatestRetention() {
  if (!fs.existsSync(LATEST_FILE)) return null;
  try {
    const raw = fs.readFileSync(LATEST_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    const backup = LATEST_FILE.replace('.json', `-corrupted-${Date.now()}.json`);
    fs.renameSync(LATEST_FILE, backup);
    console.warn(`[Storage] Corrupted retention file moved to ${backup}`);
    return null;
  }
}

function listRetentionHistory() {
  ensureDir(HISTORY_DIR);
  const files = fs.readdirSync(HISTORY_DIR)
    .filter(f => f.endsWith('.json'))
    .sort()
    .reverse()
    .map(f => ({
      id: f,
      fetchedAt: f.replace('retention-', '').replace('.json', '').replace(/-/g, ':').replace(/T(\d{2}):(\d{2}):(\d{2})/, 'T$1:$2:$3'),
    }));
  return files;
}

function loadRetentionSnapshot(id) {
  const filePath = path.join(HISTORY_DIR, id);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function pruneHistory() {
  ensureDir(HISTORY_DIR);
  const files = fs.readdirSync(HISTORY_DIR)
    .filter(f => f.endsWith('.json'))
    .sort();
  while (files.length > config.storage.maxHistory) {
    const oldest = files.shift();
    fs.unlinkSync(path.join(HISTORY_DIR, oldest));
  }
}

function saveCookies(cookies) {
  ensureDir(DATA_DIR);
  fs.writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2), 'utf-8');
}

function loadCookies() {
  if (!fs.existsSync(COOKIES_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(COOKIES_FILE, 'utf-8'));
  } catch {
    return null;
  }
}

function saveScrapeStatus(status) {
  ensureDir(DATA_DIR);
  fs.writeFileSync(STATUS_FILE, JSON.stringify(status, null, 2), 'utf-8');
}

function loadScrapeStatus() {
  if (!fs.existsSync(STATUS_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(STATUS_FILE, 'utf-8'));
  } catch {
    return null;
  }
}

function saveNetworkLog(entries) {
  ensureDir(NETWORK_LOG_DIR);
  const file = path.join(NETWORK_LOG_DIR, `network-log-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(entries, null, 2), 'utf-8');
  return file;
}

module.exports = {
  saveRetentionData,
  loadLatestRetention,
  listRetentionHistory,
  loadRetentionSnapshot,
  saveCookies,
  loadCookies,
  saveScrapeStatus,
  loadScrapeStatus,
  saveNetworkLog,
  screenshotPath,
};
