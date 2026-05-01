const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');

const SHEET_ID = '1M6W5G90UgEED7VCto7A2HJgy6gpNvopAJHi3rGDZkzY';
const SERVICE_ACCOUNT_PATH = path.resolve(__dirname, '../../data/service-account.json');
const PROMOTERS_PATH = path.resolve(__dirname, '../../data/bx18-promoters.csv');

async function updateSmsSheet() {
  // Read CSV
  const csv = fs.readFileSync(PROMOTERS_PATH, 'utf-8').trim();
  const rows = csv.split('\n').map(line => line.split(','));

  console.log(`读取到 ${rows.length - 1} 条推广数据`);

  // Auth
  const { GoogleAuth } = require('google-auth-library');
  const auth = new GoogleAuth({
    keyFile: SERVICE_ACCOUNT_PATH,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });

  // Check if "bx18推广" tab exists, create if not
  const sheetInfo = await sheets.spreadsheets.get({ spreadsheetId: SHEET_ID });
  let sheetName = 'bx18推广';
  const existingSheet = sheetInfo.data.sheets.find(s => s.properties.title === sheetName);

  if (!existingSheet) {
    console.log('创建新工作表: bx18推广');
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SHEET_ID,
      requestBody: {
        requests: [{ addSheet: { properties: { title: sheetName } } }],
      },
    });
  }

  // Clear existing data
  console.log('清空旧数据...');
  try {
    await sheets.spreadsheets.values.clear({
      spreadsheetId: SHEET_ID,
      range: `${sheetName}!A:Z`,
    });
  } catch (e) {
    console.log('清空提示:', e.message);
  }

  // Write new data
  console.log('写入新数据...');
  await sheets.spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `${sheetName}!A1`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: rows },
  });

  console.log(`✅ 已完成！共更新 ${rows.length} 行（含表头）`);
  return { total: rows.length };
}

module.exports = { updateSmsSheet };

// Run directly
if (require.main === module) {
  updateSmsSheet().catch(e => console.error('失败:', e.message));
}
