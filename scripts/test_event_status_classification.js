'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('android/app/src/main/assets/www/index.html', 'utf8');
const start = html.indexOf('function eventCancellationStatus(');
const end = html.indexOf('\nconst EVENT_CALENDAR_STORAGE_KEY', start);
assert(start >= 0 && end > start, 'eventCancellationStatus function must remain');
const statusFunction = html.slice(start, end);
const context = {};
vm.runInNewContext(statusFunction + '\nglobalThis.detect = eventCancellationStatus;', context);

const title = '〖Rdy? Vol.3 -THE YEAR END PARTY 2026-〗今年のRdy?は、みんなでPARTY！';
const officialPageText = [
  '12月27 2026', title,
  '公演名 ' + title,
  '開場時間/開演時間 OPEN 18:00 / START 19:00',
  'COMING SOON 近日のイベント',
  '1月15 2027 ELLEGARDEN 〖振替公演〗'
].join(' ');
assert.strictEqual(context.detect(officialPageText, title), '',
  'a different event marked 振替公演 must not change Rdy? status');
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


// COMTEC's event title contains the word "END" ("YEAR END PARTY").
// It must not make a title-only anchor look like an end-time context.
const { JSDOM } = require('jsdom');
function sourceBetween(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert(start >= 0 && end > start, 'missing source range: ' + startMarker);
  return html.slice(start, end);
}
const timeSource = [
  sourceBetween('function normalizeVenueClock(', '\nfunction venueTimeCapture'),
  sourceBetween('function venueTimeCapture(', '\nfunction venueEventTimeInfo'),
  sourceBetween('function venueEventStructuredTimes(', '\nfunction venueFindEventDetailPage')
].join('\n');
const dom = new JSDOM('');
const normalize = value => String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const timeSandbox = {
  DOMParser: dom.window.DOMParser,
  window: {
    TSUBAME_INFORMATION_READER: {
      reconcileTemporalCandidates(candidates) {
        const values = [...new Set(candidates.map(item => item.value).filter(Boolean))];
        if (!values.length) return { status: 'missing', value: '', conflicts: [] };
        if (values.length > 1) return { status: 'conflict', value: '', conflicts: values };
        return { status: values[0] === '未掲載' ? 'unpublished' : 'available', value: values[0], conflicts: [] };
      }
    }
  },
  venueWinterSportsTimes: () => ({ matched: false }),
  venueEventTitleMatchScore(text, eventTitle) {
    const a = normalize(text), b = normalize(eventTitle);
    return a === b || a.includes(b) ? 1 : 0;
  },
  venueEventDateMatches(text, dateKey) {
    return dateKey === '2026-12-27' && /12月27\s*2026/.test(String(text || ''));
  },
  venueTextHasExplicitDate(text) {
    return /20\d{2}|\d{1,2}月\d{1,2}/.test(String(text || ''));
  }
};
vm.runInNewContext(timeSource + '\nglobalThis.extractTimes = venueEventStructuredTimes;', timeSandbox);
const detailHtml = '<!doctype html><article><a href="/schedule/20261227/">' + title +
  '</a><p>12月27 2026</p><p>開場時間/開演時間 OPEN 18:00 / START 19:00</p></article>';
const timeResult = timeSandbox.extractTimes(detailHtml, {
  title, dateKey: '2026-12-27', venue: 'COMTEC PORTBASE', detailPageVerified: true
});
assert.strictEqual(timeResult.open, '18:00', 'COMTEC opening time must be extracted');
assert.strictEqual(timeResult.start, '19:00', 'COMTEC start time must be extracted despite YEAR END PARTY title');
assert.strictEqual(timeResult.end, '', 'no official end time must remain empty');
assert.strictEqual(timeResult.endListed, false, 'YEAR END in the event title must not be mistaken for an END field');

console.log('COMTEC OPEN/START extraction and unpublished END tests passed');

