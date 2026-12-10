const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const source = fs.readFileSync('android/app/src/main/assets/www/aonami-last-arrivals.js', 'utf8');
assert(!/localStorage|sessionStorage/.test(source), 'timetable data must not be persisted in browser storage');
const window = {};
vm.runInNewContext(source, { window, Date, console });
assert.strictEqual(window.TSUBAME_AONAMI_ARRIVALS.get({operator:'あおなみ線',name:'名古屋'}), null);
const payload = {
  ok:true, revision:'公式サイト掲載最新版', sourcePage:'https://www.aonamiline.co.jp/aonamitimetable',
  retrievedAt:Date.now(),
  stations:{'名古屋':{weekday:[{direction:'金城ふ頭方面から到着',time:'23:36',sourceUrl:'official.pdf'}],holiday:[{direction:'金城ふ頭方面から到着',time:'23:36',sourceUrl:'official.pdf'}]}},
  departures:{'名古屋':{from_kinjo:{direction:'金城ふ頭方面',sourceUrl:'official.pdf',weekday:['05:30','23:36'],holiday:['05:30','23:36']}}}
};
window.receiveAonamiTimetableData(JSON.stringify(payload));
const arrival = window.TSUBAME_AONAMI_ARRIVALS.get({operator:'あおなみ線',name:'名古屋'}, new Date('2026-12-10T12:00:00'));
assert.strictEqual(arrival.line, 'あおなみ線');
assert.strictEqual(arrival.trains[0].time, '23:36');
const next = window.TSUBAME_AONAMI_ARRIVALS.getNextDepartures({operator:'あおなみ線',name:'名古屋'}, new Date('2026-12-10T06:00:00'));
assert.strictEqual(next.length, 1);
assert.strictEqual(next[0].next, '23:36');
assert.strictEqual(next[0].direction, '金城ふ頭方面');
window.receiveAonamiTimetableData(JSON.stringify({ok:false,error:'network down'}));
assert.strictEqual(window.TSUBAME_AONAMI_ARRIVALS.get({operator:'あおなみ線',name:'名古屋'}), null, 'failed refresh must not expose old timetable');
assert(window.TSUBAME_AONAMI_FETCH_ERROR.includes('network down'));
console.log('Aonami online timetable callback, next-train selection, and no-stale-data tests passed');
