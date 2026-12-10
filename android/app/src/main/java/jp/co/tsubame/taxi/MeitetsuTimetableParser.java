package jp.co.tsubame.taxi;

import android.content.Context;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONObject;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Downloads Meitetsu's public route timetable PDFs and extracts station departure rows
 * locally on the Android device. No timetable payload is bundled in the APK.
 */
final class MeitetsuTimetableParser {
  private static final String ROOT = "https://www.meitetsu.co.jp/train/timetable/";
  private static final int MAX_INDEX_BYTES = 2 * 1024 * 1024;
  private static final int MAX_PDF_BYTES = 24 * 1024 * 1024;
  private static final Pattern PDF_LINK = Pattern.compile("(?i)href\\s*=\\s*['\"]([^'\"]+\\.pdf(?:\\?[^'\"]*)?)['\"]");
  private static final Pattern REVISION_FILE = Pattern.compile("(?:kai_)?(\\d{8})_.*_([WH])([12])(?:_\\d+)?\\.pdf$", Pattern.CASE_INSENSITIVE);
  private static final Pattern TIME = Pattern.compile("(?<!\\d)(?:([0-2]?\\d)[:：]([0-5]\\d)|([0-2]?\\d)([0-5]\\d))(?!\\d)");

  private MeitetsuTimetableParser() {}

  static JSONObject fetchAndParse(Context context, JSONArray stationNames) throws Exception {
    PDFBoxResourceLoader.init(context.getApplicationContext());
    List<String> stations = new ArrayList<>();
    for (int i = 0; i < stationNames.length(); i++) {
      String name = stationNames.optString(i, "").trim();
      if (!name.isEmpty()) stations.add(name);
    }
    if (stations.isEmpty()) throw new IOException("営業圏内の名鉄駅一覧が空です");

    byte[] index = download(ROOT, MAX_INDEX_BYTES);
    String html = new String(index, StandardCharsets.UTF_8);
    Matcher links = PDF_LINK.matcher(html);
    Set<String> pdfUrls = new LinkedHashSet<>();
    while (links.find()) {
      String absolute = new URL(new URL(ROOT), links.group(1)).toString();
      String file = absolute.substring(absolute.lastIndexOf('/') + 1).split("[?#]", 2)[0];
      if (REVISION_FILE.matcher(file).matches()) pdfUrls.add(absolute);
    }
    if (pdfUrls.size() < 10) throw new IOException("公式時刻表PDFのリンク数が不足しています: " + pdfUrls.size());

    JSONObject departures = new JSONObject();
    int parsedPdfs = 0;
    for (String pdfUrl : pdfUrls) {
      String file = pdfUrl.substring(pdfUrl.lastIndexOf('/') + 1).split("[?#]", 2)[0];
      Matcher fileMeta = REVISION_FILE.matcher(file);
      if (!fileMeta.matches()) continue;
      String day = "W".equalsIgnoreCase(fileMeta.group(2)) ? "weekday" : "holiday";
      String routeCode = file.replaceFirst("^(kai_)?\\d{8}_", "").split("_", 2)[0];
      String side = fileMeta.group(3);
      byte[] bytes;
      try { bytes = download(pdfUrl, MAX_PDF_BYTES); }
      catch (Exception e) { Log.w("MeitetsuParser", "PDF download failed: " + file, e); continue; }

      try (PDDocument document = PDDocument.load(bytes)) {
        String titleText = extractText(document);
        String origin = routeOrigin(titleText, routeCode, side);
        String destination = routeDestination(titleText);
        StationRows rows = extractStationRows(document, stations);
        for (String station : stations) {
          List<String> times = rows.times.get(station);
          if (times == null || times.isEmpty()) continue;
          JSONObject stationItem = departures.optJSONObject(station);
          if (stationItem == null) { stationItem = new JSONObject(); departures.put(station, stationItem); }
          JSONArray dayRows = stationItem.optJSONArray(day);
          if (dayRows == null) { dayRows = new JSONArray(); stationItem.put(day, dayRows); }
          JSONObject row = new JSONObject();
          row.put("direction", (destination.isEmpty() ? "方面未確認" : destination + "方面"));
          row.put("arrivalDirection", (origin.isEmpty() ? "方面未確認" : origin + "方面から到着"));
          row.put("times", new JSONArray(times));
          row.put("sourceUrl", pdfUrl);
          row.put("routeCode", routeCode);
          row.put("side", side);
          dayRows.put(row);
        }
        parsedPdfs++;
      } catch (Exception e) {
        Log.w("MeitetsuParser", "PDF parse failed: " + file, e);
      }
    }

    if (parsedPdfs < 10) throw new IOException("解析できた公式PDFが不足しています: " + parsedPdfs);
    List<String> missing = new ArrayList<>();
    for (String station : stations) {
      JSONObject item = departures.optJSONObject(station);
      if (item == null || item.optJSONArray("weekday") == null || item.optJSONArray("holiday") == null) missing.add(station);
    }
    if (!missing.isEmpty()) throw new IOException("平日・土休日の時刻表が揃わない駅があります: " + join(missing));

    JSONObject result = new JSONObject();
    result.put("_departures", departures);
    result.put("sourcePage", ROOT);
    result.put("revision", "公式サイト掲載PDF");
    result.put("retrievedAt", System.currentTimeMillis());
    result.put("stationCount", stations.size());
    result.put("pdfCount", parsedPdfs);
    return result;
  }

