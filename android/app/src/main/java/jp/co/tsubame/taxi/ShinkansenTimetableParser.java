package jp.co.tsubame.taxi;

import android.content.Context;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.text.TextPosition;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Fetches JR Central's current Shinkansen PDFs and extracts Nagoya rows locally. */
final class ShinkansenTimetableParser {
  private static final String PAGE="https://global.jr-central.co.jp/en/info/timetable/";
  private static final Pattern PDF_LINK=Pattern.compile("(?i)href\\s*=\\s*['\"]([^'\"]+shinkansen_(?:west|east)_bound[^'\"]*\\.pdf(?:\\?[^'\"]*)?)['\"]");
  private static final Pattern TRAIN=Pattern.compile("(のぞみ|ひかり|こだま|みずほ|さくら|つばめ|Nozomi|Hikari|Kodama|Mizuho|Sakura|Tsubame)\\s*\\d+",Pattern.CASE_INSENSITIVE);
  private static final Pattern TIME=Pattern.compile("^\\d{1,2}:?\\d{2}$");
  private static final int MAX_PAGE=2*1024*1024,MAX_PDF=24*1024*1024;

  private ShinkansenTimetableParser(){}

  static JSONObject fetchAndParse(Context context)throws Exception{
    PDFBoxResourceLoader.init(context.getApplicationContext());
    String html=new String(download(PAGE,MAX_PAGE),StandardCharsets.UTF_8);
    Map<String,String> urls=new LinkedHashMap<>();
    Matcher matcher=PDF_LINK.matcher(html);
    while(matcher.find()){
      String url=new URL(new URL(PAGE),matcher.group(1).replace("&amp;","&")).toString();
      String lower=url.toLowerCase(Locale.ROOT);
      if(lower.contains("west_bound"))urls.put("tokyo",url);
      if(lower.contains("east_bound"))urls.put("osaka",url);
    }
    if(!urls.containsKey("tokyo")||!urls.containsKey("osaka"))
      throw new IOException("JR東海公式ページから東西両方向の最新版PDFを確認できませんでした");

    JSONObject arrivals=new JSONObject();
    JSONObject departures=new JSONObject()
      .put("to_osaka",new JSONObject().put("weekday",new JSONArray()).put("holiday",new JSONArray()))
      .put("to_tokyo",new JSONObject().put("weekday",new JSONArray()).put("holiday",new JSONArray()));
    for(String direction:new String[]{"tokyo","osaka"}){
      JSONObject dayValues=new JSONObject().put("weekday",new JSONObject()).put("holiday",new JSONObject());
      JSONObject departureValues=new JSONObject().put("weekday",new JSONArray()).put("holiday",new JSONArray());
      int parsed=0;
      byte[] bytes=download(urls.get(direction),MAX_PDF);
      try(PDDocument document=PDDocument.load(bytes)){
        for(int page=0;page<document.getNumberOfPages();page++)
          parsed+=parsePage(document,page,direction,dayValues,departureValues,urls.get(direction));
      }
      if(parsed==0)throw new IOException("名古屋駅の時刻欄を公式PDFから検出できませんでした: "+direction);
      JSONObject directionResult=new JSONObject();
      for(String day:new String[]{"weekday","holiday"}){
        JSONObject last=dayValues.optJSONObject(day);
        if(last==null||!last.has("time"))throw new IOException("名古屋駅の最終到着候補が不足しています: "+direction+" "+day);
        directionResult.put(day,last);
        JSONArray rows=departureValues.getJSONArray(day);
        if(rows.length()==0)throw new IOException("名古屋駅の発車行を確認できません: "+direction+" "+day);
        String key="tokyo".equals(direction)?"to_osaka":"to_tokyo";
        departures.getJSONObject(key).put(day,sortDepartures(rows));
      }
      arrivals.put(direction,directionResult);
    }
    String note="JR東海公式の基本時刻表から抽出。臨時列車・季節・イベント等による変更や、基本時刻表に掲載されない列車は公式ページで確認してください。";
    return new JSONObject().put("ok",true).put("status","available").put("revision","公式サイト掲載最新版")
      .put("sourcePage",PAGE).put("sourceNote",note).put("arrivals",arrivals).put("departures",departures)
      .put("retrievedAt",System.currentTimeMillis()).put("sourceUrls",new JSONObject().put("tokyo",urls.get("tokyo")).put("osaka",urls.get("osaka")));
  }

