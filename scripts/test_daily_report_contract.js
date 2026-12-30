'use strict';
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync('android/app/src/main/assets/www/index.html', 'utf8');
const java = fs.readFileSync('android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java', 'utf8');
const manifest = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const workflow = fs.readFileSync('.github/workflows/android-apk.yml', 'utf8');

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
  'detail-ride-card', 'detail-review-summary', 'OCR原文を確認', '金額未確認',
  "label:'端末内ML Kit',text:raw,data:currentOcrGeometryData",
  'function saveDocument(', 'documentSaveStatus', 'savedDocuments'
]) assert(html.includes(text), 'local assistant/OCR/report feature was removed: ' + text);
assert(java.includes('AndroidJapaneseOcrBridge'), 'Android OCR bridge must remain');
{
  const network=fs.readFileSync('android/app/src/main/res/xml/network_security_config.xml','utf8');
  assert(network.includes('<domain includeSubdomains="false">www.onepiece-cardgame.com</domain>'),
    'R46 trust scope must include the exact www event-detail hostname');
  assert(network.includes('<certificates src="system" />')&&network.includes('<certificates src="@raw/globalsign_root_r46" />'),
    'event host must retain system trust and the explicit R46 root');
}
{
  const venueStart=java.indexOf('private String downloadVenueHtml(String address,int connectTimeoutMs,int readTimeoutMs,String referer)');
  const venueEnd=java.indexOf('private boolean isAllowedVenueEventDownloadHost(',venueStart);
  assert(venueStart>=0&&venueEnd>venueStart,'venue downloader must remain');
  const venue=java.slice(venueStart,venueEnd);
  assert(venue.includes('catch(javax.net.ssl.SSLHandshakeException tlsError)')&&venue.includes('実際の接続先ホスト: "+parsed.getHost()'),
    'venue TLS failure must report the actual host after manual redirects');
}
assert(java.includes('Intent.ACTION_OPEN_DOCUMENT'), 'normal photo/document picker must remain');

// Handwritten backside review must also open when OCR text is empty but ML Kit word geometry exists.
{
  const analyzeStart = html.indexOf('function analyzeDocumentText(options={})');
  const analyzeEnd = html.indexOf('\nfunction updateParsedField(', analyzeStart + 1);
  assert(analyzeStart >= 0 && analyzeEnd > analyzeStart, 'analyzeDocumentText must remain');
  const analyze = html.slice(analyzeStart, analyzeEnd);
  assert(analyze.includes("const hasHandwrittenGeometry=pageCoordinatesAllowed&&type==='handwritten'&&Array.isArray(currentOcrGeometryData?.words)&&currentOcrGeometryData.words.length>0;"),
    'handwritten backside geometry must count as readable input');
  assert(analyze.includes('&&!hasHandwrittenGeometry&&type!==\'sales\''),
    'empty OCR text must not block handwritten geometry-only review');
  assert(analyze.includes('buildHandwrittenRowsFromGeometry(currentOcrGeometryData,ocrCandidateResults)'),
    'handwritten rows must be built from local OCR word geometry');
  // The batch review now passes both explicit flags; the empty-OCR exception remains type-scoped below.
  assert(analyze.includes("options?.allowEmptyHandwrittenReview===true&&type==='handwritten'"),
    'empty handwritten review must be limited to the batch review action');
  assert(html.includes("parsed.geometryReadStatus=!pageCoordinatesAllowed?'page_geometry_unconfirmed':(hasHandwrittenGeometry?'word_geometry_available':'no_word_geometry')"),
    'missing handwritten geometry must be shown as unconfirmed and manually editable');
  assert(html.includes("analyzeDocumentText({allowEmptyDetailReview:type==='detail',allowEmptyHandwrittenReview:type==='handwritten'})"),
    'batch printed backside review button must open when OCR text and geometry are empty');
  assert(analyze.includes("options?.allowEmptyDetailReview===true&&type==='detail'"),
    'empty printed backside review must be limited to the batch review action');
  assert(analyze.includes("!allowEmptyHandwrittenReview&&!allowEmptyDetailReview"),
    'empty OCR guard must explicitly permit only the requested review types');
  assert(html.includes("!t.trim()?'OCR文字・位置情報なし（原本を見ながら手入力）'"),
    'printed backside with empty OCR must show manual-entry guidance');
  assert(html.includes('if(!currentDocumentData||currentDocumentData.type!==\'detail\')return;')&&html.includes('印字明細の行を手入力で追加'),
    'printed backside review must retain its manual row-entry control');
  assert(html.includes('nativeGeometry=nativeResult.geometry||null;'),
    'batch OCR must retain native geometry even when OCR text is empty');
}

