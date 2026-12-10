package jp.co.tsubame.taxi;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.text.TextPosition;
import com.tom_roush.pdfbox.rendering.PDFRenderer;
import com.tom_roush.pdfbox.rendering.ImageType;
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

/** Downloads Linimo's official color-coded station PDFs and parses them locally. */
final class LinimoTimetableParser {
  private static final String PAGE="https://www.linimo.jp/language/en/ride/timetable.php";
  private static final String[] STATIONS={"藤が丘","はなみずき通","杁ヶ池公園","長久手古戦場","芸大通","公園西","愛・地球博記念公園","陶磁資料館南","八草"};
  private static final String[] SLUGS={"fujigaoka","hanamizukidori","irigaikekoen","nagakutekosenjo","geidaidori","koennishi","aichikyuhakukinenkoen","tojishiryokanminami","yakusa"};
  private static final int[] SEGMENTS={3,2,2,2,2,2,2,2};
  private static final Pattern PDF_LINK=Pattern.compile("(?i)href\\s*=\\s*['\"]([^'\"]+\\.pdf(?:\\?[^'\"]*)?)['\"]");
  private static final Pattern NUMBER=Pattern.compile("(?<!\\d)(\\d{1,2})(?!\\d)");
  private static final int MAX_PAGE=2*1024*1024,MAX_PDF=12*1024*1024;

  private LinimoTimetableParser(){}

  static JSONObject fetchAndParse(Context context)throws Exception{
    PDFBoxResourceLoader.init(context.getApplicationContext());
    String html=new String(download(PAGE,MAX_PAGE),StandardCharsets.UTF_8);
    Map<String,String> urls=new LinkedHashMap<>();
    Matcher matcher=PDF_LINK.matcher(html);
    while(matcher.find()){
      String url=new URL(new URL(PAGE),matcher.group(1).replace("&amp;","&")).toString();
      String file=url.substring(url.lastIndexOf('/')+1).toLowerCase(Locale.ROOT).split("[?#]",2)[0];
      for(int i=0;i<SLUGS.length;i++){
        if(file.equals(SLUGS[i]+"01.pdf"))urls.put(i+"_up",url);
        if(file.equals(SLUGS[i]+"02.pdf"))urls.put(i+"_down",url);
      }
    }
    JSONObject departures=new JSONObject();
    Map<String,Map<String,ScheduleSet>> parsed=new LinkedHashMap<>();
    for(int i=0;i<STATIONS.length;i++){
      Map<String,ScheduleSet> directions=new LinkedHashMap<>();
      for(String direction:new String[]{"up","down"}){
        if((direction.equals("up")&&i==0)||(direction.equals("down")&&i==STATIONS.length-1))continue;
        String key=i+"_"+direction;
        String url=urls.get(key);
        if(url==null)throw new IOException("リニモ公式ページから"+STATIONS[i]+"駅の"+direction+"方向PDFを確認できませんでした");
        ScheduleSet schedule=parsePdf(download(url,MAX_PDF));
        directions.put(direction,schedule);
        JSONObject directionData=new JSONObject().put("sourceUrl",url).put("schedules",new JSONObject()
          .put("weekday1",toTimes(schedule.weekday1)).put("weekday2",toTimes(schedule.weekday2)).put("holiday",toTimes(schedule.holiday)));
        if(!departures.has(STATIONS[i]))departures.put(STATIONS[i],new JSONObject());
        departures.getJSONObject(STATIONS[i]).put(direction,directionData);
      }
      parsed.put(STATIONS[i],directions);
    }

    JSONObject stations=new JSONObject();
    for(int i=0;i<STATIONS.length;i++){
      JSONObject item=new JSONObject();
      for(String key:new String[]{"weekday1","weekday2","holiday"}){
        JSONArray trains=new JSONArray();
        if(i>0){
          String previous=STATIONS[i-1];
          ScheduleSet s=parsed.get(previous).get("down");
          List<Integer> values=s.forKey(key);
          int last=values.get(values.size()-1)+SEGMENTS[i-1];
          trains.put(new JSONObject().put("direction","藤が丘方面から到着").put("time",format(last))
            .put("previousStation",previous).put("travelMinutes",SEGMENTS[i-1])
            .put("sourceUrl",urls.get((i-1)+"_down")).put("sourceType","概算"));
        }
        if(i<STATIONS.length-1){
          String previous=STATIONS[i+1];
          ScheduleSet s=parsed.get(previous).get("up");
          List<Integer> values=s.forKey(key);
          int last=values.get(values.size()-1)+SEGMENTS[i];
          trains.put(new JSONObject().put("direction","八草方面から到着").put("time",format(last))
            .put("previousStation",previous).put("travelMinutes",SEGMENTS[i])
            .put("sourceUrl",urls.get((i+1)+"_up")).put("sourceType","概算"));
        }
        if(trains.length()==0)throw new IOException("リニモの到着方向が不足しています: "+STATIONS[i]+" "+key);
        item.put(key,trains);
      }
      stations.put(STATIONS[i],item);
    }
    return new JSONObject().put("ok",true).put("revision","公式サイト掲載最新版")
      .put("sourcePage",PAGE).put("stations",stations).put("departures",departures)
      .put("segmentMinutes",new JSONArray(SEGMENTS)).put("retrievedAt",System.currentTimeMillis());
  }

