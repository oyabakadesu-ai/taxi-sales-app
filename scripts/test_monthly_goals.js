'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync('android/app/src/main/assets/www/index.html', 'utf8');

function extractFunction(name) {
  const marker = new RegExp('function\\s+' + name + '\\s*\\(');
  const match = marker.exec(html);
  assert(match, 'missing function: ' + name);
  const open = html.indexOf('{', match.index);
  let depth = 0, quote = '', escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < html.length; i++) {
    const c = html[i], n = html[i + 1];
    if (lineComment) { if (c === '\n') lineComment = false; continue; }
    if (blockComment) { if (c === '*' && n === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (c === '\\') { escaped = true; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && n === '/') { lineComment = true; i++; continue; }
    if (c === '/' && n === '*') { blockComment = true; i++; continue; }
    if (c === '"' || c === "'" || c === '\`') { quote = c; continue; }
    if (c === '{') depth++;
    if (c === '}' && --depth === 0) return html.slice(match.index, i + 1);
  }
  throw new Error('unterminated function: ' + name);
}

function makeContext(seed = {}) {
  const data = new Map(Object.entries(seed));
  const elements = {};
  const context = {
    Date, Math, Number, String, JSON,
    localStorage: {
      getItem: key => data.has(key) ? data.get(key) : null,
      setItem: (key, value) => data.set(key, String(value))
    },
    document: { getElementById: id => elements[id] || (elements[id] = { value: '', textContent: '' }) },
    refresh() {},
    alert(message) { context.alertMessage = message; }
  };
  vm.createContext(context);
  return { context, data, elements };
}

const keySource = html.match(/const GOAL_KEY='([^']+)';\s*const WORK_GOALS_KEY='([^']+)';\s*const CLOSE_DAY_KEY='([^']+)';/);
assert(keySource, 'goal storage keys must remain explicit');
const [GOAL_KEY, WORK_GOALS_KEY, CLOSE_DAY_KEY] = keySource.slice(1);

function loadPeriodContext(day = 15) {
  const env = makeContext({ [CLOSE_DAY_KEY]: String(day) });
  env.context.CLOSE_DAY_KEY = CLOSE_DAY_KEY;
  vm.runInContext(
    extractFunction('closingDay') + '\n' +
    extractFunction('closingDate') + '\n' +
    extractFunction('periodFor'),
    env.context
  );
  return env;
}
function ymd(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

// GO-01: the date before the closing day belongs to the current closing period.
{
  const env = loadPeriodContext(15);
  const p = env.context.periodFor('2026-12-14');
  assert.strictEqual(ymd(p.start), '2026-11-16');
  assert.strictEqual(ymd(p.end), '2026-12-15');
}
// GO-02: the closing day itself is included in the period ending that day.
{
  const env = loadPeriodContext(15);
  const p = env.context.periodFor('2026-12-15');
  assert.strictEqual(ymd(p.end), '2026-12-15');
}
// GO-03: the day after closing starts the next period.
{
  const env = loadPeriodContext(15);
  const p = env.context.periodFor('2026-12-16');
  assert.strictEqual(ymd(p.start), '2026-12-16');
  assert.strictEqual(ymd(p.end), '2027-01-15');
}
// GO-04: closing dates are clamped to the final day of short months.
{
  const env = loadPeriodContext(31);
  const p = env.context.periodFor('2026-02-28');
  assert.strictEqual(ymd(p.end), '2026-02-28');
  assert.strictEqual(ymd(p.start), '2026-02-01'); // Period starts on the first day after the previous month's closing day.
}
// GO-05/06: sales and work goals persist under the established common keys.
{
  const env = makeContext();
  vm.runInContext("const GOAL_KEY=" + JSON.stringify(GOAL_KEY) + "; const WORK_GOALS_KEY=" + JSON.stringify(WORK_GOALS_KEY) + ";" +
    extractFunction('saveGoal') + "\n" + extractFunction('workGoals'), env.context);
  Object.assign(env.elements, {
    salesGoal: { value: '500000' }, workGoal: { value: '22' },
    dayGoal: { value: '11' }, nightGoal: { value: '11' }, goalText: { textContent: '' }
  });
  env.context.saveGoal();
  assert.strictEqual(env.data.get(GOAL_KEY), '500000');
  assert.deepStrictEqual(JSON.parse(env.data.get(WORK_GOALS_KEY)), { work: 22, day: 11, night: 11 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(env.context.workGoals())), { work: 22, day: 11, night: 11 });
}
// GO-07: legacy common keys are still the keys used by the app.
{
  assert.strictEqual(GOAL_KEY, 'taxiSalesMonthlyGoalV1');
  assert.strictEqual(WORK_GOALS_KEY, 'taxiSalesWorkGoalsV1');
  assert.strictEqual(CLOSE_DAY_KEY, 'taxiSalesClosingDayV1');
}
assert.ok(html.includes(`<button class="analysis-tile" type="button" onclick="openAnalysisDetail('goal')"><b>売上管理設定</b></button>`),
  'sales management settings must have a visible button in the analysis detail tiles');
assert.ok(extractFunction('openAnalysisDetail').includes("goal:['analysisGoalSection','目標設定・集計数値']"),
  'the sales management settings button must open the existing goal settings section');
console.log('Monthly goal settings entry point, work-goal, closing-day period and legacy-key tests passed.');
