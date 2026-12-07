/* Parser for the official Nagoya City subway voice-search result text.
 * Input must be text extracted from the official ResultTxtRd response.
 * It never invents missing services or marks a timetable complete by itself.
 */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TSUBAME_NAGOYA_VOICE_RESULT=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
  'use strict';

  function parseVoiceTimetableText(input){
    const text=String(input||'').replace(/\r/g,'').replace(/[\u3000\t]+/g,' ');
    const lines=text.split('\n').map(s=>s.trim()).filter(Boolean);
    const directionLine=lines.find(s=>/方面[。.]?$/.test(s)&&!/時刻表/.test(s))||'';
    const dayLine=lines.find(s=>/(平日|土曜|休日|土日祝).*(時刻表|ダイヤ)/.test(s))||'';
    const dayType=/平日/.test(dayLine)?'weekday':/(土曜|休日|土日祝)/.test(dayLine)?'holiday':'unknown';
    const trains=[];
    let currentHour=null;
    let previousMinuteOfDay=-1;
    for(const line of lines){
      const hourMatch=line.match(/^(\d{1,2})\s*時[。.]?$/);
      if(hourMatch){
        currentHour=Number(hourMatch[1]);
        if(currentHour>29)currentHour=null;
        continue;
      }
      if(currentHour===null)continue;
      const minuteMatches=[...line.matchAll(/(\d{1,2})\s*分/g)];
      for(const match of minuteMatches){
        const minute=Number(match[1]);
        if(minute>59)continue;
        let minuteOfDay=currentHour*60+minute;
        while(minuteOfDay<=previousMinuteOfDay)minuteOfDay+=1440;
        if(minuteOfDay>=30*60)continue;
        previousMinuteOfDay=minuteOfDay;
        const operatingHour=Math.floor(minuteOfDay/60);
        trains.push({
          time:String(operatingHour%24).padStart(2,'0')+':'+String(minute).padStart(2,'0'),
          operatingMinute:minuteOfDay,
          hour:operatingHour,
          minute:minute,
          kind:'official-departure'
        });
      }
    }
    return {
      direction:directionLine.replace(/[。.]$/,''),
      dayType:dayType,
      trains:trains,
      hasTimes:trains.length>0,
      sourceType:'nagoya-city-subway-voice-result'
    };
  }

  function selectNextFromVoiceResult(parsed,nowMinute){
    if(!parsed||!Array.isArray(parsed.trains)||!parsed.trains.length)return {status:'unsupported',label:'時刻表未対応'};
    const now=Number(nowMinute);
    if(!Number.isFinite(now)||now<0||now>=30*60)return {status:'unsupported',label:'時刻表未対応'};
    const next=parsed.trains.find(t=>t.operatingMinute>now);
    if(!next)return {status:'needs-completeness-check',label:'時刻表未対応'};
    const last=parsed.trains[parsed.trains.length-1];
    return {
      status:'next',
      time:next.time,
      isLastTrain:next.operatingMinute===last.operatingMinute,
      kind:'official-departure'
    };
  }

  return {parseVoiceTimetableText,selectNextFromVoiceResult};
});
