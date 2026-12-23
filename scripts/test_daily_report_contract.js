'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const html = fs.readFileSync('android/app/src/main/assets/www/index.html', 'utf8');

function extractFunction(name) {
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(html);
  assert(m, 'missing function: ' + name);
  const open = html.indexOf('{', m.index);
  let depth = 0, quote = '', escaped = false, line = false, block = false;
  for (let i = open; i < html.length; i++) {
    const c = html[i], n = html[i + 1];
    if (line) { if (c === '\n') line = false; continue; }
    if (block) { if (c === '*' && n === '/') { block = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && n === '/') { line = true; i++; continue; }
    if (c === '/' && n === '*') { block = true; i++; continue; }
    if (c === "'" || c === '"' || c === '\`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return html.slice(m.index, i + 1);
  }
  throw new Error('unterminated function: ' + name);
}

const normalize = extractFunction('assistantNormalizeResponseObject');
const scope = { Number, String, Array, Object, JSON, Error };
vm.createContext(scope);
vm.runInContext(normalize, scope);

// AI-01 / AI-02: both English and Japanese new-input field names are discarded.
for (const input of [
  { type: 'sales', date: '2026-12-23', landingCount: 9 },
  { type: 'sales', date: '2026-12-23', '下車回数': 9 }
]) {
  const result = scope.assistantNormalizeResponseObject(input);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result, 'landingCount'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result, '下車回数'), false);
}

// AI-03: raw imported payload must not retain either spelling.
{
  const result = scope.assistantNormalizeResponseObject({
    type: 'sales', date: '2026-12-23', landingCount: 9, '下車回数': 9, externalNote: 'keep'
  });
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result.assistantRaw, 'landingCount'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result.assistantRaw, '下車回数'), false);
  assert.strictEqual(result.assistantRaw.externalNote, 'keep');
}

// Build path must also omit the removed field from newly structured documents.
{
  const build = extractFunction('buildAssistantStructuredDocument');
  const values = {
    assistantResultDate: '2026-12-23', assistantStartTime: '08:00', assistantEndTime: '18:00',
    assistantOperatingCount: '20', assistantLandingCount: '9', assistantDispatchCount: '4',
    assistantTotalRevenue: '40000', assistantPayrollRevenue: '36000', documentDate: ''
  };
  const context = {
    currentDocumentData: null,
    assistantStructuredValue: id => values[id] ?? '',
    document: { getElementById: id => ({ value: values[id] || '' }) },
    saveOcrDraft() {},
    Number, String, Object
  };
  vm.createContext(context);
  vm.runInContext(build, context);
  const result = context.buildAssistantStructuredDocument();
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result, 'landingCount'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result, '下車回数'), false);
}
// AI-06 / AI-07: calculate only when all three fare components are known; otherwise preserve fallback or unknown.
{
  const complete = scope.assistantNormalizeResponseObject({
    type: 'detail', date: '2026-12-23',
    rows: [{ cash: 1000, ticket: 200, card: 300 }]
  });
  assert.strictEqual(complete.rows[0].fare, 1500);

  const incompleteWithFallback = scope.assistantNormalizeResponseObject({
    type: 'detail', date: '2026-12-23',
    rows: [{ cash: 1000, ticket: null, card: 300, fare: 1700 }]
  });
  assert.strictEqual(incompleteWithFallback.rows[0].fare, 1700);

  const incompleteUnknown = scope.assistantNormalizeResponseObject({
    type: 'detail', date: '2026-12-23',
    rows: [{ cash: 1000, ticket: null, card: 300 }]
  });
  assert.strictEqual(incompleteUnknown.rows[0].fare, null);
}

// AI-09 / AI-10: the three report-photo categories remain distinct; unknown types are held.
{
  for (const type of ['sales', 'detail', 'handwritten']) {
    assert.strictEqual(scope.assistantNormalizeResponseObject({ type, date: '2026-12-23' }).type, type);
  }
  assert.strictEqual(scope.assistantNormalizeResponseObject({ date: '2026-12-23' }).type, 'unknown');
  assert.ok(html.includes('帳票の種類を判定できません'));
  assert.ok(html.includes("type==='unknown'"));
}

// RG-03 / RG-08: each original report image is stored before its document is committed.
{
  assert.ok(html.includes("const PHOTO_DB_NAME='taxiSalesOriginalPhotosV1'"));
  assert.ok(html.includes("const PHOTO_STORE_NAME='photos'"));
  const store = extractFunction('storeOriginalPhoto');
  assert.ok(store.includes(".put(file,id)"));
  const save = extractFunction('saveDocument');
  const photoWrite = save.indexOf("await storeOriginalPhoto(id,currentPhotoFile)");
  const documentCommit = save.indexOf("setSavedDocuments(docs)");
  assert.ok(photoWrite >= 0 && documentCommit > photoWrite,
    'original photo must be stored before the document record is committed');
  assert.ok(/catch\\s*\\(/.test(save), 'photo write failure must be handled');
}

console.log('Daily-report import contract tests passed.');
