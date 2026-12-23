'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('android/app/src/main/assets/www/index.html', 'utf8');
function extractFunction(source, name) {
  const marker = 'function ' + name + '(';
  const start = source.indexOf(marker);
  assert(start >= 0, 'missing function ' + name);
  const open = source.indexOf('{', start);
  let depth = 0, quote = '', escaped = false;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (c === '\\\\') escaped = true;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unterminated function ' + name);
}
const statusFunction = extractFunction(html, 'eventCancellationStatus');
const context = {};
vm.runInNewContext(statusFunction + '\\nglobalThis.detect = eventCancellationStatus;', context);
const title = '〖Rdy? Vol.3 -THE YEAR END PARTY 2026-〗今年のRdy?は、みんなでPARTY！';
const officialPageText = [
  '12月27 2026', title,
  '公演名 ' + title,
  '開場時間/開演時間 OPEN 18:00 / START 19:00',
  'COMING SOON 近日のイベント',
  '1月15 2027 ELLEGARDEN 〖振替公演〗'
].join(' ');
assert.strictEqual(context.detect(officialPageText, title), '',
  'a nearby different event marked 振替公演 must not change Rdy? status');
assert.strictEqual(context.detect(title + ' 開催日変更のお知らせ 開催日が変更されました', title), 'date-changed',
  'an explicit date-change notice next to the matching event must be detected');
assert.strictEqual(context.detect(title + ' 公演中止のお知らせ', title), 'cancelled',
  'an explicit cancellation notice must be detected');
assert.strictEqual(context.detect(title + ' 開催を延期します', title), 'postponed',
  'an explicit postponement notice must be detected');

assert(html.includes("handwritten:'手書き日報・裏面'"),
  'handwritten report label must match the requested document type');
assert(!html.includes("handwritten:'運転日報・裏面（手書き）'"),
  'old confusing handwritten report label must be removed');
assert(html.includes("previousSame.status!=='date-changed'"),
  'a same-date event confirmed again by official data must clear stale date-changed status');
assert(html.includes("e.dateKey.startsWith(prefix)&&e.status!=='date-changed'"),
  'old date-changed records must not count on the calendar');
assert(html.includes("e.dateKey===eventCalendarSelectedDate&&e.status!=='date-changed'"),
  'old date-changed records must not appear in selected-day event list');
console.log('Event status scope and handwritten report label tests passed');
