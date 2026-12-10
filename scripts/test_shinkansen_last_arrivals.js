const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const source = fs.readFileSync('android/app/src/main/assets/www/shinkansen-last-arrivals.js', 'utf8');
assert(!/localStorage|sessionStorage/.test(source), 'timetable data must not be persisted');
const window = {};
vm.runInNewContext(source, { window, Date, console });
const payload = {
  ok:true,status:'available',revision:'公式サイト掲載最新版',sourcePage:'https://global.jr-central.co.jp/en/info/timetable/',
  sourceNote:'基本時刻表。臨時列車等は公式ページで確認。',
  sourceUrls:{tokyo:'west.pdf',osaka:'east.pdf'},retrievedAt:Date.now(),
  arrivals:{
    weekday:{tokyo:{time:'23:50',train:'Nozomi 99'},osaka:{time:'23:40',train:'Nozomi 98'}},
    holiday:{tokyo:{time:'23:45',train:'Hikari 99'},osaka:{time:'23:35',train:'Hikari 98'}}
  },
  departures:{
    to_tokyo:{weekday:[{time:'06:00',train:'Nozomi 1',sourceUrl:'east.pdf'},{time:'23:00',train:'Nozomi 99',sourceUrl:'east.pdf'}],holiday:[{time:'06:05',train:'Hikari 1',sourceUrl:'east.pdf'}]},
    to_osaka:{weekday:[{time:'06:10',train:'Nozomi 2',sourceUrl:'west.pdf'}],holiday:[{time:'06:15',train:'Hikari 2',sourceUrl:'west.pdf'}]}
  }
};
window.receiveShinkansenTimetableData(JSON.stringify(payload));
const station={operator:'東海道新幹線',name:'名古屋'};
const arrival=window.TSUBAME_SHINKANSEN_ARRIVALS.get(station,new Date('2026-12-10T12:00:00'));
assert.strictEqual(arrival.trains[0].time,'23:50');
assert.strictEqual(arrival.trains[0].sourceUrl,'west.pdf');
const next=window.TSUBAME_SHINKANSEN_ARRIVALS.getNextDepartures(station,new Date('2026-12-10T22:00:00'));
assert.strictEqual(next.find(x=>x.direction==='東京方面').next,'23:00');
window.receiveShinkansenTimetableData(JSON.stringify({ok:false,status:'unavailable',error:'PDF parse failed'}));
assert.strictEqual(window.TSUBAME_SHINKANSEN_ARRIVALS.get(station),null,'failed refresh must clear old timetable');
assert(window.TSUBAME_SHINKANSEN_FETCH_ERROR.includes('PDF parse failed'));
console.log('Shinkansen online timetable schema, arrivals, next departures, and no-stale-data tests passed');