// Original photos must be stored before the report record is committed.
{
  const saveStart = html.indexOf('async function saveDocument(');
  const saveEnd = html.indexOf('\nfunction ', saveStart + 1);
  assert(saveStart >= 0 && saveEnd > saveStart, 'saveDocument function must remain');
  const save = html.slice(saveStart, saveEnd);
  const photoWrite = save.indexOf('await storeOriginalPhoto(id,currentPhotoFile)');
  const documentCommit = save.indexOf('setSavedDocuments(docs)');
  assert(photoWrite >= 0 && documentCommit > photoWrite,
    'original photo must be stored before the document record is committed');
  assert(save.includes('catch(err)'), 'photo write failure must be handled');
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
// ChatGPT-style review overview must cover all three report types without inventing missing values.
{
  const previewStart=html.indexOf('function renderDocumentPreview(d){');
  const previewEnd=html.indexOf('\nfunction applyDocumentToEntry()',previewStart+1);
  assert(previewStart>=0&&previewEnd>previewStart,'readable OCR review renderer must remain');
  const preview=html.slice(previewStart,previewEnd);
  for(const text of ['ocr-review-overview','ocr-review-metric','読み取り結果の確認','入力欄をタップして編集',
    "d.type==='sales'","d.type==='detail'","d.type==='handwritten'",
    "metric('営業日'","metric('営業回数'","metric('迎車回数'","metric('総営収'","metric('給与対象営収'",
    "metric('明細行'","metric('金額確認済み'","metric('確認対象行'","metric('金額候補あり'",
    "d.geometryReadStatus==='no_word_geometry'","未確認","原本を見ながら確認・入力してください"]) {
    assert(preview.includes(text),'OCR review overview missing: '+text);
  }
  assert(html.includes('.ocr-review-overview{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))'),
    'OCR review summary must use a responsive card layout');
  assert(html.includes('@media(max-width:420px){.ocr-review-overview{grid-template-columns:repeat(2,minmax(0,1fr))'),
    'OCR review summary must fit narrow Android screens');
  assert(html.includes("value===null||value===undefined||value===''?'未確認':value"),
    'unknown values must remain explicitly unconfirmed, not be coerced to zero');
  assert(preview.includes('detail-ride-card')&&preview.includes('updateDetailCell'),
    'printed backside editable ride cards must remain');
  assert(preview.includes('const completeRows=activeRows.filter('),
    'printed backside renderer must define completeRows before building the review summary');
  assert(preview.includes('const sum=completeRows.reduce('),
    'printed backside renderer must define the confirmed amount sum before rendering');
  assert(preview.includes('updateParsedField')&&preview.includes('updateHandwrittenRow'),
    'sales and handwritten manual correction controls must remain');
}

{
  const reviewStart=html.indexOf('function renderReportBatchCombinedReview(){');
  const reviewEnd=html.indexOf('\nfunction renderReportBatchBrainStatus(){',reviewStart+1);
  assert(reviewStart>=0&&reviewEnd>reviewStart,'combined daily-report review must remain');
  const review=html.slice(reviewStart,reviewEnd);
  assert(review.includes("const brainPreview=window.TSUBAME_DAILY_REPORT_BRAIN?.analyze?.(docs)||null;"),
    'the AI must analyze the exact parsed three-photo batch before rendering the row inputs');
  assert(review.includes("fieldCell('AI整理金額（'+aiStatusLabel+'）'"),
    'the AI result must appear beside the existing editable handwritten amount field');
  assert(review.includes('id="reportBatchAiAmount\'+no+\'" type="text" readonly'),
    'AI amount must be shown as a separate read-only field, not overwrite user-entered data');
  const brainStart=reviewEnd,brainEnd=html.indexOf('\nfunction updateReportBatchCombinedCell(',brainStart+1);
  const brainUi=html.slice(brainStart,brainEnd);
  assert(brainUi.includes("field.value=Number.isSafeInteger(row.handwrittenAmountYen)"),
    'the AI result field must refresh from the brain output after row edits');
  assert(brainUi.includes('field.title=row.reason||'),
    'the AI result field must expose its decision reason on the field');
}

 
// The daily-report input contract must not invent an independent business-category field.
// Per-ride fields are No., boarding/alighting time and place, dispatch provider, and fare.
assert(!html.includes('営業区分（印字）'), 'invented printed business-category field must be absent');
assert(!html.includes("const providers=['','つばめ','Uber','GO','DiDi','S.RIDE','迎']"),
  'printed 迎 must not be offered as a dispatch provider');
assert(html.includes("field('boardPlace','乗車場所'")&&html.includes("field('alightPlace','降車場所'"),
  'official boarding/alighting place labels must be used');
assert(html.includes("field('rowNo','No.'"), 'official ride number label must be used');
assert(!html.includes("field('dispatchMark','迎車・配車'"), 'printed dispatch/business label must not be an input');
assert(!html.includes("data-field=\"distance\""), 'distance is not part of the official per-ride input contract');
const dispatch = fs.readFileSync('android/app/src/main/assets/www/dispatch-analysis.js', 'utf8');
assert(!dispatch.includes("PROVIDERS=['つばめ','Uber','GO','DiDi','S.RIDE','迎']"), 'printed 迎 must not be a dispatch provider');
assert(dispatch.includes("row.dispatchMarkStatus==='none'"), 'no-pickup-mark status must be represented separately');
assert(dispatch.includes("handRow.dispatchStatus==='no_check_mark'"), 'verified absence of handwritten check marks must be represented');
const vm = require('vm');
const dispatchContext = {window:{}};
vm.runInNewContext(dispatch, dispatchContext);
const classifyDispatch = dispatchContext.window.TSUBAME_DISPATCH_ANALYSIS.classify;
assert.equal(classifyDispatch('', {dispatchMarkStatus:'none'}, {dispatchProvider:'つばめ'}), 'つばめ（迎車料金なし）',
  'Tsubame check mark plus no printed 迎 must mean Tsubame dispatch without pickup fee');
assert.equal(classifyDispatch('', {dispatchMarkStatus:'present',dispatchMark:'迎'}, {dispatchProvider:'つばめ'}), 'つばめ（迎マークあり）',
  'Tsubame provider mark must remain Tsubame when printed 迎 exists');
assert.equal(classifyDispatch('', {dispatchMarkStatus:'none'}, {dispatchStatus:'no_check_mark',dispatchAbsenceConfirmed:true}), '手上げ',
  '手上げ requires confirmed absence in both handwritten and printed reports');
assert.equal(classifyDispatch('', {dispatchMarkStatus:'unconfirmed'}, {dispatchStatus:'no_check_mark',dispatchAbsenceConfirmed:true}), '',
  'missing printed evidence must not be classified as 手上げ');
assert.equal(classifyDispatch('', {dispatchMarkStatus:'none'}, {dispatchStatus:'unconfirmed'}), '',
  'missing handwritten evidence must not be classified as 手上げ');
assert.equal(classifyDispatch('', {dispatchMarkStatus:'present',dispatchMark:'迎'}, {dispatchStatus:'no_check_mark',dispatchAbsenceConfirmed:true}), '迎マークあり（配車会社未確認）',
  'printed 迎 must not be mistaken for a provider or 手上げ');
assert.equal(classifyDispatch('', {dispatchMarkStatus:'none',dispatchMark:'迎'}, {dispatchProvider:'つばめ'}), 'つばめ（迎マークあり）',
  'a positive printed 迎 mark must override a contradictory no-mark confirmation');
const brain = fs.readFileSync('android/app/src/main/assets/www/daily-report-brain.js', 'utf8');
assert(!brain.includes('businessCategory:'), 'daily-report brain must not emit a business-category field');
assert(brain.includes('迎車料金なしのつばめ配車'), 'brain must explain Tsubame without printed pickup mark');
assert(brain.includes('dispatchAbsenceConfirmed'), 'brain must preserve explicit handwritten no-check confirmation');
assert(html.includes('手書き日報の配車欄にレ点がないことを原本で確認'), 'combined review must allow explicit handwritten no-check confirmation');
assert(html.includes('<option value="none"') && html.includes('OCRで見つからなかっただけでは「なし」にしません。原本を見て選択してください。'), 'combined review must allow explicit printed no-迎 confirmation through the original-image-confirmed select option');
assert(html.includes('classify(handMark,row,handRow)'), 'performance display must classify using both source documents');

console.log('Daily-report/OCR/dispatch-evidence/official-fields/ChatGPT-removal/Drive-backup contract tests passed.');
