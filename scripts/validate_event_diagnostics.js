'use strict';
const assert=require('assert');
const store={};
global.window=global;
global.localStorage={getItem:key=>Object.prototype.hasOwnProperty.call(store,key)?store[key]:null,setItem:(key,value)=>{store[key]=String(value);},removeItem:key=>{delete store[key];}};
const event={dateKey:'2026-12-27',venue:'Aichi Sky Expo',title:'ONE PIECEカードゲーム フラッグシップバトルEX in愛知'};
global.EVENT_CALENDAR_STORAGE_KEY='tsubameEventRecordsV1';
global.tsubameEventRecords=[Object.assign({},event,{artists:'',performers:'',open:'',start:'',end:'',openStatus:'unpublished',startStatus:'unpublished',endStatus:'unpublished'})];
store[global.EVENT_CALENDAR_STORAGE_KEY]=JSON.stringify(global.tsubameEventRecords);
global.eventTimeLabel=(item,key)=>item[key]||'公式未掲載';
global.venueParseRegisteredVenueHtml=()=>[event];
global.renderVenueEventPages=()=>{global.venueParseRegisteredVenueHtml('<html>fixture</html>',event.venue,'https://example.com/list');};
let panel='';
const host={insertAdjacentHTML:(where,html)=>{panel+=html;},querySelector:selector=>selector==='.event-diagnostic-panel'&&panel?{}:null};
global.document={getElementById:()=>host};
global.toggleEventCalendarDetail=()=>true;
require('../android/app/src/main/assets/www/event-diagnostics.js');
const diag=global.TsubameEventDiagnostics;
assert(diag && global.__TSUBAME_EVENT_DIAGNOSTICS_INSTALLED,'diagnostic hooks installed');
assert(diag.record({stage:'FETCH',status:'success',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:diag.eventKey(event),url:'https://example.com/event?id=detail-123&session=private&ym=202612#top',httpStatus:200,elapsedMs:1234,
  fetchState:'HTTP_200',finalUrl:'https://example.com/event?token=secret',htmlTitle:'Official schedule',challengeReasons:[],bodyExcerpt:'Official event list test@example.com 090-1234-5678',
  redirectChain:[{status:302,from:'https://example.com/start?token=secret',to:'https://example.com/event'}],
  responseHeaders:{'content-type':'text/html','set-cookie':'private-cookie','x-request-id':'req-123'}}).ok,'record persisted');
