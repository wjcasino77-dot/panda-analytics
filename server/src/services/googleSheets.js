const { google } = require('googleapis');
const path = require('path');

const SHEET_ID = '1M6W5G90UgEED7VCto7A2HJgy6gpNvopAJHi3rGDZkzY';
const SERVICE_ACCOUNT_PATH = path.resolve(__dirname, '../../data/service-account.json');

let authClient = null;
let sheets = null;

async function getAuth() {
  if (authClient) return authClient;
  const { GoogleAuth } = require('google-auth-library');
  authClient = new GoogleAuth({
    keyFile: SERVICE_ACCOUNT_PATH,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  return authClient;
}

async function getSheets() {
  if (sheets) return sheets;
  const auth = await getAuth();
  sheets = google.sheets({ version: 'v4', auth });
  return sheets;
}

async function getSheetData(range) {
  const s = await getSheets();
  const resp = await s.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: range || 'Sheet1',
  });
  return resp.data.values || [];
}

async function updateSheet(range, values) {
  const s = await getSheets();
  await s.spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });
}

async function appendSheet(range, values) {
  const s = await getSheets();
  await s.spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values },
  });
}

async function clearSheet(range) {
  const s = await getSheets();
  await s.spreadsheets.values.clear({
    spreadsheetId: SHEET_ID,
    range,
  });
}

async function getSheetInfo() {
  const s = await getSheets();
  const resp = await s.spreadsheets.get({
    spreadsheetId: SHEET_ID,
  });
  return resp.data;
}

module.exports = {
  getSheetData,
  updateSheet,
  appendSheet,
  clearSheet,
  getSheetInfo,
};