// Batch OCR must expose the complete text and let the user edit/confirm each document
// before any save. The parsed detail editor reuses the existing row-field editor.
assert(html.includes('rawText:text,file'), 'batch OCR must retain the complete recognized text and its source file');
assert(html.includes('id="reportBatchRawText'), 'each classified image must show an editable OCR text area');
assert(html.includes('id="reportBatchType'), 'the user must be able to correct an uncertain document type');
assert(html.includes("r.type==='unknown'?'selected':''"), 'an uncertain document type must stay unselected until the user chooses');
assert(html.includes('function openReportBatchResult(index)'), 'each image must open its parsed field review');
assert(html.includes("document.getElementById('ocrText').value=recognized"), 'edited OCR text must feed the existing parser');
assert(html.includes("document.getElementById('reportBatchParsedPreview')"), 'parsed fields must render in the visible batch review panel');
assert(html.includes('function confirmReportBatchResult()'), 'each document must be manually confirmed before batch save');
assert(html.includes('function invalidateReportBatchResult(index)'), 'changing OCR text or document type must cancel prior confirmation');
assert(html.includes('oninput="invalidateReportBatchResult('), 'editing OCR text must require re-confirmation');
assert(html.includes('onchange="invalidateReportBatchResult('), 'changing the document type must require re-confirmation');
assert(html.includes('function validateReportBatchReady()'), 'the complete batch must be validated before saving');
assert(html.includes('id="reportBatchValidationStatus"'), 'date and amount validation failures must remain visible before save');
assert(html.includes('function addDetailRow()')&&html.includes('onclick="addDetailRow()"'), 'missing printed rows must be manually addable');
assert(html.includes('function addHandwrittenRow()')&&html.includes('onclick="addHandwrittenRow()"'), 'missing handwritten rows must be manually addable');
assert(html.includes('aria-label="手書き行番号"'), 'handwritten row numbers must be editable for amount matching');
assert(html.includes("sales.date!==detail.date"), 'sales and printed-detail dates must match before saving');
assert(html.includes("window.TSUBAME_DOCUMENT_PAIRING.reconcile(pairingDocs)"), 'printed and handwritten amounts must be reconciled before saving');
assert(html.includes('onclick="confirmReportBatchResult()"'), 'the user must confirm each reviewed document');
assert(html.includes('onclick="saveReviewedReportBatch()"'), 'the final save must be a separate explicit action');
assert(!html.includes('onclick="saveDocument()"'), 'a single batch document must not be saved before full batch validation');
const batchSaveStart=html.indexOf('async function saveReviewedReportBatch()');
const batchSaveEnd=html.indexOf('function closeReportBatchReview()',batchSaveStart);
assert(batchSaveStart>=0&&batchSaveEnd>batchSaveStart,'final batch save function must be present');
const batchSaveCode=html.slice(batchSaveStart,batchSaveEnd);
assert(batchSaveCode.includes('validateReportBatchReady()')&&batchSaveCode.includes('await saveDocument()'),
  'the only batch save path must validate all three documents before invoking the existing saver');
const pairing=fs.readFileSync('android/app/src/main/assets/www/document-pairing.js','utf8');
assert(pairing.includes('x.comparison.total>=5&&x.comparison.ratio>=0.8'),
  'the existing 80 percent and five-row amount match requirement must remain intact');
assert(html.includes('function readBatchSelectedWithFullOcr()'), 'each batch result must be eligible for the full existing OCR pass');
assert(html.includes('onclick="readBatchSelectedWithFullOcr()"'), 'full OCR must be available from the visible review panel');
assert(html.includes('function closeReportBatchReview()'), 'the review panel must be closable');
const batchStart=html.indexOf('async function classifyReportBatchFiles()');
const batchEnd=html.indexOf('function openReportBatchResult(index)',batchStart);
assert(batchStart>=0&&batchEnd>batchStart,'batch classification and review functions must remain separate');
const batchCode=html.slice(batchStart,batchEnd);
assert(!batchCode.includes('storeOriginalPhoto(')&&!batchCode.includes('saveDocument('),
  'classification alone must never save OCR data or original photos');
console.log('Batch OCR visible review, editable text, parsed fields, and manual-save tests passed');

