/* Tsubame Taxi: local-only event acquisition/read diagnostics. ES5-compatible. */
(function (root) {
  'use strict';
  var STORAGE_KEY='tsubame_event_diagnostics_v1',MAX_RECORDS=300,MAX_BYTES=512*1024,MAX_AGE_MS=30*24*60*60*1000,MAX_TEXT=240;
  var ALLOWED_STAGES={FETCH:true,BODY_PARSE:true,CLASSIFY:true,RECONCILE:true,CACHE_SAVE:true,RENDER:true,DETAIL_QUEUE:true};
  var ALLOWED_STATUSES={success:true,partial:true,failed:true,unpublished:true,conflict:true,unknown:true,skipped:true};
  function nowIso(){return new Date().toISOString();}
  function safeText(value,limit){var text=value==null?'':String(value);return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,limit||MAX_TEXT);}
  function safeUrl(value){
    var raw=safeText(value,1500);if(!raw)return '';
    try{var parsed=new URL(raw);if(parsed.protocol!=='https:'&&parsed.protocol!=='http:')return '';if(parsed.username||parsed.password)return '';var keys=[];parsed.searchParams.forEach(function(value,key){if(/(?:token|auth|session|secret|email|phone|tel|user|account|key)/i.test(key))keys.push(key);});keys.forEach(function(key){parsed.searchParams.delete(key);});parsed.hash='';
      return parsed.toString().slice(0,1500);
    }catch(e){return '';}
  }
  function safeError(value){var text=safeText(value,MAX_TEXT);text=text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]');text=text.replace(/(?:\+?81[- ]?)?0\d{1,4}[- ]?\d{1,4}[- ]?\d{3,4}/g,'[phone]');text=text.replace(/https?:\/\/[^\s]+/gi,'[url]');return text.slice(0,MAX_TEXT);}
  function byteLength(value){return unescape(encodeURIComponent(value)).length;}
  function makeId(){return 'ed-'+Date.now().toString(36)+'-'+Math.floor(Math.random()*0x1000000).toString(36);}
  function readAll(){try{var parsed=JSON.parse(root.localStorage.getItem(STORAGE_KEY)||'[]');return Array.isArray(parsed)?parsed:[];}catch(e){return [];}}
  function normalizeRecord(input){
    input=input||{};var stage=String(input.stage||'unknown').toUpperCase(),status=String(input.status||'unknown').toLowerCase();
    var record={schemaVersion:1,id:safeText(input.id||makeId(),64),runId:safeText(input.runId,64),recordedAt:safeText(input.recordedAt||nowIso(),40),failureStage:safeText(input.failureStage,80),pageRole:safeText(input.pageRole,80),detailPageCandidates:Number.isFinite(Number(input.detailPageCandidates))?Math.max(0,Math.round(Number(input.detailPageCandidates))):null,detailPageFetched:Number.isFinite(Number(input.detailPageFetched))?Math.max(0,Math.round(Number(input.detailPageFetched))):null,
      stage:ALLOWED_STAGES[stage]?stage:'CLASSIFY',status:ALLOWED_STATUSES[status]?status:'unknown',venue:safeText(input.venue,80),
      eventKey:safeText(input.eventKey,240),eventTitle:safeText(input.eventTitle,160),dateKey:safeText(input.dateKey,10),sourceKind:safeText(input.sourceKind,32),
      requestedUrl:safeUrl(input.requestedUrl||input.url),refererUrl:safeUrl(input.refererUrl||input.referer),
      httpStatus:Number.isFinite(Number(input.httpStatus))&&Number(input.httpStatus)>0?Number(input.httpStatus):null,
      elapsedMs:Number.isFinite(Number(input.elapsedMs))&&Number(input.elapsedMs)>=0?Math.round(Number(input.elapsedMs)):null,
      attempts:Number.isFinite(Number(input.attempts))&&Number(input.attempts)>=0?Math.min(10,Math.round(Number(input.attempts))):null,
      fetchState:safeText(input.fetchState,48),networkErrorType:safeText(input.networkErrorType,32),
      finalUrl:safeUrl(input.finalUrl),htmlTitle:safeText(input.htmlTitle,160),
      challengeReasons:Array.isArray(input.challengeReasons)?input.challengeReasons.slice(0,8).map(function(value){return safeText(value,48);}):[],
      bodyExcerpt:safeError(input.bodyExcerpt||'').slice(0,300),
      redirectChain:Array.isArray(input.redirectChain)?input.redirectChain.slice(0,8).map(function(hop){return {status:Number(hop.status)||null,from:safeUrl(hop.from),to:safeUrl(hop.to)};}):[],
      responseHeaders:(function(){var result={},headers=input.responseHeaders||{},allowed=['content-type','content-length','date','server','retry-after','via','cf-ray','x-cache','x-request-id','cache-control'];allowed.forEach(function(key){if(headers[key]!=null)result[key]=safeText(headers[key],180);});return result;}()),
      errorCode:safeText(input.errorCode,60),errorMessage:safeError(input.errorMessage||input.error),extractedFields:{},
      decision:safeText(input.decision,100),cacheResult:safeText(input.cacheResult,40),renderedValues:{},evidenceNote:safeText(input.evidenceNote,MAX_TEXT)};
    var fields=input.extractedFields||{},rendered=input.renderedValues||{};
    ['title','date','performers','open','start','end'].forEach(function(key){if(fields[key]!=null)record.extractedFields[key]=safeText(fields[key],120);if(rendered[key]!=null)record.renderedValues[key]=safeText(rendered[key],120);});
    return record;
  }
  function prune(records,now){var cutoff=now-MAX_AGE_MS;return records.filter(function(record){var time=Date.parse(record.recordedAt||'');return Number.isFinite(time)&&time>=cutoff&&time<=now+5*60*1000;}).slice(-MAX_RECORDS);}
  function saveAll(records){
    var kept=prune(records,Date.now()).slice(-MAX_RECORDS),serialized=JSON.stringify(kept);
    while(kept.length&&byteLength(serialized)>MAX_BYTES){kept.shift();serialized=JSON.stringify(kept);}
    try{root.localStorage.setItem(STORAGE_KEY,serialized);return {ok:true,count:kept.length,bytes:byteLength(serialized)};}
    catch(e){return {ok:false,count:kept.length,bytes:byteLength(serialized),reason:'local_storage_unavailable'};}
  }
  function record(input){try{var records=prune(readAll(),Date.now());records.push(normalizeRecord(input));return saveAll(records);}catch(e){return {ok:false,reason:'diagnostic_record_error'};}}
  function recordMany(items){try{var records=prune(readAll(),Date.now());(Array.isArray(items)?items:[]).forEach(function(item){records.push(normalizeRecord(item));});return saveAll(records);}catch(e){return {ok:false,reason:'diagnostic_record_error'};}}
  function eventKey(event){event=event||{};return [safeText(event.dateKey,10),safeText(event.venue,80),safeText(event.title,160)].join('|');}
  function getForEvent(event,limit){var key=eventKey(event);var rows=prune(readAll(),Date.now()).filter(function(item){return item.eventKey===key||(!item.eventKey&&item.venue===safeText(event.venue,80)&&(!item.dateKey||item.dateKey===safeText(event.dateKey,10)));});return rows.slice(-(limit||30)).reverse();}
  function escapeHtml(value){return String(value==null?'':value).replace(/[&<>"']/g,function(ch){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch];});}
  function labelStage(stage){return({FETCH:'ページ取得',DETAIL_QUEUE:'詳細取得待ち',BODY_PARSE:'本文解析',CLASSIFY:'項目の分類',RECONCILE:'情報の照合',CACHE_SAVE:'端末内保存',RENDER:'画面表示'})[stage]||'診断';}
  function labelStatus(status){return({success:'成功',partial:'一部成功',failed:'失敗',unpublished:'公式未掲載',conflict:'情報の競合',unknown:'未確認',skipped:'対象外'})[status]||'未確認';}
  function renderPanel(event){
    var rows=getForEvent(event,30),failed=rows.filter(function(row){return row.status==='failed'||row.status==='conflict'||row.status==='partial'||row.status==='unknown';}).length;
    var heading='<details class="event-diagnostic-panel" style="margin-top:10px;border:1px solid #dce4e9;border-radius:9px;padding:9px;background:#f8fafb"><summary style="cursor:pointer;font-weight:700">取得・読み取り診断（'+rows.length+'件／要確認 '+failed+'件）</summary>';
    if(!rows.length)return heading+'<p class="muted">このイベントの診断記録はまだありません。次回の公式情報取得後に記録されます。</p></details>';
    var body=rows.map(function(row){
      var meta=[labelStage(row.stage),labelStatus(row.status),row.eventKey?'イベント単位':'会場共通'];if(row.failureStage)meta.push(row.failureStage);if(row.pageRole)meta.push(row.pageRole);if(row.httpStatus)meta.push('HTTP '+row.httpStatus);if(row.elapsedMs!=null)meta.push(row.elapsedMs+'ms');
      var link=row.requestedUrl?'<div class="muted" style="overflow-wrap:anywhere"><a href="#" data-url="'+escapeHtml(row.requestedUrl)+'" onclick="openVenueEventSource(this.dataset.url);return false">取得元を開く</a><div>URL：'+escapeHtml(row.requestedUrl)+'</div>'+(row.finalUrl&&row.finalUrl!==row.requestedUrl?'<div>最終URL：'+escapeHtml(row.finalUrl)+'</div>':'')+(row.refererUrl?'<div>参照元：'+escapeHtml(row.refererUrl)+'</div>':'')+'</div>':'';
      var values=Object.keys(row.extractedFields||{}).map(function(key){return escapeHtml(key)+'：'+escapeHtml(row.extractedFields[key]);}).join(' ／ ');
      var redirects=row.redirectChain.length?'<div class="muted">転送：'+row.redirectChain.map(function(hop){return escapeHtml(String(hop.status||''))+' '+escapeHtml(hop.from)+' → '+escapeHtml(hop.to);}).join(' ／ ')+'</div>':'';
      var headers=Object.keys(row.responseHeaders||{}).map(function(key){return escapeHtml(key)+'：'+escapeHtml(row.responseHeaders[key]);}).join(' ／ ');
      var challenge=row.challengeReasons.length?'<div class="muted">チャレンジ判定：'+escapeHtml(row.challengeReasons.join(' ／ '))+'</div>':'';
      var excerpt=row.bodyExcerpt?'<div class="muted">本文抜粋：'+escapeHtml(row.bodyExcerpt)+'</div>':'';
      var title=row.htmlTitle?'<div class="muted">HTMLタイトル：'+escapeHtml(row.htmlTitle)+'</div>':'';
      var net=row.fetchState||row.networkErrorType?'<div class="muted">通信状態：'+escapeHtml(row.fetchState)+(row.networkErrorType?' ／ '+escapeHtml(row.networkErrorType):'')+'</div>':'';
      return '<li style="margin:8px 0"><b>'+escapeHtml(meta.join(' ／ '))+'</b><div class="muted">'+escapeHtml(row.recordedAt)+(row.errorMessage?' ／ '+escapeHtml(row.errorMessage):'')+'</div>'+(row.decision?'<div class="muted">判定：'+escapeHtml(row.decision)+'</div>':'')+net+title+challenge+excerpt+redirects+(headers?'<div class="muted">応答ヘッダー：'+headers+'</div>':'')+(values?'<div class="muted">抽出：'+values+'</div>':'')+link+'</li>';
    }).join('');
    return heading+'<ol style="padding-left:20px;margin:8px 0">'+body+'</ol><p class="muted">診断記録はこの端末内だけに保存されます。</p></details>';
  }
  function install(){
    if(root.__TSUBAME_EVENT_DIAGNOSTICS_INSTALLED)return true;
    if(typeof root.renderVenueEventPages!=='function'||typeof root.toggleEventCalendarDetail!=='function')return false;
    var originalRenderPages=root.renderVenueEventPages,originalToggleDetail=root.toggleEventCalendarDetail;
    if(typeof root.venueParseRegisteredVenueHtml==='function'){
      var originalVenueParser=root.venueParseRegisteredVenueHtml;
      root.venueParseRegisteredVenueHtml=function(html,venue,sourceUrl){
        try{var parsed=originalVenueParser.apply(this,arguments);record({stage:'BODY_PARSE',status:Array.isArray(parsed)&&parsed.length?'success':'unknown',venue:venue,sourceKind:'venue-list',requestedUrl:sourceUrl,decision:Array.isArray(parsed)&&parsed.length?'本文からイベント候補 '+parsed.length+'件を抽出':'本文取得済み。イベント候補0件、原因未特定'});return parsed;}
        catch(error){record({stage:'BODY_PARSE',status:'failed',venue:venue,sourceKind:'venue-list',requestedUrl:sourceUrl,errorMessage:error&&error.message,decision:'本文解析中に例外。原因を確認'});throw error;}
      };
    }
    root.renderVenueEventPages=function(payload){
      var pages=[];try{pages=JSON.parse(payload||'[]');}catch(e){pages=[];}
      pages.forEach(function(page){
        if(!page||!page.venue)return;
        (Array.isArray(page.httpDiagnostics)?page.httpDiagnostics:[]).forEach(function(http){
          record({stage:'FETCH',status:http.fetchState==='HTTP_200'?'success':'failed',venue:page.venue,sourceKind:'official-http',
            requestedUrl:http.requestedUrl,finalUrl:http.finalUrl,pageRole:http.pageRole,httpStatus:http.httpStatus,elapsedMs:http.elapsedMs,
            fetchState:http.fetchState,networkErrorType:http.networkErrorType,errorMessage:http.errorMessage,
            htmlTitle:http.htmlTitle,challengeReasons:http.challengeReasons,bodyExcerpt:http.bodyExcerpt,
            redirectChain:http.redirectChain,responseHeaders:http.responseHeaders,
            decision:http.fetchState==='HTTP_200'?'公式ページのHTTP取得成功':(http.fetchState||'取得状態未確認')});
        });
        var hasBody=!!(page.html||page.text);
        record({stage:'FETCH',status:hasBody?'success':'failed',venue:page.venue,sourceKind:'venue-list',requestedUrl:page.url,errorMessage:page.error||'',detailPageCandidates:page.detailPageCandidates,detailPageFetched:page.detailPageFetched,decision:hasBody?'会場一覧ページの本文を取得。詳細ページ候補 '+Number(page.detailPageCandidates||0)+'件／取得 '+Number(page.detailPageFetched||0)+'件／失敗 '+(Array.isArray(page.detailPageFailures)?page.detailPageFailures.length:0)+'件':'会場一覧ページの本文を取得できず。原因未特定'});
        (Array.isArray(page.detailPageFailures)?page.detailPageFailures:[]).forEach(function(failure){
          record({stage:failure.failureStage==='詳細取得の処理待ち'?'DETAIL_QUEUE':'FETCH',status:'failed',venue:page.venue,sourceKind:'detail',
            requestedUrl:failure.requestedUrl||failure.url,refererUrl:failure.referer,httpStatus:failure.httpStatus,elapsedMs:failure.elapsedMs,
            attempts:failure.attempts,errorCode:failure.errorType,errorMessage:failure.error,failureStage:failure.failureStage,pageRole:failure.pageRole,decision:failure.errorType||'原因未特定'});
        });
      });
      try{var venueSources=typeof NAGOYA_VENUE_SOURCES!=='undefined'&&Array.isArray(NAGOYA_VENUE_SOURCES)?NAGOYA_VENUE_SOURCES:[];
        venueSources.forEach(function(source){var found=pages.some(function(page){return page&&page.venue===source.venue;});if(!found)record({stage:'FETCH',status:'failed',venue:source.venue,sourceKind:'venue-list',requestedUrl:source.url,decision:'取得結果が届かず。原因未特定'});});
      }catch(e){}
      var result=originalRenderPages.apply(this,arguments);
      try{
        var events=typeof tsubameEventRecords!=='undefined'&&Array.isArray(tsubameEventRecords)?tsubameEventRecords:[];
        var sourceCache=[];try{sourceCache=JSON.parse(root.localStorage.getItem('tsubame_nagoya_venue_events_v1')||'[]');}catch(e){sourceCache=[];}
        pages.forEach(function(page){
          if(!page||!page.venue)return;
          var freshPage=!!(page.html||page.text),cachedPage=Array.isArray(sourceCache)?sourceCache.find(function(item){return item&&item.venue===page.venue;}):null;
          var cacheAge=cachedPage?Date.now()-Date.parse(cachedPage.savedAt||''):Infinity;
          var sourceSaved=!!(freshPage&&cachedPage&&cacheAge>=0&&cacheAge<=5*60*1000&&cachedPage.html===(page.html||'')&&cachedPage.text===(page.text||'')&&Array.isArray(cachedPage.detailPages)&&cachedPage.detailPages.length===(Array.isArray(page.detailPages)?page.detailPages.length:0));
          var eventSavedThisRun=events.some(function(event){var age=Date.now()-Date.parse(event.verifiedAt||'');return event.venue===page.venue&&!event.stale&&age>=0&&age<=5*60*1000;});
          var sourceStatus=sourceSaved?'success':(freshPage&&eventSavedThisRun?'failed':'skipped');
          record({stage:'CACHE_SAVE',status:sourceStatus,venue:page.venue,sourceKind:'official-source-cache',cacheResult:sourceSaved?'saved':(sourceStatus==='failed'?'not_confirmed':'not_expected'),decision:sourceSaved?'今回取得した公式本文・詳細ページを端末内キャッシュで確認':sourceStatus==='failed'?'今回のイベント抽出は更新されたが、公式本文キャッシュの更新を確認できず':'イベント抽出更新がないため、既存の公式本文キャッシュを保持'});
        });
        events.forEach(function(event){
          var fields={title:event.title,date:event.dateKey,performers:event.artists||event.performers||'',open:event.open||eventTimeLabel(event,'open'),start:event.start||eventTimeLabel(event,'start'),end:event.end||eventTimeLabel(event,'end')};
          var state=[event.openStatus,event.startStatus,event.endStatus],hasConflict=state.indexOf('conflict')>=0,hasUnreadable=state.indexOf('unreadable')>=0;
          var allUnpublished=state.length&&state.every(function(value){return value==='unpublished';});
          record({stage:'CLASSIFY',status:hasConflict?'conflict':hasUnreadable?'partial':allUnpublished?'unpublished':'success',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:eventKey(event),sourceKind:'event-record',extractedFields:fields,
            decision:hasConflict?'公式情報に競合あり':hasUnreadable?'一部項目を読み取れず。原因未特定':allUnpublished?'対象時刻は公式未掲載':'イベント項目を分類'});
          record({stage:'RECONCILE',status:hasConflict?'conflict':'success',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:eventKey(event),extractedFields:fields,decision:hasConflict?'情報源間または候補間に競合':'保存対象の時刻候補に競合表示なし'});
          var cacheOk=false;
          try{var storageKey=typeof EVENT_CALENDAR_STORAGE_KEY!=='undefined'?EVENT_CALENDAR_STORAGE_KEY:'';var saved=storageKey?JSON.parse(root.localStorage.getItem(storageKey)||'[]'):[];
            var fields=['dateKey','venue','title','verifiedAt','artists','performers','open','start','end','endType','openStatus','startStatus','endStatus'];
            cacheOk=Array.isArray(saved)&&saved.some(function(item){return eventKey(item)===eventKey(event)&&fields.every(function(field){return String(item[field]==null?'':item[field])===String(event[field]==null?'':event[field]);});});}catch(e){cacheOk=false;}
          record({stage:'CACHE_SAVE',status:cacheOk?'success':'failed',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:eventKey(event),sourceKind:'event-record',cacheResult:cacheOk?'saved':'not_confirmed',decision:cacheOk?'今回のイベント内容・確認日時まで端末内保存を確認':'今回のイベント内容の保存を確認できず。前回データだけ残っている可能性あり'});
        });
      }catch(e){}
      return result;
    };
    root.toggleEventCalendarDetail=function(button,event){
      var result=originalToggleDetail.apply(this,arguments);
      try{var id=button&&button.getAttribute?button.getAttribute('aria-controls'):'';var host=id?root.document.getElementById(id):null;
        if(host&&event&&!host.querySelector('.event-diagnostic-panel')){
          record({stage:'RENDER',status:'success',venue:event.venue,dateKey:event.dateKey,eventTitle:event.title,eventKey:eventKey(event),
            renderedValues:{title:event.title,date:event.dateKey,performers:event.artists||event.performers||'',open:eventTimeLabel(event,'open'),start:eventTimeLabel(event,'start'),end:eventTimeLabel(event,'end')},decision:'イベント詳細と診断パネルを表示'});
          host.insertAdjacentHTML('beforeend',renderPanel(event));
        }
      }catch(e){}
      return result;
    };
    root.__TSUBAME_EVENT_DIAGNOSTICS_INSTALLED=true;return true;
  }
  function clear(){try{root.localStorage.removeItem(STORAGE_KEY);return true;}catch(e){return false;}}
  root.TsubameEventDiagnostics={version:1,limits:{maxRecords:MAX_RECORDS,maxBytes:MAX_BYTES,maxAgeDays:30},record:record,recordMany:recordMany,
    getForEvent:getForEvent,eventKey:eventKey,renderPanel:renderPanel,install:install,clear:clear,storageKey:STORAGE_KEY};
  install();
}(window));