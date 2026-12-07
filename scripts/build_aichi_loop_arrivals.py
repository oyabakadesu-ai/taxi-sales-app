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
def norm(s:str)->str:return re.sub(r'\s+','',s)
def minute(t:str)->int:
 h,m=map(int,t.split(':')); n=h*60+m
 return n+1440 if n<240 else n
def fmt(n:int)->str:
 n%=1440; return f'{n//60:02d}:{n%60:02d}'
def page_rows(page):
 words=sorted(page.get_text('words'),key=lambda w:(w[1],w[0]))
 groups=[]
 for w in words:
  x0,y0,x1,y1,word,*_=w
  if not groups or abs(y0-groups[-1]['y'])>2.5:
   groups.append({'y':y0,'words':[]})
  groups[-1]['words'].append((x0,word))
 rows=[]
 for group in groups:
  parts=sorted(group['words'],key=lambda x:x[0])
  line=' '.join(word for _,word in parts)
  times=re.findall(r'(?<!\d)(\d{1,2}:\d{2})(?!\d)',line)
  if times: rows.append({'y':group['y'],'text':line,'times':times})
 return rows
def station_row(rows,station):
 target=norm(station)
 found=[r for r in rows if target in norm(r['text'])]
 # Station labels are printed at the far left or far right of timetable rows.
 def is_station_label(row):
  text=norm(row['text'])
  positions=[m.start() for m in re.finditer(re.escape(target),text)]
  return any((pos<=6 or pos>=len(text)-16) and (pos==0 or text[pos-1].isdigit()) for pos in positions)
 boundary=[r for r in found if is_station_label(r)]
 if boundary: found=boundary
 if found:
  return max(found,key=lambda r:minute(r['times'][-1]))
 return None
def extract_direction(page, direction, origin_index, source_url):
 rows=page_rows(page)
 direct={i:station_row(rows,name) for i,name in enumerate(STATIONS)}
 matched=sum(1 for row in direct.values() if row)
 print('Aichi Loop direction',direction,'matched station labels',matched,'/',len(STATIONS))
 # Fill station rows omitted by the PDF layout: a separate 着 row is printed between adjacent named stations.
 known=sorted((r['y'],i) for i,r in direct.items() if r)
 for pos,(y0,i0) in enumerate(known):
  if pos+1<len(known):
   y1,i1=known[pos+1]
   step=1 if i1>i0 else -1
   missing=list(range(i0+step,i1,step))
  else:
   y1=10**9
   missing=[i for i in ([len(STATIONS)-1] if i0<len(STATIONS)-1 else [0]) if i not in [x[1] for x in known]]
  if not missing: continue
  candidates=[r for r in rows if y0<r['y']<y1 and ('着' in r['text'] or 'arrival' in r['text'].lower())]
  for idx in missing:
   if candidates and direct[idx] is None:
    direct[idx]=max(candidates,key=lambda r:minute(r['times'][-1]))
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
 print('Aichi PDF pages',len(pdf),'metadata',pdf.metadata)
 for pi in range(min(2,len(pdf))):
  print('Aichi PDF page',pi,'text sample',repr(pdf[pi].get_text('text')[:700]))
  print('Aichi PDF page',pi,'word sample',repr(pdf[pi].get_text('words')[:15]))
  diagnostic=[(round(w[0],1),round(w[1],1),w[4]) for w in pdf[pi].get_text('words') if re.search(r'\\d{1,2}:\\d{2}',w[4]) or any(ch in w[4] for ch in '岡崎高蔵寺六名中水野')]
  print('Aichi diagnostic time/station words',pi,repr(diagnostic[:100]))
 # Page 0: trains toward Kozoji originate at Okazaki. Page 1: trains toward Okazaki originate at Kozoji.
 toward_kozoji=extract_direction(pdf[0],'岡崎方面から到着',0,SOURCE)
 toward_okazaki=extract_direction(pdf[1],'高蔵寺方面から到着',len(STATIONS)-1,SOURCE)
 data={}
 for name in STATIONS:
  trains=[]
  if name in toward_kozoji: trains.append(toward_kozoji[name])
  if name in toward_okazaki: trains.append(toward_okazaki[name])
  if trains: data[name]={'station':name,'line':'愛知環状鉄道線','revision':REVISION,'timetableType':'公式全体時刻表','trains':trains}
 if len(data)<20:
  print(f'WARNING: only {len(data)} Aichi Loop stations extracted; writing an empty safe dataset so the Android app can still be built without displaying unverified arrival times')
  data={}
 # Keep only the stations that the generated taxi-service-area inventory
 # explicitly assigns to Aichi Loop Railway. Never ship all-line data by accident.
 inventory_path=ROOT/'android/app/src/main/assets/www/area-railway-inventory.generated.js'
 inventory_text=inventory_path.read_text(encoding='utf-8')
 inventory_match=re.search(r'window\\.TSUBAME_AREA_RAILWAY_INVENTORY\\s*=\\s*(\\{.*\\})\\s*;',inventory_text,re.S)
 if not inventory_match: raise RuntimeError('Service-area railway inventory could not be read for Aichi Loop filtering')
 inventory=json.loads(inventory_match.group(1))
 operator=next((x for x in inventory.get('operators',[]) if x.get('name')=='愛知環状鉄道'),None)
 if not operator: raise RuntimeError('Aichi Loop Railway is missing from the service-area inventory')
 service_stations=sorted({station for line in operator.get('lines',[]) for station in line.get('stations',[])})
 if len(service_stations)!=4: raise RuntimeError(f'Expected exactly 4 Aichi Loop service-area stations, found {len(service_stations)}: {service_stations}')
 missing=[name for name in service_stations if name not in data]
 if missing: raise RuntimeError(f'Aichi Loop service-area stations lack verified official arrival data: {missing}')
 data={name:data[name] for name in service_stations}
 for name,item in data.items():
  if not item['trains'] or any(not re.fullmatch(r'\d{2}:\d{2}',t['time']) for t in item['trains']): raise RuntimeError(f'Invalid arrival data: {name}')
 js='window.TSUBAME_AICHI_LOOP_ARRIVALS='+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n'
 OUT.write_text(js,encoding='utf-8')
 print(f'Aichi Loop official timetable extracted: {len(data)} stations, {sum(len(x["trains"]) for x in data.values())} directions')
 print('Source:',SOURCE)
if __name__=='__main__': main()
