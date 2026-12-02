package jp.co.tsubame.taxi;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.*;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.view.*;
import android.widget.Toast;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
  private WebView web;
  private final Handler mainHandler=new Handler(Looper.getMainLooper());
  private Runnable pendingWebPause;
  private ValueCallback<Uri[]> upload;
  private static final int PICK_FILE = 42;
  private static final String BASE_URL = "file:///android_asset/www/index.html";
  private static final String RAW = "https://raw.githubusercontent.com/oyabakadesu-ai/taxi-sales-app/main/android/app/src/main/assets/www/";
  private static final String PREFS = "tsubame_auto_update";
  private static final String KEY_VERSION = "asset_version";
  private static final String KEY_HTML = "cached_html";
  private static final String KEY_JS = "cached_ocr_js";
  private static final int MAX_MANIFEST_BYTES = 64 * 1024;
  private static final int MAX_HTML_BYTES = 8 * 1024 * 1024;
  private static final int MAX_HELPER_BYTES = 1024 * 1024;

  @Override public void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().setStatusBarColor(android.graphics.Color.rgb(23,59,87));
    web = new WebView(this);
    web.setBackgroundColor(android.graphics.Color.rgb(243,246,248));
    WebSettings s=web.getSettings();
    s.setJavaScriptEnabled(true);
    web.addJavascriptInterface(new DraftBridge(), "AndroidDraftBridge");
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(true);
    s.setAllowContentAccess(true);
    s.setAllowFileAccessFromFileURLs(false);
    s.setAllowUniversalAccessFromFileURLs(false);
    web.setWebViewClient(new WebViewClient());
    web.setWebChromeClient(new WebChromeClient(){
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params){
        if(upload!=null) upload.onReceiveValue(null); upload=cb;
        Intent i=params.createIntent();
        try { startActivityForResult(i,PICK_FILE); }
        catch(Exception e){ upload=null; return false; }
        return true;
      }
    });
    setContentView(web);
    loadCachedOrBundled();
    checkForUpdates();
  }

  private void loadCachedOrBundled() {
    SharedPreferences p=getSharedPreferences(PREFS,MODE_PRIVATE);
    String html=p.getString(KEY_HTML,null);
    String js=p.getString(KEY_JS,null);
    String helperTag="<script src=\"./ocr-coordinate-map.js\"></script>";
    // キャッシュが片方だけ欠けている／不完全な場合は、壊れた画面を表示せず同梱版へ戻す。
    boolean cacheValid=html!=null && html.length()>=1000 && html.contains(helperTag)
        && js!=null && js.length()>=100;
    if(!cacheValid) {
      try { html=readAsset("www/index.html"); } catch(Exception e) { html="<h3>アプリを読み込めませんでした</h3>"; }
      try { js=readAsset("www/ocr-coordinate-map.js"); } catch(Exception ignored) { js=""; }
    }
    loadAppHtml(html,js);
  }

  private void loadAppHtml(String html,String js) {
    String helperTag="<script src=\"./ocr-coordinate-map.js\"></script>";
    String inline="<script>\n"+(js==null?"":js)+"\n</script>";
    if(html!=null && html.contains(helperTag)) html=html.replace(helperTag,inline);
    web.loadDataWithBaseURL(BASE_URL,html,"text/html","UTF-8",null);
  }

  private void checkForUpdates() {
    new Thread(() -> {
      try {
        String manifest=download(RAW+"version.json",MAX_MANIFEST_BYTES);
        org.json.JSONObject v=new org.json.JSONObject(manifest);
        String latest=v.getString("version");
        if(!latest.matches("\\d+(\\.\\d+){1,3}")) throw new IOException("更新バージョンの形式が不正です");
        SharedPreferences p=getSharedPreferences(PREFS,MODE_PRIVATE);
        String current=p.getString(KEY_VERSION,"0");
        String cachedHtml=p.getString(KEY_HTML,null);
        String cachedJs=p.getString(KEY_JS,null);
        String helperTag="<script src=\"./ocr-coordinate-map.js\"></script>";
        boolean cachedAssetsInvalid=cachedHtml==null || cachedHtml.length()<1000
            || !cachedHtml.contains(helperTag) || cachedJs==null || cachedJs.length()<100;
        if(cachedAssetsInvalid || compareVersions(latest,current)>0) {
          String html=download(RAW+"index.html",MAX_HTML_BYTES);
          String js=download(RAW+"ocr-coordinate-map.js",MAX_HELPER_BYTES);
          if(html==null || html.length()<1000 || !html.contains(helperTag) ||
             js==null || js.length()<100) throw new IOException("更新ファイルが不完全です");
          boolean saved=p.edit().putString(KEY_HTML,html).putString(KEY_JS,js)
              .putString(KEY_VERSION,latest).commit();
          if(!saved) throw new IOException("更新データを端末に保存できませんでした");
          // 使用中の画面を即時再読込すると未保存の入力が失われる可能性がある。
          // 更新データは安全に保存し、次回起動時に読み込む。
          runOnUiThread(() -> Toast.makeText(this,
              "更新データを保存しました。次回起動時に最新版が反映されます",
              Toast.LENGTH_LONG).show());
        }
      } catch(Exception e) {
        android.util.Log.w("TsubameUpdater","更新確認に失敗。現在の版で起動します",e);
      }
    }).start();
  }

  private String download(String address,int maxBytes) throws IOException {
    HttpURLConnection c=(HttpURLConnection)new URL(address).openConnection();
    c.setConnectTimeout(7000);
    c.setReadTimeout(12000);
    c.setRequestProperty("Cache-Control","no-cache");
    c.setRequestProperty("User-Agent","TsubameTaxiAndroid");
    try {
      int declared=c.getContentLength();
      if(declared>maxBytes) throw new IOException("更新ファイルが上限サイズを超えています");
      try(InputStream in=c.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
        byte[] buf=new byte[8192]; int n; int total=0;
        while((n=in.read(buf))!=-1) {
          total+=n;
          if(total>maxBytes) throw new IOException("更新ファイルが上限サイズを超えています");
          out.write(buf,0,n);
        }
        return out.toString("UTF-8");
      }
    } finally { c.disconnect(); }
  }

  private String readAsset(String path) throws IOException {
    try(InputStream in=getAssets().open(path); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
      byte[] buf=new byte[8192]; int n;
      while((n=in.read(buf))!=-1) out.write(buf,0,n);
      return out.toString("UTF-8");
    }
  }

  private int compareVersions(String a,String b) {
    String[] x=a.split("\\."), y=b.split("\\.");
    for(int i=0;i<Math.max(x.length,y.length);i++) {
      int n=i<x.length?parsePart(x[i]):0, m=i<y.length?parsePart(y[i]):0;
      if(n!=m)return n>m?1:-1;
    }
    return 0;
  }
  private int parsePart(String s) { try{return Integer.parseInt(s.replaceAll("[^0-9].*$",""));}catch(Exception e){return 0;} }

  @Override protected void onActivityResult(int req,int result,Intent data){
    super.onActivityResult(req,result,data);
    if(req==PICK_FILE && upload!=null){
      Uri[] r=WebChromeClient.FileChooserParams.parseResult(result,data);
      upload.onReceiveValue(r); upload=null;
    }
  }
  // アプリがバックグラウンドへ移る直前に、未保存の入力とOCR結果をWebView側へ同期保存する。
  // JavaScript側のpagehideだけに依存せず、AndroidのActivityライフサイクルからも保護する。
  // JavaScriptの非同期保存完了通知を受けてからWebViewを一時停止する。
  private class DraftBridge {
    @JavascriptInterface public void onDraftsFlushed(){
      runOnUiThread(() -> {
        if(pendingWebPause!=null){
          mainHandler.removeCallbacks(pendingWebPause);
          Runnable pause=pendingWebPause;
          pendingWebPause=null;
          pause.run();
        }
      });
    }
  }

  @Override protected void onPause(){
    if(web!=null){
      // 保存完了通知が届かない場合も、最大2.5秒でWebViewを停止する。
      pendingWebPause=()->{ if(web!=null)web.onPause(); };
      mainHandler.postDelayed(pendingWebPause,2500);
      web.evaluateJavascript("(async function(){try{if(typeof flushDraftsForAndroid==='function')await flushDraftsForAndroid();else{if(typeof saveEntryDraft==='function')saveEntryDraft();if(typeof saveOcrDraft==='function')saveOcrDraft();}}catch(e){}finally{try{if(window.AndroidDraftBridge)AndroidDraftBridge.onDraftsFlushed();}catch(e){}}})();",null);
    }
    super.onPause();
  }

  @Override protected void onResume(){
    super.onResume();
    if(pendingWebPause!=null){
      mainHandler.removeCallbacks(pendingWebPause);
      pendingWebPause=null;
    }
    if(web!=null)web.onResume();
  }

  @Override public void onBackPressed(){
    if(web!=null && web.canGoBack()) web.goBack(); else super.onBackPressed();
  }
}