  private static ScheduleSet parsePdf(byte[] bytes)throws Exception{
    ScheduleSet result=new ScheduleSet();
    try(PDDocument document=PDDocument.load(bytes)){
      if(document.getNumberOfPages()<1)throw new IOException("リニモ時刻表PDFにページがありません");
      Bitmap bitmap=new PDFRenderer(document).renderImage(0,1f,ImageType.RGB);
      try{
        List<Span> spans=readSpans(document,bitmap);
        List<HourMark> hours=new ArrayList<>();
        Map<Integer,TimeRow> rows=new LinkedHashMap<>();
        for(Span span:spans){
          if(span.y<100||span.y>bitmap.getHeight()-35)continue;
          if(span.x<135&&span.text.matches("\\d{1,2}")){
            int hour=Integer.parseInt(span.text);
            if(hour>=0&&hour<=23)hours.add(new HourMark(span.y,hour));
          }else if(span.x>=135){
            Matcher m=NUMBER.matcher(span.text);
            while(m.find()){
              int minute=Integer.parseInt(m.group(1));
              if(minute<0||minute>59)continue;
              int rowKey=Math.round(span.y/2f)*2;
              TimeRow row=rows.get(rowKey);
              if(row==null){row=new TimeRow(span.y);rows.put(rowKey,row);}
              row.values.add(new MinuteColor(minute,span.color));
            }
          }
        }
        if(hours.isEmpty()||rows.isEmpty())throw new IOException("リニモ時刻表の時刻行・時の目盛りを検出できませんでした");
        Collections.sort(hours,Comparator.comparing(h->h.y));
        for(TimeRow row:rows.values()){
          HourMark nearest=hours.get(0);
          for(HourMark mark:hours)if(Math.abs(mark.y-row.y)<Math.abs(nearest.y-row.y))nearest=mark;
          for(MinuteColor value:row.values){
            int service=nearest.hour*60+value.minute+(nearest.hour<4?1440:0);
            if("black".equals(value.color)){result.blackCount++;result.weekday1.add(service);result.weekday2.add(service);result.holiday.add(service);}
            else if("green".equals(value.color)){result.greenCount++;result.weekday1.add(service);}
            else if("red".equals(value.color)){result.redCount++;result.weekday2.add(service);result.holiday.add(service);}
          }
        }
      }finally{bitmap.recycle();}
    }
    result.normalize();
    if(result.weekday1.isEmpty()||result.weekday2.isEmpty()||result.holiday.isEmpty())
      throw new IOException("リニモ時刻表の平日・土休日3種類をすべて確認できませんでした");
    if(result.greenCount==0||result.redCount==0)
      throw new IOException("リニモ時刻表の赤・緑の色分けを判別できませんでした。誤ったダイヤを表示しないため停止します");
    return result;
  }