  private static int parsePage(PDDocument document,int pageIndex,String direction,JSONObject dayValues,
      JSONObject departureValues,String source)throws Exception{
    List<Row> rows=readRows(document,pageIndex);
    List<Row> trainRows=new ArrayList<>();
    for(Row row:rows){int matches=0;for(Span span:row.spans)if(TRAIN.matcher(span.text).find())matches++;if(matches>=5)trainRows.add(row);}
    int count=0;
    for(Row stationRow:rows){
      String compact=stationRow.text.replaceAll("\\s+","");
      if(!compact.matches("(?is).*(名古屋|Nagoya).*"))continue;
      boolean departure=Pattern.compile("\\bDe\\.?\\b|発",Pattern.CASE_INSENSITIVE).matcher(stationRow.text).find();
      boolean arrival=Pattern.compile("\\bAr\\.?\\b|着",Pattern.CASE_INSENSITIVE).matcher(stationRow.text).find();
      Row header=null;
      for(Row candidate:trainRows)if(candidate.y<stationRow.y&&(header==null||candidate.y>header.y))header=candidate;
      if(header==null)continue;
      List<TrainColumn> columns=new ArrayList<>();
      for(Span span:header.spans){Matcher train=TRAIN.matcher(span.text);if(train.find())columns.add(new TrainColumn(span.x,train.group().replaceAll("\\s+","")));}
      if(columns.isEmpty())continue;
      Row runRow=null,destRow=null;
      for(Row row:rows)if(row.y>header.y&&row.y<stationRow.y){
        if(runRow==null&&row.text.contains("運転日注意"))runRow=row;
        if(destRow==null&&row.text.contains("行先"))destRow=row;
      }
      for(Span cell:stationRow.spans){
        Integer value=parseTime(cell.text);
        if(value==null)continue;
        TrainColumn column=nearestColumn(columns,cell.x);
        if(column==null||Math.abs(column.x-cell.x)>26)continue;
        String run=nearestText(runRow,column.x);
        if(run.contains("◆"))continue;
        String destination=nearestText(destRow,column.x);
        boolean weekdayOk=!destination.contains("土休日運休");
        boolean holidayOk=!destination.contains("平日運休");
        JSONObject record=new JSONObject().put("time",format(value)).put("train",column.name).put("sourceUrl",source);
        if(departure&&!arrival){
          if(weekdayOk)departureValues.getJSONArray("weekday").put(record);
          if(holidayOk)departureValues.getJSONArray("holiday").put(record);
        }
        if(weekdayOk)putLater(dayValues,"weekday",value,record);
        if(holidayOk)putLater(dayValues,"holiday",value,record);
        count++;
      }
    }
    return count;
  }

  private static void putLater(JSONObject values,String day,int minute,JSONObject record)throws Exception{
    JSONObject current=values.optJSONObject(day);
    if(current==null||minute>current.optInt("_minute",-1)){
      JSONObject next=new JSONObject(record.toString()).put("_minute",minute);
      values.put(day,next);
    }
  }

  private static JSONArray sortDepartures(JSONArray input)throws Exception{
    List<JSONObject> rows=new ArrayList<>();
    for(int i=0;i<input.length();i++)rows.add(input.getJSONObject(i));
    Collections.sort(rows,(a,b)->{
      int am=parseTime(a.optString("time","")),bm=parseTime(b.optString("time",""));
      if(am!=bm)return Integer.compare(am,bm);
      return a.optString("train","").compareTo(b.optString("train",""));
    });
    Map<String,JSONObject> unique=new LinkedHashMap<>();
    for(JSONObject row:rows)unique.put(row.optString("time","")+"|"+row.optString("train",""),row);
    JSONArray result=new JSONArray();for(JSONObject row:unique.values())result.put(row);return result;
  }

