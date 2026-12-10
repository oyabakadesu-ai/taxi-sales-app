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

/** Fetches and parses Aonami Line official timetable PDFs on-device only. */
final class AonamiTimetableParser {
  private static final String PAGE = "https://www.aonamiline.co.jp/aonamitimetable";
  private static final String[] STATIONS = {"名古屋","ささしまライブ","小本","荒子","南荒子","中島","港北","荒子川公園","稲永","野跡","金城ふ頭"};
  private static final Pattern PDF = Pattern.compile("(?i)href\\s*=\\s*['\"]([^'\"]+\\.pdf(?:\\?[^'\"]*)?)['\"]");
  private static final Pattern TIME = Pattern.compile("(?<!\\d)(\\d{1,2}):(\\d{2})(?!\\d)");
  private static final int MAX_PAGE = 2 * 1024 * 1024, MAX_PDF = 16 * 1024 * 1024;

  private AonamiTimetableParser() {}

  static JSONObject fetchAndParse(Context context) throws Exception {
    PDFBoxResourceLoader.init(context.getApplicationContext());
    String html = new String(download(PAGE, MAX_PAGE), StandardCharsets.UTF_8);
    Map<String,String> links = new LinkedHashMap<>();
    Matcher matcher = PDF.matcher(html);
    while (matcher.find()) {
      String url = new URL(new URL(PAGE), matcher.group(1).replace("&amp;","&")).toString();
      String lower = url.toLowerCase(java.util.Locale.ROOT);
      if (lower.contains("timetable_weekup") || lower.contains("timetable_weekdown") ||
          lower.contains("timetable_holiup") || lower.contains("timetable_holidown")) {
        String key = lower.contains("weekup") ? "weekday_from_kinjo" :
          lower.contains("weekdown") ? "weekday_from_nagoya" :
          lower.contains("holiup") ? "holiday_from_kinjo" : "holiday_from_nagoya";
        links.put(key,url);
      }
    }
    if (links.size() != 4) throw new IOException("あおなみ線公式ページから平日・土休日の上下4種類のPDFを確認できませんでした");

    JSONObject stations = new JSONObject(), departures = new JSONObject(), sourceUrls = new JSONObject();
    for (String station : STATIONS) {
      stations.put(station,new JSONObject().put("weekday",new JSONArray()).put("holiday",new JSONArray()));
      departures.put(station,new JSONObject());
    }
    for (String day : new String[]{"weekday","holiday"}) {
      for (String dir : new String[]{"from_kinjo","from_nagoya"}) {
        String key = day + "_" + dir;
        String url = links.get(key);
        Map<String,List<String>> rows = parsePdf(download(url,MAX_PDF));
        String origin = "from_kinjo".equals(dir) ? "金城ふ頭" : "名古屋";
        String arrivalTerminal = "from_kinjo".equals(dir) ? "名古屋" : "金城ふ頭";
        List<String> missing = new ArrayList<>();
        for (String station : STATIONS) if (!station.equals(origin) && !rows.containsKey(station)) missing.add(station);
        if (!missing.isEmpty()) throw new IOException(url + " の駅行を確認できません: " + join(missing));
        for (String station : STATIONS) {
          List<String> times = rows.get(station);
          if (times == null || times.isEmpty()) continue;
          JSONArray normalized = new JSONArray();
          for (String time : times) normalized.put(time);
          if (!station.equals(arrivalTerminal)) {
            JSONObject item = departures.getJSONObject(station).optJSONObject(dir);
            if (item == null) {
              item = new JSONObject().put("direction","from_kinjo".equals(dir)?"名古屋方面":"金城ふ頭方面")
                .put("sourceUrl",url).put("weekday",new JSONArray()).put("holiday",new JSONArray());
              departures.getJSONObject(station).put(dir,item);
            }
            item.put(day,normalized);
          }
          if (!station.equals(origin)) {
            stations.getJSONObject(station).getJSONArray(day).put(new JSONObject()
              .put("direction","from_kinjo".equals(dir)?"金城ふ頭方面から到着":"名古屋方面から到着")
              .put("time",times.get(times.size()-1)).put("sourceUrl",url));
          }
        }
        sourceUrls.put(key,url);
      }
    }
    for (String station : STATIONS) {
      int expected = ("名古屋".equals(station)||"金城ふ頭".equals(station)) ? 1 : 2;
      for (String day : new String[]{"weekday","holiday"}) {
        if (stations.getJSONObject(station).getJSONArray(day).length()!=expected)
          throw new IOException(station+"の"+day+"到着方向数が一致しません");
      }
    }
    return new JSONObject().put("ok",true).put("revision","公式サイト掲載最新版")
      .put("sourcePage",PAGE).put("stations",stations).put("departures",departures)
      .put("sourceUrls",sourceUrls).put("retrievedAt",System.currentTimeMillis());
  }