let rows=diag.getForEvent(event,100);
let httpRow=rows.find(row=>row.fetchState==='HTTP_200');
assert(httpRow&&httpRow.finalUrl.indexOf('token=')<0&&httpRow.redirectChain[0].from.indexOf('token=')<0,'diagnostic URLs are sanitized');
assert(httpRow.htmlTitle==='Official schedule'&&httpRow.bodyExcerpt.indexOf('Official event list')===0,'HTML title and safe excerpt persisted');
assert(!/test@example.com|090-1234-5678/.test(httpRow.bodyExcerpt),'personal data redacted from body excerpt');
diag.record({stage:'FETCH',status:'failed',venue:event.venue,fetchState:'HTTP_403',httpStatus:403});
diag.record({stage:'FETCH',status:'failed',venue:event.venue,fetchState:'HTTP_429',httpStatus:429});
rows=diag.getForEvent(event,100);
assert(rows.some(row=>row.fetchState==='HTTP_403'&&row.httpStatus===403)&&rows.some(row=>row.fetchState==='HTTP_429'&&row.httpStatus===429),'HTTP 403 and HTTP 429 remain distinct');
assert(httpRow.responseHeaders['content-type']==='text/html'&&!httpRow.responseHeaders['set-cookie'],'only allowlisted response headers persisted');
assert(rows.some(row=>row.requestedUrl==='https://example.com/event?id=detail-123&ym=202612'),'sensitive query values are removed while non-sensitive query context is retained');
assert(httpRow.requestedUrl==='https://example.com/event?ym=202612'&&httpRow.finalUrl==='https://example.com/event','official event URLs retain required non-sensitive context and strip credentials');
diag.record({stage:'BODY_PARSE',status:'failed',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:diag.eventKey(event),error:'test@example.com 090-1234-5678 https://example.com/?token=abc'});
rows=diag.getForEvent(event,100);
const error=rows.find(row=>row.stage==='BODY_PARSE');
assert(error && !/test@example.com|090-1234-5678|https:\/\//.test(error.errorMessage),'personal data redacted from error');
global.renderVenueEventPages(JSON.stringify([{venue:event.venue,url:'https://example.com/list',html:'<html>ok</html>',
  httpDiagnostics:[{requestedUrl:'https://example.com/list',finalUrl:'https://example.com/list',pageRole:'会場一覧',fetchState:'HTTP_200',httpStatus:200,elapsedMs:321,
    htmlTitle:'Venue events',challengeReasons:[],bodyExcerpt:'Dated official events',redirectChain:[{status:301,from:'https://example.com/old',to:'https://example.com/list'}],
    responseHeaders:{'content-type':'text/html','cf-ray':'ray-123'}}],
  detailPageFailures:[{url:'https://example.com/detail',failureStage:'詳細ページ取得',errorType:'タイムアウト',error:'timeout',attempts:2,elapsedMs:1200}]}]));
rows=diag.getForEvent(event,100);
assert(rows.some(row=>row.sourceKind==='official-http'&&row.httpStatus===200&&row.redirectChain.length===1&&row.htmlTitle==='Venue events'),'native HTTP diagnostics bridged into local diagnostics');
['FETCH','BODY_PARSE','CLASSIFY','RECONCILE','CACHE_SAVE'].forEach(stage=>assert(rows.some(row=>row.stage===stage),stage+' diagnostics recorded'));
assert(rows.some(row=>row.stage==='CACHE_SAVE'&&row.status==='success'),'matching current event payload is confirmed in local cache');
global.tsubameEventRecords=[Object.assign({},global.tsubameEventRecords[0],{start:'10:30',verifiedAt:'2026-12-16T01:00:00.000Z'})];
global.renderVenueEventPages('[]');
rows=diag.getForEvent(event,100);
const latestCacheCheck=rows.find(row=>row.stage==='CACHE_SAVE');
assert(latestCacheCheck&&latestCacheCheck.status==='failed','old same-key cache record must not be reported as a successful save for changed event data');
global.toggleEventCalendarDetail({getAttribute:()=> 'event-detail'},event);
assert(panel.indexOf('取得・読み取り診断')>=0,'collapsible diagnostic panel attached');
assert(panel.indexOf('転送：')>=0&&panel.indexOf('応答ヘッダー：')>=0&&panel.indexOf('本文抜粋：')>=0,'HTTP diagnostics visible in the local panel');
for(let i=0;i<350;i++)diag.record({stage:'RENDER',status:'success',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:diag.eventKey(event),decision:'cap-'+i});
assert(JSON.parse(store[diag.storageKey]).length<=300,'record count cap');
assert(diag.limits.maxBytes===512*1024&&diag.limits.maxAgeDays===30,'size and age limits');
const originalSet=global.localStorage.setItem;
global.localStorage.setItem=()=>{throw new Error('quota');};
assert.strictEqual(diag.record({stage:'CACHE_SAVE',status:'failed'}).ok,false,'quota failure contained');
global.localStorage.setItem=originalSet;
console.log('Event diagnostics tests passed');
diag.clear();
diag.record({stage:'CLASSIFY',status:'partial',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:diag.eventKey(event),failureStage:'項目分類'});
diag.record({stage:'BODY_PARSE',status:'unknown',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:diag.eventKey(event),failureStage:'本文解析'});
diag.record({stage:'CLASSIFY',status:'unpublished',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:diag.eventKey(event)});
assert(diag.renderPanel(event).indexOf('要確認 2件')>=0,'partial and unknown count as requiring review; unpublished does not');
diag.record({stage:'FETCH',status:'failed',venue:event.venue,requestedUrl:'https://example.com/detail',refererUrl:'https://example.com/list',failureStage:'出演者・タイムテーブル関連ページ取得',pageRole:'出演者・タイムテーブル関連ページ',error:'timeout'});
rows=diag.getForEvent(event,100);
assert(rows.some(row=>row.failureStage==='出演者・タイムテーブル関連ページ取得'&&row.pageRole==='出演者・タイムテーブル関連ページ'),'detail failure role and stage must be retained');
assert(diag.renderPanel(event).indexOf('出演者・タイムテーブル関連ページ取得')>=0,'detail failure stage must be visible');
assert(diag.renderPanel(event).indexOf('https://example.com/detail')>=0&&diag.renderPanel(event).indexOf('https://example.com/list')>=0,'requested and referer URLs must be visible in diagnostics');
console.log('Event diagnostic review-count and detail-page role tests passed');
