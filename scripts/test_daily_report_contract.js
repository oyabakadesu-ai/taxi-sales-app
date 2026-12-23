'use strict';
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync('android/app/src/main/assets/www/index.html', 'utf8');
const java = fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java', 'utf8');
const manifest = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const workflow = fs.readFileSync('.github/workflows/android-apk.yml', 'utf8');

function extractFunction(source, name) {
  const re = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\(');
  const match = re.exec(source);
  assert(match, 'missing function: ' + name);
  const open = source.indexOf('{', match.index);
  let depth = 0, quote = '', escaped = false, line = false, block = false;
  for (let i = open; i < source.length; i++) {
    const c = source[i], n = source[i + 1];
    if (line) { if (c === '\\n') line = false; continue; }
    if (block) { if (c === '*' && n === '/') { block = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (c === '\\\\') escaped = true;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && n === '/') { line = true; i++; continue; }
    if (c === '/' && n === '*') { block = true; i++; continue; }
    if (c === "'" || c === '"' || c === '\\`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return source.slice(match.index, i + 1);
  }
  throw new Error('unterminated function: ' + name);
}

// ChatGPT-to-app import UI and JSON/receive handlers must be fully absent.
for (const text of [
  'チャッピーの読み取り結果をアプリに取り込む',
  'assistantResponseJson', 'assistantImportStatus', 'assistantBatchPreview',
  'assistantResultDate', 'assistantStartTime', 'assistantEndTime',
  'assistantOperatingCount', 'assistantLandingCount', 'assistantDispatchCount',
  'assistantTotalRevenue', 'assistantPayrollRevenue', 'pendingChatGPTDocuments',
  'function assistantStructuredValue(', 'function assistantNormalizeResponseObject(',
  'function importAssistantResponse(', 'function receiveChatGPTResult(',
  'window.receiveChatGPTResult', 'function buildAssistantStructuredDocument(',
  'function saveAssistantStructuredDocument(', 'function applyAssistantStructuredReport('
]) assert(!html.includes(text), 'ChatGPT import residue remains: ' + text);
for (const text of [
  'pendingChatGPTResult', 'handleIncomingShare', 'deliverPendingChatGPTResult',
  'Intent.ACTION_SEND', 'PROCESS_TEXT', 'onNewIntent(Intent intent)'
]) assert(!java.includes(text), 'Android share receiver residue remains: ' + text);
assert(!manifest.includes('android.intent.action.SEND'), 'Manifest still accepts ACTION_SEND');
assert(!manifest.includes('android.intent.action.PROCESS_TEXT'), 'Manifest still accepts PROCESS_TEXT');
assert(manifest.includes('android.intent.action.MAIN') && manifest.includes('android.intent.category.LAUNCHER'),
  'normal launcher entry must remain');

// Local assistant, OCR review, report processing, and common document state remain.
for (const text of [
  'assistantPanel', 'assistantAsk', 'assistantSafeAction', 'assistantReviewDetailOcr',
  'currentDocumentData', 'reanalysisDocumentId', 'readReportPhoto',
  'classifyReportBatchFiles', 'function storeOriginalPhoto(', 'function getOriginalPhoto(',
  'function saveDocument(', 'documentSaveStatus', 'savedDocuments'
]) assert(html.includes(text), 'local assistant/OCR/report feature was removed: ' + text);
assert(java.includes('AndroidJapaneseOcrBridge'), 'Android OCR bridge must remain');
assert(java.includes('Intent.ACTION_OPEN_DOCUMENT'), 'normal photo/document picker must remain');

// Original photos must be stored before the report record is committed.
{
  const save = extractFunction(html, 'saveDocument');
  const photoWrite = save.indexOf('await storeOriginalPhoto(id,currentPhotoFile)');
  const documentCommit = save.indexOf('setSavedDocuments(docs)');
  assert(photoWrite >= 0 && documentCommit > photoWrite,
    'original photo must be stored before the document record is committed');
  assert(/catch\\s*\\(/.test(save), 'photo write failure must be handled');
}

// Google Drive backup and phone-migration restoration must remain unchanged.
// The legacy filename includes "ChatGPT" but is a Drive backup name, not a share receiver.
for (const text of [
  'buildCloudBackupJson', 'CLOUD_BACKUP_KEYS', 'syncCloudBackupNow',
  'queueCloudBackupSync', 'disconnectCloudBackup', 'ChatGPT用データ'
]) assert(html.includes(text), 'Drive backup compatibility missing: ' + text);
for (const text of [
  'CloudBackupBridge', 'KEY_CLOUD_FOLDER_URI', 'takePersistableUriPermission',
  'saveJson', 'buildCloudBackupJson', 'ChatGPT用データ'
]) assert(java.includes(text), 'Android Drive backup bridge missing: ' + text);
for (const path of [
  'scripts/test_cloud_backup_contract.js',
  'scripts/test_phone_migration_backup.js'
]) assert(fs.existsSync(path), 'backup regression test missing: ' + path);
for (const test of ['test_daily_report_contract.js','test_cloud_backup_contract.js','test_phone_migration_backup.js']) {
  assert(workflow.includes(test), 'Android workflow must run ' + test);
}
console.log('Daily-report/OCR/ChatGPT-removal/Drive-backup contract tests passed.');
