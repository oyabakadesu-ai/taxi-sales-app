'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('android/app/src/main/assets/www/index.html','utf8');
const start=html.indexOf('function parseSubwayNextTimes(');
const end=html.indexOf('\nwindow.receiveSubwayNextTrain=',start);
assert.ok(start>=0&&end>start,'次発時刻パーサーが見つかりません');
class MockDOMParser{
 parseFromString(value){
  const text=String(value||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ');
  return {body:{innerText:text,textContent:text}};
 }
}
const parse=new Function('DOMParser',html.slice(start,end)+'\nreturn parseSubwayNextTimes;')(MockDOMParser);
const official='<html><body>名古屋駅 藤が丘方面 以降の時刻表です。23時。15分 20分 24時。05分 20分 25分</body></html>';
let result=parse(official,'23','10');
assert.equal(result.validPage,true);
assert.equal(result.next.time,'23:15');
assert.equal(result.isLast,false);
result=parse(official,'23','20');
assert.equal(result.next.time,'23:20','the current minute remains eligible when opened exactly on the minute');
result=parse(official,'23','21');
assert.equal(result.next.time,'00:05');
assert.equal(result.next.total,1445);
assert.equal(result.isLast,false);
result=parse(official,'00','10');
assert.equal(result.next.time,'00:20');
assert.equal(result.next.total,1460);
result=parse(official,'00','25');
assert.equal(result.next.time,'00:25','the final departure remains eligible in its exact minute');
result=parse(official,'00','26');
assert.equal(result.next,null);
assert.equal(result.times.length,5);
assert.equal(result.validPage,true);
result=parse('<html><body>ページを表示できません</body></html>','23','10');
assert.equal(result.validPage,false);
assert.equal(result.next,null);
console.log('Subway next-train official response parser tests passed: minute boundary / 24-hour rollover / end-of-service / invalid page');
