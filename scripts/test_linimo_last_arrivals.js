const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const source = fs.readFileSync('android/app/src/main/assets/www/linimo-last-arrivals.js', 'utf8');
assert(!/localStorage|sessionStorage/.test(source), 'timetable data must not be persisted');
const window = {};
vm.runInNewContext(source, { window, Date, console });
const names = ['藤が丘','はなみずき通','杁ヶ池公園','長久手古戦場','芸大通','公園西','愛・地球博記念公園','陶磁資料館南','八草'];
const stations = {}, departures = {};
for (const name of names) {
  stations[name] = {
    weekday1:[{direction:'藤が丘方面から到着',time:'23:10',sourceUrl:'official.pdf'}],
    weekday2:[{direction:'藤が丘方面から到着',time:'23:11',sourceUrl:'official.pdf'}],
    holiday:[{direction:'藤が丘方面から到着',time:'23:12',sourceUrl:'official.pdf'}]
  };
  departures[name] = {
    up:{sourceUrl:'up.pdf',schedules:{weekday1:['06:00','23:00'],weekday2:['06:01'],holiday:['06:02']}},
    down:{sourceUrl:'down.pdf',schedules:{weekday1:['06:05','23:05'],weekday2:['06:06'],holiday:['06:07']}}
  };
}
delete departures['藤が丘'].up;
delete departures['八草'].down;
window.receiveLinimoTimetableData(JSON.stringify({ok:true,revision:'official',sourcePage:'official-page',stations,departures,retrievedAt:Date.now()}));
const station={operator:'リニモ',name:'長久手古戦場'};
const arrival=window.TSUBAME_LINIMO_ARRIVALS.get(station,new Date('2026-12-10T12:00:00'));
assert.strictEqual(arrival.trains[0].time,'23:10');
const next=window.TSUBAME_LINIMO_ARRIVALS.getNextDepartures(station,new Date('2026-12-10T22:00:00'));
assert.strictEqual(next.length,2);
assert.strictEqual(next[0].next,'23:00');
window.receiveLinimoTimetableData(JSON.stringify({ok:false,error:'PDF color parse failed'}));
assert.strictEqual(window.TSUBAME_LINIMO_ARRIVALS.get(station),null,'failed refresh must clear old timetable');
assert(window.TSUBAME_LINIMO_FETCH_ERROR.includes('PDF color parse failed'));
console.log('Linimo online timetable callback, schedule variants, next departures, and no-stale-data tests passed');
