const MASTER_SS_ID = '1h2FX7Qv0XfM1Dgbd3mJqHlYYsvSbcRID5S0nmoy-zOA';
const DEST_FOLDER_ID = '1pjwT2QAFHwMGLcxiXxn4z8szh1xftrRj';
const TARGET_PREFIX = 'TODAYログ';

function syncTodayLogs() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // 二重実行防止
  try {
    const masterSheet = SpreadsheetApp.openById(MASTER_SS_ID).getSheetByName('シート1');
    const destFolder = DriveApp.getFolderById(DEST_FOLDER_ID);
    const files = DriveApp.getRootFolder().getFiles();
    let scanned = 0;

    while (files.hasNext()) {
      const file = files.next();
      scanned++;
      if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) continue;
      if (file.getId() === MASTER_SS_ID || !file.getName().startsWith(TARGET_PREFIX)) continue;

      try {
        const srcSheet = SpreadsheetApp.openById(file.getId()).getSheets()[0];
        const lastRow = srcSheet.getLastRow();
        let copied = 0;
        if (lastRow >= 3) {
          const data = srcSheet.getRange(3, 1, lastRow - 2, 6).getValues();
          const validRows = data.filter(row => row[0] !== '' || row[1] !== '');
          if (validRows.length > 0) {
            masterSheet.getRange(masterSheet.getLastRow() + 1, 1, validRows.length, 6).setValues(validRows);
            copied = validRows.length;
          }
        }
        file.moveTo(destFolder);
        console.log(`OK: "${file.getName()}" ${copied}行を追記して移動`);
      } catch (e) {
        console.error(`NG: "${file.getName()}" ${e && e.stack ? e.stack : e}`);
      }
    }
    console.log(`走査ファイル数=${scanned}`);
  } finally {
    lock.releaseLock();
  }
}

// 診断用: マイドライブ直下の全ファイルと判定結果をログ出力（エディタで手動実行）
function diagnose() {
  const root = DriveApp.getRootFolder();
  const it = root.getFiles();
  let n = 0;
  while (it.hasNext()) {
    const f = it.next();
    n++;
    const name = f.getName();
    const isSheet = f.getMimeType() === MimeType.GOOGLE_SHEETS;
    const match = name.startsWith(TARGET_PREFIX);
    let info = '';
    if (isSheet && match) {
      const s = SpreadsheetApp.openById(f.getId()).getSheets()[0];
      info = ` シート名=${s.getName()} lastRow=${s.getLastRow()} A3:B3=${JSON.stringify(s.getRange(3, 1, 1, 2).getValues())}`;
    }
    Logger.log(`[${isSheet ? 'SHEET' : f.getMimeType()}] "${name}" 前方一致=${match} 先頭コード=${name.charCodeAt(0)}${info}`);
  }
  Logger.log(`root直下ファイル数=${n}`);
  const m = SpreadsheetApp.openById(MASTER_SS_ID);
  Logger.log(`マスタ=${m.getName()} シート=${m.getSheets().map(s => s.getName())}`);
  Logger.log(`移動先フォルダ=${DriveApp.getFolderById(DEST_FOLDER_ID).getName()}`);
}

// 15分毎トリガーを（未作成なら）作成
function setupTrigger() {
  const exists = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'syncTodayLogs');
  if (!exists) ScriptApp.newTrigger('syncTodayLogs').timeBased().everyMinutes(15).create();
}
