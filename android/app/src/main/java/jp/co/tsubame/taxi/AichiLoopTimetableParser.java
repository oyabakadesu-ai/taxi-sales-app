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
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Downloads the current Aichi Loop full timetable and parses it locally. */
final class AichiLoopTimetableParser {
  private static final String PAGE = "https://www.aikanrailway.co.jp/timetable/";
  private static final String[] STATIONS = {"岡崎","六名","中岡崎","北岡崎","大門","北野桝塚","三河上郷","永覚","末野原","三河豊田","新上挙母","新豊田","愛環梅坪","四郷","貝津","保見","篠原","八草","山口","瀬戸口","瀬戸市","中水野","高蔵寺"};
  private static final Pattern PDF_LINK = Pattern.compile("(?i)href\\s*=\\s*['\"]([^'\"]+\\.pdf(?:\\?[^'\"]*)?)['\"]");
  private static final Pattern TIME = Pattern.compile("(?<!\\d)(\\d{1,2}):(\\d{2})(?!\\d)");
  private static final int MAX_PAGE=2*1024*1024, MAX_PDF=20*1024*1024;

  private AichiLoopTimetableParser() {}

  static JSONObject fetchAndParse(Context context) throws Exception {
    PDFBoxResourceLoader.init(context.getApplicationContext());
    String html=new String(download(PAGE,MAX_PAGE),StandardCharsets.UTF_8);
    Matcher links=PDF_LINK.matcher(html);
    String source=null;
    while(links.find()){
      String candidate=new URL(new URL(PAGE),links.group(1).replace("&amp;","&")).toString();
      String lower=candidate.toLowerCase(java.util.Locale.ROOT);
      if(lower.contains("timetable_ud")&&lower.endsWith(".pdf"))source=candidate;
    }
    if(source==null)throw new IOException("愛環公式ページから最新版の全体時刻表PDFを確認できませんでした");
    byte[] pdf=download(source,MAX_PDF);
    JSONObject towardKozoji=parseDirection(pdf,0,"岡崎方面から到着",0,source);
    JSONObject towardOkazaki=parseDirection(pdf,1,"高蔵寺方面から到着",STATIONS.length-1,source);
    JSONObject result=new JSONObject();
    int count=0;
    for(String station:STATIONS){
      JSONArray trains=new JSONArray();
      JSONObject a=towardKozoji.optJSONObject(station);
      JSONObject b=towardOkazaki.optJSONObject(station);
      if(a!=null)trains.put(a);
      if(b!=null)trains.put(b);
      if(trains.length()>0){
        result.put(station,new JSONObject().put("station",station).put("line","愛知環状鉄道線")
          .put("revision","公式サイト掲載最新版").put("timetableType","公式全体時刻表").put("trains",trains));
        count++;
      }
    }
    if(count<20)throw new IOException("愛環公式PDFから確認できた駅が不足しています: "+count+"/"+STATIONS.length);
    return new JSONObject().put("ok",true).put("sourcePage",PAGE).put("sourceUrl",source)
      .put("revision","公式サイト掲載最新版").put("stations",result).put("stationCount",count)
      .put("retrievedAt",System.currentTimeMillis());
  }

  private static JSONObject parseDirection(byte[] bytes,int pageIndex,String direction,int originIndex,String source) throws Exception {
    List<Row> rows=readRows(bytes,pageIndex);
    Map<Integer,Row> direct=new LinkedHashMap<>();
    for(int i=0;i<STATIONS.length;i++){
      Row row=findStationRow(rows,STATIONS[i]);
      if(row!=null)direct.put(i,row);
    }
    List<Integer> known=new ArrayList<>(direct.keySet());
    Collections.sort(known);
    for(int p=0;p<known.size();p++){
      int index=known.get(p);
      Row current=direct.get(index);
      float y0=current.y;
      float y1=p+1<known.size()?direct.get(known.get(p+1)).y:Float.MAX_VALUE;
      int nextIndex=p+1<known.size()?known.get(p+1):-1;
      int step=nextIndex<0?0:(nextIndex>index?1:-1);
      List<Integer> missing=new ArrayList<>();
      if(step!=0)for(int i=index+step;i!=nextIndex;i+=step)missing.add(i);
      else if(index<STATIONS.length-1&&!direct.containsKey(STATIONS.length-1))missing.add(STATIONS.length-1);
      else if(index>0&&!direct.containsKey(0))missing.add(0);
      if(missing.isEmpty())continue;
      Row candidate=null;
      for(Row row:rows){
        if(row.y<=y0||row.y>=y1)continue;
        if(row.text.contains("着")||row.text.toLowerCase(java.util.Locale.ROOT).contains("arrival")){
          if(candidate==null||minute(row.times.get(row.times.size()-1))>minute(candidate.times.get(candidate.times.size()-1)))candidate=row;
        }
      }
      if(candidate!=null)for(Integer missingIndex:missing)if(!direct.containsKey(missingIndex))direct.put(missingIndex,candidate);
    }
    JSONObject result=new JSONObject();
    for(int i=0;i<STATIONS.length;i++){
      if(i==originIndex)continue;
      Row row=direct.get(i);
      if(row==null||row.times.isEmpty())continue;
      String last=row.times.get(0);
      for(String time:row.times)if(minute(time)>minute(last))last=time;
      String previous=STATIONS[i>0?i-1:i+1];
      result.put(STATIONS[i],new JSONObject().put("direction",direction).put("time",format(minute(last)))
        .put("sourceUrl",source).put("sourceType","公式時刻表").put("previousStation",previous));
    }
    return result;
  }