  private static byte[] download(String address, int limit) throws IOException {
    URL url = new URL(address);
    if (!"www.meitetsu.co.jp".equals(url.getHost())) throw new IOException("許可されていない時刻表取得先です");
    HttpURLConnection connection = (HttpURLConnection) url.openConnection();
    connection.setInstanceFollowRedirects(true);
    connection.setConnectTimeout(15000);
    connection.setReadTimeout(25000);
    connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) TsubameTaxi/1.0");
    connection.setRequestProperty("Accept", address.endsWith(".pdf") ? "application/pdf,*/*" : "text/html");
    try {
      int status = connection.getResponseCode();
      if (status < 200 || status >= 300) throw new IOException("名鉄公式サイト HTTP " + status);
      int declared = connection.getContentLength();
      if (declared > limit) throw new IOException("時刻表ファイルが上限サイズを超えています");
      try (java.io.InputStream in = connection.getInputStream();
           ByteArrayOutputStream out = new ByteArrayOutputStream()) {
        byte[] buffer = new byte[8192];
        int count, total = 0;
        while ((count = in.read(buffer)) != -1) {
          total += count;
          if (total > limit) throw new IOException("時刻表ファイルが上限サイズを超えています");
          out.write(buffer, 0, count);
        }
        return out.toByteArray();
      }
    } finally { connection.disconnect(); }
  }

  private static String extractText(PDDocument document) throws IOException {
    PDFTextStripper stripper = new PDFTextStripper();
    stripper.setSortByPosition(true);
    return stripper.getText(document);
  }

  private static final class StationRows {
    final Map<String, List<String>> times = new LinkedHashMap<>();
  }

  private static StationRows extractStationRows(PDDocument document, List<String> stations) throws IOException {
    StationRows result = new StationRows();
    for (String station : stations) result.times.put(station, new ArrayList<String>());
    PDFTextStripper stripper = new PDFTextStripper() {
      @Override protected void writeString(String text, List<TextPosition> positions) throws IOException {
        String normalized = normalize(text);
        if (normalized.isEmpty()) return;
        String matched = null;
        for (String station : stations) {
          String key = normalize(station);
          if (normalized.contains(key)) { matched = station; break; }
        }
        if (matched == null) return;
        // A pure arrival row is not a departure. A row without 着/発 is retained
        // because some official PDF revisions print one combined station row.
        if (normalized.contains("着") && !normalized.contains("発")) return;
        List<String> values = result.times.get(matched);
        Matcher matcher = TIME.matcher(text);
        while (matcher.find()) {
          int hour = Integer.parseInt(matcher.group(1) != null ? matcher.group(1) : matcher.group(3));
          int minute = Integer.parseInt(matcher.group(2) != null ? matcher.group(2) : matcher.group(4));
          if (hour <= 23 && minute <= 59) {
            String value = String.format(Locale.US, "%02d:%02d", hour, minute);
            if (!values.contains(value)) values.add(value);
          }
        }
      }
    };
    stripper.setSortByPosition(true);
    stripper.getText(document);
    for (List<String> values : result.times.values()) Collections.sort(values);
    return result;
  }

  private static String routeOrigin(String text, String routeCode, String side) {
    if ("IY".equals(routeCode)) return "1".equals(side) ? "名鉄名古屋" : "名鉄岐阜";
    if ("BS".equals(routeCode)) return "1".equals(side) ? "名鉄一宮" : "津島";
    Matcher m = Pattern.compile("（([^）]*→[^）]*)）").matcher(text);
    if (m.find()) {
      String[] parts = m.group(1).split("→");
      if (parts.length > 0) {
        String origin = parts[0].trim();
        return "神宮前".equals(origin) ? "名鉄名古屋" : origin;
      }
    }
    return "";
  }

  private static String routeDestination(String text) {
    Matcher m = Pattern.compile("（([^）]*→[^）]*)）").matcher(text);
    if (m.find()) {
      String[] parts = m.group(1).split("→");
      if (parts.length > 1) return parts[parts.length - 1].trim();
    }
    return "";
  }

  private static String normalize(String value) {
    return (value == null ? "" : value).replaceAll("[\\s　・･]", "").replace("ヶ", "ケ");
  }

  private static String join(List<String> values) {
    StringBuilder out = new StringBuilder();
    for (String value : values) { if (out.length() > 0) out.append("、"); out.append(value); }
    return out.toString();
  }
}