  private static Map<String,List<String>> parsePdf(byte[] bytes) throws Exception {
    Map<String,List<String>> result = new LinkedHashMap<>();
    try (PDDocument document = PDDocument.load(bytes)) {
      PDFTextStripper stripper = new PDFTextStripper() {
        @Override protected void writeString(String text, List<TextPosition> positions) throws IOException {
          // The operator prints each station's times on a single horizontal row.
          // Reconstruct each visual row from positioned glyphs to avoid relying on PDF text order.
          List<TextPosition> sorted = new ArrayList<>(positions);
          Collections.sort(sorted,Comparator.comparing(TextPosition::getYDirAdj).thenComparing(TextPosition::getXDirAdj));
          List<GlyphRow> rows = new ArrayList<>();
          for (TextPosition p : sorted) {
            String glyph = p.getUnicode();
            if (glyph == null || glyph.trim().isEmpty()) continue;
            float y=p.getYDirAdj();
            GlyphRow row=null;
            for (GlyphRow candidate:rows) if(Math.abs(candidate.y-y)<=2.2f){row=candidate;break;}
            if(row==null){row=new GlyphRow(y);rows.add(row);}
            row.glyphs.add(p);
          }
          for (GlyphRow row:rows) {
            Collections.sort(row.glyphs,Comparator.comparing(TextPosition::getXDirAdj));
            StringBuilder line=new StringBuilder();
            for(TextPosition p:row.glyphs)line.append(p.getUnicode());
            String value=line.toString().replaceAll("\\s+","");
            String station=null;
            for(String candidate:STATIONS) if(value.startsWith(candidate)){station=candidate;break;}
            if(station==null)continue;
            Matcher m=TIME.matcher(value.substring(station.length()));
            List<String> times=new ArrayList<>();
            while(m.find()){
              int hour=Integer.parseInt(m.group(1)),minute=Integer.parseInt(m.group(2));
              if(hour<=23&&minute<=59)times.add(String.format(java.util.Locale.US,"%02d:%02d",hour,minute));
            }
            if(!times.isEmpty())result.put(station,times);
          }
        }
      };
      stripper.setSortByPosition(true);
      stripper.getText(document);
    }
    return result;
  }

  private static final class GlyphRow {
    final float y;
    final List<TextPosition> glyphs=new ArrayList<>();
    GlyphRow(float y){this.y=y;}
  }

  private static byte[] download(String address,int limit) throws IOException {
    URL url=new URL(address);
    String host=url.getHost();
    if(!"www.aonamiline.co.jp".equals(host))throw new IOException("許可されていない公式取得先です");
    HttpURLConnection c=(HttpURLConnection)url.openConnection();
    c.setInstanceFollowRedirects(true);c.setConnectTimeout(15000);c.setReadTimeout(25000);
    c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android) TsubameTaxi/1.0");
    c.setRequestProperty("Accept",address.toLowerCase(java.util.Locale.ROOT).contains(".pdf")?"application/pdf,*/*":"text/html");
    try{
      int status=c.getResponseCode();
      if(status<200||status>=300)throw new IOException("あおなみ線公式サイト HTTP "+status);
      if(c.getContentLength()>limit)throw new IOException("公式時刻表が上限サイズを超えています");
      try(java.io.InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
        byte[] b=new byte[8192];int n;
        while((n=in.read(b))!=-1){if(out.size()+n>limit)throw new IOException("公式時刻表が上限サイズを超えています");out.write(b,0,n);}
        return out.toByteArray();
      }
    }finally{c.disconnect();}
  }
  private static String join(List<String> values){StringBuilder b=new StringBuilder();for(String v:values){if(b.length()>0)b.append("、");b.append(v);}return b.toString();}
}