  private static List<Row> readRows(PDDocument document,int pageIndex)throws Exception{
    List<Span> spans=new ArrayList<>();
    PDFTextStripper stripper=new PDFTextStripper(){
      @Override protected void writeString(String text,List<TextPosition> positions)throws IOException{
        if(text==null||text.trim().isEmpty()||positions.isEmpty())return;
        float minX=Float.MAX_VALUE,maxX=Float.MIN_VALUE,sumY=0;
        for(TextPosition p:positions){minX=Math.min(minX,p.getXDirAdj());maxX=Math.max(maxX,p.getXDirAdj()+p.getWidthDirAdj());sumY+=p.getYDirAdj();}
        spans.add(new Span((minX+maxX)/2,sumY/positions.size(),text.trim()));
      }
    };
    stripper.setSortByPosition(true);stripper.setStartPage(pageIndex+1);stripper.setEndPage(pageIndex+1);stripper.getText(document);
    Collections.sort(spans,Comparator.comparing((Span s)->s.y).thenComparing(s->s.x));
    List<Row> rows=new ArrayList<>();
    for(Span span:spans){
      Row row=null;
      for(int i=rows.size()-1;i>=0;i--){Row candidate=rows.get(i);if(span.y-candidate.y>2.8f)break;if(Math.abs(candidate.y-span.y)<=2.8f){row=candidate;break;}}
      if(row==null){row=new Row(span.y);rows.add(row);}
      row.spans.add(span);
    }
    for(Row row:rows){
      Collections.sort(row.spans,Comparator.comparing(s->s.x));
      StringBuilder text=new StringBuilder();for(Span span:row.spans){if(text.length()>0)text.append(' ');text.append(span.text);}row.text=text.toString();
    }
    return rows;
  }

  private static TrainColumn nearestColumn(List<TrainColumn> columns,float x){
    TrainColumn best=null;float distance=Float.MAX_VALUE;
    for(TrainColumn column:columns){float d=Math.abs(column.x-x);if(d<distance){distance=d;best=column;}}
    return best;
  }
  private static String nearestText(Row row,float x){
    if(row==null)return "";
    StringBuilder value=new StringBuilder();
    for(Span span:row.spans)if(Math.abs(span.x-x)<=24){if(value.length()>0)value.append(' ');value.append(span.text);}
    return value.toString();
  }
  private static Integer parseTime(String value){
    String compact=value==null?"":value.replaceAll("\\s+","");
    if(!TIME.matcher(compact).matches())return null;
    String digits=compact.replace(":","");
    int hour=Integer.parseInt(digits.substring(0,digits.length()-2)),minute=Integer.parseInt(digits.substring(digits.length()-2));
    if(hour>23||minute>59)return null;
    return hour*60+minute+(hour==0?1440:0);
  }
  private static String format(int value){int n=value%1440;return String.format(Locale.US,"%02d:%02d",n/60,n%60);}

  private static byte[] download(String address,int limit)throws IOException{
    URL url=new URL(address);
    if(!"global.jr-central.co.jp".equals(url.getHost()))throw new IOException("許可されていないJR東海公式取得先です");
    HttpURLConnection c=(HttpURLConnection)url.openConnection();c.setInstanceFollowRedirects(true);
    c.setConnectTimeout(15000);c.setReadTimeout(25000);
    c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android) TsubameTaxi/1.0");
    c.setRequestProperty("Accept",address.toLowerCase(Locale.ROOT).contains(".pdf")?"application/pdf,*/*":"text/html");
    try{
      int status=c.getResponseCode();if(status<200||status>=300)throw new IOException("JR東海公式サイト HTTP "+status);
      if(c.getContentLength()>limit)throw new IOException("新幹線時刻表が上限サイズを超えています");
      try(java.io.InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
        byte[] buffer=new byte[8192];int n;while((n=in.read(buffer))!=-1){if(out.size()+n>limit)throw new IOException("新幹線時刻表が上限サイズを超えています");out.write(buffer,0,n);}return out.toByteArray();
      }
    }finally{c.disconnect();}
  }

  private static final class Span{final float x,y;final String text;Span(float x,float y,String text){this.x=x;this.y=y;this.text=text;}}
  private static final class Row{final float y;final List<Span> spans=new ArrayList<>();String text="";Row(float y){this.y=y;}}
  private static final class TrainColumn{final float x;final String name;TrainColumn(float x,String name){this.x=x;this.name=name;}}
}
