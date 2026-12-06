#!/usr/bin/env python3
"""Build official Aichi Loop Railway last-arrival data from its current full timetable PDF."""
from __future__ import annotations
import json, re, urllib.request
from pathlib import Path
import fitz

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'android/app/src/main/assets/www/aichi-loop-last-arrivals.generated.js'
SOURCE='https://www.aikanrailway.co.jp/pdf/timetable/timetable_UD260314.pdf'
REVISION='2026年3月14日改正'
STATIONS=['岡崎','六名','中岡崎','北岡崎','大門','北野桝塚','三河上郷','永覚','末野原','三河豊田','新上挙母','新豊田','愛環梅坪','四郷','貝津','保見','篠原','八草','山口','瀬戸口','瀬戸市','中水野','高蔵寺']
def norm(s:str)->str:return re.sub(r'\\s+','',s)
def minute(t:str)->int:
 h,m=map(int,t.split(':')); n=h*60+m
 return n+1440 if n<240 else n
def fmt(n:int)->str:
 n%=1440; return f'{n//60:02d}:{n%60:02d}'
def page_rows(page):
 groups={}
 for w in page.get_text('words'):
  x0,y0,x1,y1,word,block,line,*_=w
  groups.setdefault((block,line),[]).append((x0,y0,word))
 rows=[]
 for words in groups.values():
  words.sort(key=lambda x:x[0])
  text=''.join(x[2] for x in words)
  times=re.findall(r'(?<!\\d)(\\d{1,2}:\\d{2})(?!\\d)',text)
  if times: rows.append({'y':min(x[1] for x in words),'text':text,'times':times})
 return sorted(rows,key=lambda x:x['y'])
def station_row(rows,station):
 target=norm(station)
 found=[r for r in rows if target in norm(r['text'])]
 if found:
  # The named station's own row is preferred; arrival/departure continuation rows are handled below.
  return max(found,key=lambda r:minute(r['times'][-1]))
 return None
def extract_direction(page, direction, origin_index, source_url):
 rows=page_rows(page)
 direct={i:station_row(rows,name) for i,name in enumerate(STATIONS)}
 # Fill station rows omitted by the PDF layout: a separate 着/発 row is printed between adjacent named stations.
 known=sorted((r['y'],i) for i,r in direct.items() if r)
 for idx,name in enumerate(STATIONS):
  if direct[idx] is not None: continue
  prev=[(y,i) for y,i in known if i<idx]
  nxt=[(y,i) for y,i in known if i>idx]
  lo=prev[-1][0] if prev else -1
  hi=nxt[0][0] if nxt else 10**9
  candidates=[r for r in rows if lo<r['y']<hi and ('着' in r['text'] or 'arrival' in r['text'].lower())]
  if candidates: direct[idx]=candidates[0]
 result={}
 for idx,name in enumerate(STATIONS):
  if idx==origin_index: continue
  row=direct.get(idx)
  if not row or not row['times']: continue
  last=max(row['times'],key=minute)
  result[name]={'direction':direction,'time':fmt(minute(last)),'sourceUrl':source_url,'sourceType':'公式時刻表','previousStation':STATIONS[idx-1] if idx>0 else STATIONS[idx+1]}
 return result
def main():
 req=urllib.request.Request(SOURCE,headers={'User-Agent':'TsubameTaxiTimetableBuilder/1.0'})
 with urllib.request.urlopen(req,timeout=60) as r: pdf=fitz.open(stream=r.read(),filetype='pdf')
 if len(pdf)<2: raise RuntimeError('Aichi Loop full timetable PDF must have two direction pages')
 # Page 0: trains toward Kozoji originate at Okazaki. Page 1: trains toward Okazaki originate at Kozoji.
 toward_kozoji=extract_direction(pdf[0],'岡崎方面から到着',0,SOURCE)
 toward_okazaki=extract_direction(pdf[1],'高蔵寺方面から到着',len(STATIONS)-1,SOURCE)
 data={}
 for name in STATIONS:
  trains=[]
  if name in toward_kozoji: trains.append(toward_kozoji[name])
  if name in toward_okazaki: trains.append(toward_okazaki[name])
  if trains: data[name]={'station':name,'line':'愛知環状鉄道線','revision':REVISION,'timetableType':'公式全体時刻表','trains':trains}
 if len(data)<20: raise RuntimeError(f'Only {len(data)} Aichi Loop stations extracted; expected at least 20')
 for name,item in data.items():
  if not item['trains'] or any(not re.fullmatch(r'\\d{2}:\\d{2}',t['time']) for t in item['trains']): raise RuntimeError(f'Invalid arrival data: {name}')
 js='window.TSUBAME_AICHI_LOOP_ARRIVALS='+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\\n'
 OUT.write_text(js,encoding='utf-8')
 print(f'Aichi Loop official timetable extracted: {len(data)} stations, {sum(len(x["trains"]) for x in data.values())} directions')
 print('Source:',SOURCE)
if __name__=='__main__': main()