  private static List<Row> readRows(byte[] bytes,int pageIndex) throws Exception {
    List<TextPosition> positions=new ArrayList<>();
    try(PDDocument document=PDDocument.load(bytes)){
      if(document.getNumberOfPages()<2)throw new IOException("愛環全体時刻表PDFのページ数が不足しています");
      PDFTextStripper stripper=new PDFTextStripper(){
        @Override protected void writeString(String text,List<TextPosition> chars)throws IOException{positions.addAll(chars);}
      };
      stripper.setSortByPosition(true);
      stripper.setStartPage(pageIndex+1);stripper.setEndPage(pageIndex+1);
      stripper.getText(document);
    }
    Collections.sort(positions,Comparator.comparing(TextPosition::getYDirAdj).thenComparing(TextPosition::getXDirAdj));
    List<Row> rows=new ArrayList<>();
    for(TextPosition p:positions){
      String glyph=p.getUnicode();
      if(glyph==null||glyph.trim().isEmpty())continue;
      float y=p.getYDirAdj();
      Row row=null;
      for(int i=rows.size()-1;i>=0;i--){
        Row candidate=rows.get(i);
        if(y-candidate.y>2.5f)break;
        if(Math.abs(candidate.y-y)<=2.5f){row=candidate;break;}
      }
      if(row==null){row=new Row(y);rows.add(row);}
      row.glyphs.add(p);
    }
    for(Row row:rows){
      Collections.sort(row.glyphs,Comparator.comparing(TextPosition::getXDirAdj));
      StringBuilder line=new StringBuilder();
      for(TextPosition p:row.glyphs)line.append(p.getUnicode());
      row.text=line.toString();
      Matcher matcher=TIME.matcher(row.text);
      while(matcher.find()){
        int h=Integer.parseInt(matcher.group(1)),m=Integer.parseInt(matcher.group(2));
        if(h<=23&&m<=59)row.times.add(String.format(java.util.Locale.US,"%02d:%02d",h,m));
      }
    }
    rows.removeIf(row->row.times.isEmpty());
    return rows;
  }

  private static Row findStationRow(List<Row> rows,String station){
    String target=normalize(station);
    List<Row> found=new ArrayList<>();
    for(Row row:rows){
      String value=normalize(row.text);
      int pos=value.indexOf(target);
      if(pos<0)continue;
      boolean boundary=(pos<=6||pos>=value.length()-16)&&(pos==0||Character.isDigit(value.charAt(pos-1)));
      if(boundary)found.add(row);
    }
    if(found.isEmpty())for(Row row:rows)if(normalize(row.text).contains(target))found.add(row);
    Row best=null;
    for(Row row:found){
      if(best==null||minute(row.times.get(row.times.size()-1))>minute(best.times.get(best.times.size()-1)))best=row;
    }
    return best;
  }

  private static int minute(String time){String[] p=time.split(":");int n=Integer.parseInt(p[0])*60+Integer.parseInt(p[1]);return n<240?n+1440:n;}
  private static String format(int value){int n=value%1440;return String.format(java.util.Locale.US,"%02d:%02d",n/60,n%60);}
  private static String normalize(String value){return value==null?"":value.replaceAll("[\\s　]","");}

  private static byte[] download(String address,int limit)throws IOException{
    URL url=new URL(address);
    if(!"www.aikanrailway.co.jp".equals(url.getHost()))throw new IOException("許可されていない愛環公式取得先です");
    HttpURLConnection c=(HttpURLConnection)url.openConnection();
    c.setInstanceFollowRedirects(true);c.setConnectTimeout(15000);c.setReadTimeout(25000);
    c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android) TsubameTaxi/1.0");
    c.setRequestProperty("Accept",address.toLowerCase(java.util.Locale.ROOT).contains(".pdf")?"application/pdf,*/*":"text/html");
    try{
      int status=c.getResponseCode();
      if(status<200||status>=300)throw new IOException("愛環公式サイト HTTP "+status);
      if(c.getContentLength()>limit)throw new IOException("愛環時刻表が上限サイズを超えています");
      try(java.io.InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
        byte[] buffer=new byte[8192];int n;
        while((n=in.read(buffer))!=-1){if(out.size()+n>limit)throw new IOException("愛環時刻表が上限サイズを超えています");out.write(buffer,0,n);}
        return out.toByteArray();
      }
    }finally{c.disconnect();}
  }

  private static final class Row{
    final float y;final List<TextPosition> glyphs=new ArrayList<>();final List<String> times=new ArrayList<>();String text="";
    Row(float y){this.y=y;}
  }
}