  private static List<Span> readSpans(PDDocument document,Bitmap bitmap)throws Exception{
    List<Span> spans=new ArrayList<>();
    PDFTextStripper stripper=new PDFTextStripper(){
      @Override protected void writeString(String text,List<TextPosition> positions)throws IOException{
        if(text==null||text.trim().isEmpty()||positions.isEmpty())return;
        float minX=Float.MAX_VALUE,maxX=Float.MIN_VALUE,sumY=0;
        for(TextPosition p:positions){minX=Math.min(minX,p.getXDirAdj());maxX=Math.max(maxX,p.getXDirAdj()+p.getWidthDirAdj());sumY+=p.getYDirAdj();}
        String clean=text.trim();
        String color=sampleColor(bitmap,positions);
        spans.add(new Span(minX,sumY/positions.size(),clean,color));
      }
    };
    stripper.setSortByPosition(true);stripper.setStartPage(1);stripper.setEndPage(1);stripper.getText(document);
    return spans;
  }

  private static String sampleColor(Bitmap bitmap,List<TextPosition> positions){
    int red=0,green=0,black=0;
    for(TextPosition p:positions){
      int left=Math.max(0,(int)Math.floor(p.getXDirAdj()));
      int right=Math.min(bitmap.getWidth()-1,(int)Math.ceil(p.getXDirAdj()+Math.max(1,p.getWidthDirAdj())));
      int top=Math.max(0,(int)Math.floor(p.getYDirAdj()-10));
      int bottom=Math.min(bitmap.getHeight()-1,(int)Math.ceil(p.getYDirAdj()+2));
      for(int y=top;y<=bottom;y++)for(int x=left;x<=right;x++){
        int pixel=bitmap.getPixel(x,y);
        int r=Color.red(pixel),g=Color.green(pixel),b=Color.blue(pixel);
        if(r>245&&g>245&&b>245)continue;
        if(g>r*1.35&&g>b*1.35)green++;
        else if(r>g*1.35&&r>b*1.35)red++;
        else if(r<150&&g<150&&b<150)black++;
      }
    }
    if(green>red&&green>black)return "green";
    if(red>green&&red>black)return "red";
    return "black";
  }

  private static JSONArray toTimes(List<Integer> values){JSONArray a=new JSONArray();for(Integer value:values)a.put(format(value));return a;}
  private static String format(int value){int n=value%1440;return String.format(Locale.US,"%02d:%02d",n/60,n%60);}

  private static byte[] download(String address,int limit)throws IOException{
    URL url=new URL(address);
    if(!"www.linimo.jp".equals(url.getHost()))throw new IOException("許可されていないリニモ公式取得先です");
    HttpURLConnection c=(HttpURLConnection)url.openConnection();c.setInstanceFollowRedirects(true);
    c.setConnectTimeout(15000);c.setReadTimeout(25000);
    c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android) TsubameTaxi/1.0");
    c.setRequestProperty("Accept",address.toLowerCase(Locale.ROOT).contains(".pdf")?"application/pdf,*/*":"text/html");
    try{
      int status=c.getResponseCode();if(status<200||status>=300)throw new IOException("リニモ公式サイト HTTP "+status);
      if(c.getContentLength()>limit)throw new IOException("リニモ時刻表が上限サイズを超えています");
      try(java.io.InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
        byte[] buffer=new byte[8192];int n;while((n=in.read(buffer))!=-1){if(out.size()+n>limit)throw new IOException("リニモ時刻表が上限サイズを超えています");out.write(buffer,0,n);}return out.toByteArray();
      }
    }finally{c.disconnect();}
  }

  private static final class Span{final float x,y;final String text,color;Span(float x,float y,String text,String color){this.x=x;this.y=y;this.text=text;this.color=color;}}
  private static final class HourMark{final float y;final int hour;HourMark(float y,int hour){this.y=y;this.hour=hour;}}
  private static final class MinuteColor{final int minute;final String color;MinuteColor(int minute,String color){this.minute=minute;this.color=color;}}
  private static final class TimeRow{final float y;final List<MinuteColor> values=new ArrayList<>();TimeRow(float y){this.y=y;}}
  private static final class ScheduleSet{
    final List<Integer> weekday1=new ArrayList<>(),weekday2=new ArrayList<>(),holiday=new ArrayList<>();
    int redCount=0,greenCount=0,blackCount=0;
    void normalize(){sortUnique(weekday1);sortUnique(weekday2);sortUnique(holiday);}
    List<Integer> forKey(String key){return "weekday1".equals(key)?weekday1:"weekday2".equals(key)?weekday2:holiday;}
    private static void sortUnique(List<Integer> values){Collections.sort(values);for(int i=values.size()-1;i>0;i--)if(values.get(i).equals(values.get(i-1)))values.remove(i);}
  }
}
