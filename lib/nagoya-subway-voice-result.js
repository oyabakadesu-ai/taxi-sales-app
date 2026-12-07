/* Parser for complete all-times pages from Nagoya City's official subway voice search. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TSUBAME_NAGOYA_VOICE_RESULT=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
  'use strict';

  function parseVoiceTimetableText(input){
    const text=String(input||'').replace(/\r/g,'').replace(/[\u3000\t]+/g,' ');
    const weekday=/平日の時刻表です/.test(text);
    const holiday=/(?:土曜・休日|土曜日・日曜日・休日|土休日)の時刻表です/.test(text);
    const complete=weekday||holiday;
    const dayType=weekday?'weekday':holiday?'holiday':'unknown';
    const directionMatch=text.match(/地下鉄\s*(.+?方面)[。．]/);
    const direction=directionMatch?directionMatch[1].trim():'';
    const hourTokens=[...text.matchAll(/(\d{1,2})\s*時[。．]?/g)];
    const trains=[];
    let previousMinuteOfDay=-1;

    for(let i=0;i<hourTokens.length;i++){
      const hour=Number(hourTokens[i][1]);
      if(hour>29)continue;
      const start=hourTokens[i].index+hourTokens[i][0].length;
      const end=i+1<hourTokens.length?hourTokens[i+1].index:text.length;
      const section=text.slice(start,end);
      const minutes=[...section.matchAll(/(\d{1,2})\s*分/g)];
      for(const match of minutes){
        const minute=Number(match[1]);
        if(minute>59)continue;
        let operatingMinute=hour*60+minute;
        while(operatingMinute<=previousMinuteOfDay)operatingMinute+=1440;
        if(operatingMinute>=30*60)continue;
        previousMinuteOfDay=operatingMinute;
        const operatingHour=Math.floor(operatingMinute/60);
        trains.push({
          time:String(operatingHour%24).padStart(2,'0')+':'+String(minute).padStart(2,'0'),
          operatingMinute:operatingMinute,
          hour:operatingHour,
          minute:minute,
          kind:'official-departure'
        });
      }
    }

    return {
      direction:direction,
      dayType:dayType,
      complete:complete,
      trains:trains,
      hasTimes:trains.length>0,
      sourceType:'nagoya-city-subway-voice-result'
    };
  }

  function selectNextFromVoiceResult(parsed,nowOperatingMinute){
    if(!parsed||parsed.complete!==true||!Array.isArray(parsed.trains)||!parsed.trains.length)
      return {status:'unsupported',label:'時刻表未対応'};
    const now=Number(nowOperatingMinute);
    if(!Number.isFinite(now)||now<0||now>=30*60)
      return {status:'unsupported',label:'時刻表未対応'};
    const next=parsed.trains.find(t=>t.operatingMinute>now);
    if(!next)return {status:'ended',label:'本日の運行終了'};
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
