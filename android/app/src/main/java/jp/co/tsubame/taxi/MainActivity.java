package jp.co.tsubame.taxi;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Environment;
import android.content.pm.PackageInfo;
import androidx.core.content.FileProvider;
import android.webkit.*;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.content.ClipData;
import java.util.ArrayList;
import android.view.*;
import android.widget.Toast;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
  private WebView web;
  private boolean webPageReady=false;
  private String pendingChatGPTResult;
  private final Handler mainHandler=new Handler(Looper.getMainLooper());
  // Per-request trace is thread-local because venue and detail pages are fetched concurrently.
  private final ThreadLocal<org.json.JSONObject> activeVenueFetchDiagnostic=new ThreadLocal<>();
  private interface VenueFetchOperation { String run() throws IOException; }

  private Runnable pendingWebPause;
  private ValueCallback<Uri[]> upload;
  private PermissionRequest pendingCameraPermission;
  private static final int CAMERA_PERMISSION_REQUEST = 73;
  private static final int LOCATION_PERMISSION_REQUEST = 74;
  private boolean activityResumed=false;
  private boolean locationFeatureEnabled=false;
  private LocationManager locationManager;
  private LocationListener activeLocationListener;
  private Runnable locationTimeoutRunnable;
  private static final int PICK_FILE = 42;
  private static final int CREATE_BACKUP_FILE = 43;
  private static final int PICK_CLOUD_FOLDER = 44;
  private static final String KEY_CLOUD_FOLDER_URI = "cloud_backup_tree_uri";
  private String pendingBackupJson;
  private String pendingBackupName;
  private static final String BASE_URL = "file:///android_asset/www/index.html";
  private File pendingUpdateApk;
  private boolean updateFailureDialogShown=false;
  private android.app.ProgressDialog updateProgressDialog;
  private static final String PREFS = "tsubame_auto_update";
  private static final String KEY_VERSION = "asset_version";
  private static final String KEY_HTML = "cached_html";
  private static final String KEY_JS = "cached_ocr_js";
  private static final String KEY_HTML_SHA256 = "cached_html_sha256";
  private static final String KEY_JS_SHA256 = "cached_ocr_js_sha256";
  private static final String KEY_LAST_UPDATE_ERROR = "last_update_error";
  private static final int MAX_MANIFEST_BYTES = 64 * 1024;
  // APK includes native OCR/image-processing libraries; allow room for the full standalone package.
  private static final int MAX_APK_DOWNLOAD_BYTES = 256 * 1024 * 1024;

  @Override public void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().setStatusBarColor(android.graphics.Color.rgb(23,59,87));
    web = new WebView(this);
    web.setBackgroundColor(android.graphics.Color.rgb(243,246,248));
    WebSettings s=web.getSettings();
    s.setJavaScriptEnabled(true);
    web.addJavascriptInterface(new DraftBridge(), "AndroidDraftBridge");
    web.addJavascriptInterface(new ShareBridge(), "AndroidShareBridge");
    web.addJavascriptInterface(new BackupBridge(), "AndroidBackupBridge");
    web.addJavascriptInterface(new CloudBackupBridge(), "AndroidCloudBackupBridge");
    web.addJavascriptInterface(new JapaneseOcrBridge(), "AndroidJapaneseOcrBridge");
    web.addJavascriptInterface(new DocumentAnalysisBridge(), "AndroidDocumentAnalysisBridge");
    web.addJavascriptInterface(new LocationBridge(), "AndroidLocationBridge");
    web.addJavascriptInterface(new VenueEventsBridge(), "AndroidVenueEventsBridge");
    web.addJavascriptInterface(new SubwayOfficialBridge(), "AndroidSubwayOfficialBridge");
    web.addJavascriptInterface(new RailDisruptionBridge(), "AndroidRailDisruptionBridge");
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(true);
    s.setAllowContentAccess(true);
    s.setAllowFileAccessFromFileURLs(false);
    s.setAllowUniversalAccessFromFileURLs(false);
    web.setWebViewClient(new WebViewClient(){
      @Override public void onPageFinished(WebView view,String url){
        super.onPageFinished(view,url);
        webPageReady=true;
        deliverPendingChatGPTResult();
      }
    });
    web.setWebChromeClient(new WebChromeClient(){
      @Override public void onPermissionRequest(PermissionRequest request){
        runOnUiThread(() -> {
          boolean asksCamera=false;
          for(String resource:request.getResources()) if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) asksCamera=true;
          if(!asksCamera){request.deny();return;}
          if(android.os.Build.VERSION.SDK_INT<23 || checkSelfPermission(android.Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED){
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
          }else{
            if(pendingCameraPermission!=null)pendingCameraPermission.deny();
            pendingCameraPermission=request;
            requestPermissions(new String[]{android.Manifest.permission.CAMERA},CAMERA_PERMISSION_REQUEST);
          }
        });
      }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params){
        if(upload!=null) upload.onReceiveValue(null); upload=cb;
        Intent i;
        if(params.getMode()==WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE){
          // 一部端末のWebView標準Chooserは複数選択指定を無視するため、
          // ACTION_OPEN_DOCUMENTを明示してClipDataで複数URIを受け取る。
          i=new Intent(Intent.ACTION_OPEN_DOCUMENT);
          i.addCategory(Intent.CATEGORY_OPENABLE);
          i.setType("*/*");
          i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
          i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","application/pdf","text/csv","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/plain","application/json"});
        }else{
          i=params.createIntent();
        }
        try { startActivityForResult(i,PICK_FILE); }
        catch(Exception e){ upload=null; return false; }
        return true;
      }
    });
    setContentView(web);
    loadBundledAssets();
    handleIncomingShare(getIntent());
    checkForUpdates();
  }

  private void handleIncomingShare(Intent intent){
    if(intent==null || !(Intent.ACTION_SEND.equals(intent.getAction()) || "android.intent.action.PROCESS_TEXT".equals(intent.getAction()))) return;
    String incoming=null;
    try{
      CharSequence text=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
      if(text!=null) incoming=text.toString();
      if((incoming==null || incoming.trim().isEmpty()) && intent.hasExtra(Intent.EXTRA_PROCESS_TEXT)){
        CharSequence selected=intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        if(selected!=null) incoming=selected.toString();
      }
    }catch(Exception ignored){}
    if(incoming==null || incoming.trim().isEmpty()) return;
    if(incoming.length()>2*1024*1024){
      showUpdateStatus("ChatGPTの回答が大きすぎます。2MB以内のJSON結果を共有してください");
      return;
    }
    pendingChatGPTResult=incoming;
    deliverPendingChatGPTResult();
  }

  private void deliverPendingChatGPTResult(){
    if(!webPageReady || web==null || pendingChatGPTResult==null) return;
    final String payload=pendingChatGPTResult;
    pendingChatGPTResult=null;
    String script="if(typeof window.receiveChatGPTResult==='function'){window.receiveChatGPTResult("+org.json.JSONObject.quote(payload)+");}";
    web.post(() -> web.evaluateJavascript(script,null));
  }

  @Override protected void onNewIntent(Intent intent){
    super.onNewIntent(intent);
    setIntent(intent);
    handleIncomingShare(intent);
  }

  

  

  private void loadBundledAssets() {
    SharedPreferences p=getSharedPreferences(PREFS,MODE_PRIVATE);
    boolean cleared=p.edit()
        .remove(KEY_VERSION)
        .remove(KEY_HTML)
        .remove(KEY_JS)
        .remove(KEY_HTML_SHA256)
        .remove(KEY_JS_SHA256)
        .commit();
    if(!cleared) android.util.Log.w("TsubameUpdater","旧画面キャッシュの整理に失敗しました。APK内の画面を読み込みます");
    web.loadUrl(BASE_URL);
  }

  private void showUpdateStatus(String message) {
    runOnUiThread(() -> {
      if(!isFinishing()) Toast.makeText(this,message,Toast.LENGTH_LONG).show();
    });
  }

  private void checkForUpdates() {
    new Thread(() -> {
      try {
        checkForApkUpdate();
      } catch(Exception e) {
        android.util.Log.w("TsubameUpdater","APK更新の確認ができませんでした。現在のアプリで起動を続けます",e);
        showUpdateStatus("更新を確認できませんでした。現在のアプリはそのまま使えます");
      }
    }).start();
  }


  // APK本体もGitHub Releasesから取得する。最終インストールはAndroidの確認が必要。
  private void checkForApkUpdate() throws Exception {
    String releaseJson=download("https://api.github.com/repos/oyabakadesu-ai/taxi-sales-app/releases/latest",
        MAX_MANIFEST_BYTES);
    org.json.JSONObject release=new org.json.JSONObject(releaseJson);
    if(release.optBoolean("draft",false) || release.optBoolean("prerelease",false))
      throw new IOException("公開済みの正式リリースが見つかりません");
    String tag=release.optString("tag_name","");
    String latestVersion=tag.startsWith("v")?tag.substring(1):tag;
    if(!latestVersion.matches("\\d+(\\.\\d+){1,3}"))
      throw new IOException("公開リリースのバージョン表記が不正です");

    String apkUrl=null;
    org.json.JSONArray assets=release.optJSONArray("assets");
    if(assets!=null) {
      for(int i=0;i<assets.length();i++) {
        org.json.JSONObject asset=assets.optJSONObject(i);
        if(asset!=null && "tsubame-taxi.apk".equals(asset.optString("name"))) {
          String url=asset.optString("browser_download_url","");
          if(url.startsWith("https://")) apkUrl=url;
          break;
        }
      }
    }
    if(apkUrl==null) {
      showUpdateStatus("更新APKはまだ公開されていません。現在のアプリで利用できます");
      return;
    }

    String installedVersion=getPackageManager().getPackageInfo(getPackageName(),0).versionName;
    android.util.Log.i("TsubameUpdater",
        "更新比較: installed="+installedVersion+", latest="+latestVersion+", apk="+apkUrl);
    if(compareVersions(latestVersion,installedVersion)<=0) {
      showUpdateStatus("アプリは最新版です（端末 "+installedVersion+"／配布 "+latestVersion+"）");
      return;
    }
    showUpdateStatus("新しい版 "+latestVersion+" を取得しています…");
    File dir=getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
    if(dir==null) throw new IOException("更新ファイルの保存先がありません");
    if(!dir.exists() && !dir.mkdirs()) throw new IOException("更新フォルダを作成できません");
    File apk=new File(dir,"tsubame-update.apk");
    showApkDownloadProgress(latestVersion);
    downloadToFile(apkUrl,apk,MAX_APK_DOWNLOAD_BYTES);
    // Android 9+でも一部端末ではアーカイブAPKのSigningInfoがnullになるため、
    // 新旧両方の署名情報を要求し、下の検証処理で安全にフォールバックする。
    int signatureFlags=PackageManager.GET_SIGNATURES;
    if(android.os.Build.VERSION.SDK_INT>=28)
      signatureFlags|=PackageManager.GET_SIGNING_CERTIFICATES;
    PackageInfo info=getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),signatureFlags);
    if(info==null) {
      apk.delete();
      throw new IOException("取得したファイルをAndroidがAPKとして解析できませんでした。ダウンロード内容が破損している可能性があります");
    }
    if(!getPackageName().equals(info.packageName)) {
      apk.delete();
      throw new IOException("更新APKのアプリIDが一致しません。期待値="+getPackageName()+"、取得値="+info.packageName);
    }
    if(info.versionName==null || compareVersions(latestVersion,info.versionName)!=0) {
      apk.delete();
      throw new IOException("更新APKのバージョン名が一致しません。期待値="+latestVersion+"、取得値="+info.versionName);
    }
    // Android installer rejects an APK whose internal versionCode is not newer.
    // Check it here so the user receives a useful explanation instead of the
    // generic system message 「アプリはインストールされていません」.
    PackageInfo installedPackage=getPackageManager().getPackageInfo(getPackageName(),0);
    long installedVersionCode=android.os.Build.VERSION.SDK_INT>=28
        ?installedPackage.getLongVersionCode():(long)installedPackage.versionCode;
    long updateVersionCode=android.os.Build.VERSION.SDK_INT>=28
        ?info.getLongVersionCode():(long)info.versionCode;
    if(updateVersionCode<=installedVersionCode) {
      apk.delete();
      throw new IOException("更新APKの内部バージョンコードが現在のアプリ以下のため、Androidが更新を受け付けません。"+
          " 端末="+installedPackage.versionName+" (code "+installedVersionCode+")、"+
          " 更新APK="+info.versionName+" (code "+updateVersionCode+")。"+
          " データ保護のためインストールを中止しました。");
    }
    try {
      verifyUpdateApkSignature(info,signatureFlags);
    } catch(Exception signatureError) {
      apk.delete();
      throw new IOException("更新APKの署名が現在インストールされているアプリと一致しません。安全のためインストールを中止しました。"+
          (signatureError.getMessage()==null?"":" 詳細: "+signatureError.getMessage()),signatureError);
    }
    dismissUpdateProgress();
    final String resolvedVersion=latestVersion;
    runOnUiThread(() -> {
      Toast.makeText(this,"更新版 "+resolvedVersion+" を取得しました",Toast.LENGTH_LONG).show();
      promptInstallUpdate(apk,resolvedVersion);
    });
  }

  // APKは毎回先頭から取得する。古い版や別URLの .part を再利用すると、
  // Range応答の不整合で異なるAPK断片が結合され、PackageManagerの検証に失敗するため。
  // 失敗時も一時ファイルを破棄し、次の試行は必ず新しいファイルから開始する。
  private void downloadToFile(String address,File target,int maxBytes) throws IOException {
    File temp=new File(target.getParentFile(),target.getName()+".part");
    if(temp.exists() && !temp.delete())
      throw new IOException("前回の不完全な更新ファイルを削除できません");
    IOException lastError=null;
    for(int attempt=0;attempt<=3;attempt++) {
      HttpURLConnection c=null;
      try {
        if(temp.exists() && !temp.delete())
          throw new IOException("不完全な更新ファイルを削除できません");
        c=(HttpURLConnection)new URL(address).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(15000);
        c.setReadTimeout(45000);
        c.setRequestProperty("Cache-Control","no-cache");
        c.setRequestProperty("Accept-Encoding","identity");
        c.setRequestProperty("User-Agent","TsubameTaxiAndroid");

        int response=c.getResponseCode();
        if(response!=HttpURLConnection.HTTP_OK)
          throw new IOException("ダウンロード先の応答エラー (HTTP "+response+")");

        long declared=c.getContentLength();
        if(declared>maxBytes) throw new IOException("APKが上限サイズを超えています");
        long expectedTotal=declared>=0?declared:-1L;
        long total=0L;
        int lastPercent=-1;
        updateApkDownloadProgress(expectedTotal>0?0:-1);
        try(InputStream in=c.getInputStream();
            FileOutputStream out=new FileOutputStream(temp,false)) {
          byte[] buf=new byte[16384];
          int n;
          while((n=in.read(buf))!=-1) {
            total+=n;
            if(total>maxBytes) throw new IOException("APKが上限サイズを超えています");
            out.write(buf,0,n);
            if(expectedTotal>0) {
              int percent=(int)Math.min(99L,total*100L/expectedTotal);
              if(percent!=lastPercent) { lastPercent=percent; updateApkDownloadProgress(percent); }
            }
          }
          out.getFD().sync();
        }
        if(total==0) throw new IOException("APKが空でした。通信状態を確認してください");
        if(expectedTotal>0 && total!=expectedTotal)
          throw new java.io.EOFException("APKの受信が途中で終了しました ("+total+"/"+expectedTotal+" bytes)");
        if(temp.length()!=total) throw new IOException("一時ファイルのサイズが一致しません");
        if(target.exists() && !target.delete()) throw new IOException("古い更新ファイルを置き換えられません");
        if(!temp.renameTo(target)) {
          try(InputStream in=new FileInputStream(temp); FileOutputStream out=new FileOutputStream(target,false)) {
            byte[] buf=new byte[16384]; int n;
            while((n=in.read(buf))!=-1) out.write(buf,0,n);
            out.getFD().sync();
          }
          if(!temp.delete()) throw new IOException("一時更新ファイルを削除できません");
        }
        updateApkDownloadProgress(100);
        return;
      } catch(Exception e) {
        lastError=e instanceof IOException?(IOException)e:new IOException("APKを取得できませんでした",e);
        if(temp.exists() && !temp.delete())
          android.util.Log.e("TsubameUpdater","失敗した一時APKを削除できませんでした: "+temp.getAbsolutePath());
        android.util.Log.w("TsubameUpdater",
            "APKダウンロード失敗。先頭から再試行 "+attempt+"/3、受信済み="+(temp.exists()?temp.length():0),e);
        if(attempt>=3) break;
        try { Thread.sleep(1000L*(attempt+1)); }
        catch(InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          throw new IOException("APKのダウンロードが中断されました",interrupted);
        }
      } finally {
        if(c!=null) c.disconnect();
      }
    }
    throw new IOException("APKの取得に3回再試行しましたが完了しませんでした。通信状態を確認して再度お試しください。"+
        (lastError==null?"":" ("+lastError.getMessage()+")"),lastError);
  }

  private void showApkDownloadProgress(String version) {
    runOnUiThread(() -> {
      if(isFinishing()) return;
      if(updateProgressDialog!=null && updateProgressDialog.isShowing()) return;
      updateProgressDialog=new android.app.ProgressDialog(this);
      updateProgressDialog.setTitle("アプリの更新");
      updateProgressDialog.setMessage("バージョン "+version+" をダウンロードしています…");
      updateProgressDialog.setProgressStyle(android.app.ProgressDialog.STYLE_HORIZONTAL);
      updateProgressDialog.setMax(100);
      updateProgressDialog.setProgress(0);
      updateProgressDialog.setCancelable(false);
      updateProgressDialog.show();
    });
  }

  private void updateApkDownloadProgress(int percent) {
    runOnUiThread(() -> {
      if(updateProgressDialog!=null && updateProgressDialog.isShowing()) {
        if(percent<0) updateProgressDialog.setIndeterminate(true);
        else {
          updateProgressDialog.setIndeterminate(false);
          updateProgressDialog.setProgress(percent);
        }
      }
    });
  }

  private void dismissUpdateProgress() {
    runOnUiThread(() -> {
      if(updateProgressDialog!=null) {
        if(updateProgressDialog.isShowing()) updateProgressDialog.dismiss();
        updateProgressDialog=null;
      }
    });
  }

  private void showUpdateFailure(String message) {
    updateFailureDialogShown=true;
    dismissUpdateProgress();
    runOnUiThread(() -> {
      if(isFinishing()) return;
      android.app.AlertDialog dialog=new android.app.AlertDialog.Builder(this)
        .setTitle("アプリの自動更新に失敗しました")
        .setMessage(message+"\n\nこの画面は「閉じる」を押すまで消えません。内容をコピーして問い合わせることもできます。")
        .setNeutralButton("内容をコピー",(d,w)->{
          android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
          if(clipboard!=null) clipboard.setPrimaryClip(ClipData.newPlainText("更新エラー",message));
          Toast.makeText(this,"エラー内容をコピーしました",Toast.LENGTH_SHORT).show();
        })
        .setPositiveButton("閉じる",(d,w)->{getSharedPreferences(PREFS,MODE_PRIVATE).edit().remove(KEY_LAST_UPDATE_ERROR).apply();updateFailureDialogShown=false;})
        .create();
      dialog.setCancelable(false);
      dialog.setCanceledOnTouchOutside(false);
      dialog.show();
    });
  }

  // 既存アプリと更新APKの署名証明書を比較する。異なる署名のAPKで既存データを危険にさらさない。
  private void verifyUpdateApkSignature(PackageInfo archive,int flags) throws Exception {
    PackageInfo installed=getPackageManager().getPackageInfo(getPackageName(),flags);
    if(android.os.Build.VERSION.SDK_INT>=28 &&
       installed.signingInfo!=null && archive.signingInfo!=null) {
      android.content.pm.SigningInfo current=installed.signingInfo;
      android.content.pm.SigningInfo update=archive.signingInfo;
      if(current.hasMultipleSigners() || update.hasMultipleSigners()) {
        if(!current.hasMultipleSigners() || !update.hasMultipleSigners() ||
           !signatureDigestSet(current.getApkContentsSigners()).equals(signatureDigestSet(update.getApkContentsSigners()))) {
          throw new SecurityException("複数署名の証明書が一致しません");
        }
      } else {
        android.content.pm.Signature[] installedSigners=current.getApkContentsSigners();
        android.content.pm.Signature[] updateHistory=update.getSigningCertificateHistory();
        if(installedSigners==null || installedSigners.length!=1 || updateHistory==null)
          throw new SecurityException("署名証明書の履歴を確認できません");
        String installedDigest=signatureDigest(installedSigners[0]);
        boolean found=false;
        for(android.content.pm.Signature candidate:updateHistory) {
          if(installedDigest.equals(signatureDigest(candidate))) { found=true; break; }
        }
        if(!found) throw new SecurityException("現在の署名証明書が更新APKの署名履歴にありません");
      }
      return;
    }

    // SigningInfoが取得できないAndroid実装向けの安全な互換経路。
    // GET_SIGNATURESも同時に要求済み。両方の証明書集合が完全一致しない限り拒否する。
    android.content.pm.Signature[] current=installed.signatures;
    android.content.pm.Signature[] update=archive.signatures;
    if(current==null || current.length==0 || update==null || update.length==0)
      throw new SecurityException("新旧いずれの方式でも署名証明書を読み取れません");
    if(!signatureDigestSet(current).equals(signatureDigestSet(update)))
      throw new SecurityException("署名証明書が一致しません");
  }

  private java.util.Set<String> signatureDigestSet(android.content.pm.Signature[] signatures) throws Exception {
    java.util.Set<String> result=new java.util.TreeSet<>();
    if(signatures==null) return result;
    for(android.content.pm.Signature signature:signatures) result.add(signatureDigest(signature));
    return result;
  }

  private String signatureDigest(android.content.pm.Signature signature) throws Exception {
    byte[] digest=java.security.MessageDigest.getInstance("SHA-256").digest(signature.toByteArray());
    StringBuilder hex=new StringBuilder();
    for(byte b:digest) hex.append(String.format(java.util.Locale.US,"%02X",b&0xff));
    return hex.toString();
  }


  private void promptInstallUpdate(File apk,String latestVersion) {
    if(isFinishing() || !apk.exists()) return;
    if(android.os.Build.VERSION.SDK_INT>=26 && !getPackageManager().canRequestPackageInstalls()) {
      pendingUpdateApk=apk;
      new android.app.AlertDialog.Builder(this)
        .setTitle("アプリの更新")
        .setMessage("新しいバージョン "+latestVersion+" を取得しました。次の画面で、このアプリからのインストールを許可してください。")
        .setNegativeButton("あとで", (d,w)->{})
        .setPositiveButton("設定を開く", (d,w)->{
          Intent i=new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
              Uri.parse("package:"+getPackageName()));
          startActivity(i);
        }).show();
      return;
    }
    new android.app.AlertDialog.Builder(this)
      .setTitle("アプリの更新")
      .setMessage("新しいバージョン "+latestVersion+" を取得しました。Androidのインストール結果を確認しながら更新します。")
      .setNegativeButton("あとで", (d,w)->{})
      .setPositiveButton("インストール", (d,w)->{
        try {
          installUpdateWithResult(apk);
        } catch(Exception e) {
          String detail="インストーラーの開始に失敗しました: "+e.getClass().getSimpleName()+
              (e.getMessage()==null?"":" / "+e.getMessage());
          getSharedPreferences(PREFS,MODE_PRIVATE).edit().putString(KEY_LAST_UPDATE_ERROR,detail).commit();
          showUpdateFailure(detail);
        }
      }).show();
  }

  // PackageInstallerの結果をBroadcastReceiverで受け取り、失敗理由を具体的に表示する。
  private void installUpdateWithResult(File apk) throws Exception {
    android.content.pm.PackageInstaller installer=getPackageManager().getPackageInstaller();
    android.content.pm.PackageInstaller.SessionParams params=
        new android.content.pm.PackageInstaller.SessionParams(
            android.content.pm.PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    params.setAppPackageName(getPackageName());
    params.setSize(apk.length());
    int sessionId=installer.createSession(params);
    android.content.pm.PackageInstaller.Session session=null;
    try {
      session=installer.openSession(sessionId);
      try(InputStream in=new FileInputStream(apk);
          OutputStream out=session.openWrite("base.apk",0,apk.length())) {
        byte[] buffer=new byte[64*1024];
        int count;
        while((count=in.read(buffer))!=-1) out.write(buffer,0,count);
        session.fsync(out);
      }
      Intent callback=new Intent(this,UpdateInstallReceiver.class);
      callback.setAction(UpdateInstallReceiver.ACTION_INSTALL_STATUS);
      callback.putExtra("session_id",sessionId);
      // PackageInstaller fills status and confirmation extras into this PendingIntent.
      // Keep it mutable on Android 10 (the user's device) so the result details are delivered.
      int flags=android.app.PendingIntent.FLAG_UPDATE_CURRENT;
      android.app.PendingIntent pending=android.app.PendingIntent.getBroadcast(this,sessionId,callback,flags);
      session.commit(pending.getIntentSender());
    } catch(Exception e) {
      if(session!=null) {
        try { session.abandon(); } catch(Exception ignored) {}
      }
      throw e;
    } finally {
      if(session!=null) session.close();
    }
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

  @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] grantResults){
    super.onRequestPermissionsResult(requestCode,permissions,grantResults);
    if(requestCode==CAMERA_PERMISSION_REQUEST && pendingCameraPermission!=null){
      PermissionRequest request=pendingCameraPermission;pendingCameraPermission=null;
      if(grantResults.length>0 && grantResults[0]==PackageManager.PERMISSION_GRANTED)
        request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
      else request.deny();
    }
    if(requestCode==LOCATION_PERMISSION_REQUEST){
      if(hasLocationPermission() && activityResumed)startOneShotLocation();
      else deliverLocationUnavailable("位置情報が許可されていません。エリアは手動で確認できます。");
    }
  }

  @Override protected void onActivityResult(int req,int result,Intent data){
    super.onActivityResult(req,result,data);
    if(req==PICK_FILE && upload!=null){
      Uri[] selected=null;
      if(result==RESULT_OK && data!=null){
        // WebView標準parseResultは端末・ファイルアプリによってClipDataの
        // 複数URIを取りこぼすことがあるため、ClipDataを優先して全件取得する。
        ArrayList<Uri> uris=new ArrayList<>();
        ClipData clip=data.getClipData();
        if(clip!=null){
          for(int i=0;i<clip.getItemCount();i++){
            Uri uri=clip.getItemAt(i).getUri();
            if(uri!=null && !uris.contains(uri)) uris.add(uri);
          }
        }
        Uri single=data.getData();
        if(single!=null && !uris.contains(single)) uris.add(single);
        if(!uris.isEmpty()) selected=uris.toArray(new Uri[0]);
        else selected=WebChromeClient.FileChooserParams.parseResult(result,data);
      }
      upload.onReceiveValue(selected);
      upload=null;
    }
    if(req==PICK_CLOUD_FOLDER){
      if(result==RESULT_OK && data!=null && data.getData()!=null){
        Uri tree=data.getData();
        int flags=data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try{
          getContentResolver().takePersistableUriPermission(tree,flags);
          getSharedPreferences(PREFS,MODE_PRIVATE).edit().putString(KEY_CLOUD_FOLDER_URI,tree.toString()).apply();
          notifyCloudBackupStatus(true,"Googleドライブの保存先を設定しました。日報データを自動同期します。");
          new Thread(() -> syncLatestCloudBackup()).start();
        }catch(Exception e){notifyCloudBackupStatus(false,"保存先の権限を保持できませんでした: "+e.getMessage());}
      }else notifyCloudBackupStatus(false,"クラウド保存先の選択をキャンセルしました");
      return;
    }
    if(req==CREATE_BACKUP_FILE){
      String json=pendingBackupJson; pendingBackupJson=null;
      if(result!=RESULT_OK || data==null || data.getData()==null){
        showUpdateStatus("バックアップ保存をキャンセルしました"); return;
      }
      if(json==null){showUpdateStatus("バックアップデータが見つかりません");return;}
      Uri destination=data.getData();
      new Thread(() -> {
        try(OutputStream out=getContentResolver().openOutputStream(destination,"w")){
          if(out==null)throw new IOException("保存先を開けません");
          out.write(json.getBytes("UTF-8"));out.flush();
          showUpdateStatus("バックアップを保存しました。新しいスマホでもこのファイルから復元できます");
        }catch(Exception e){showUpdateStatus("バックアップ保存に失敗しました: "+e.getMessage());}
      }).start();
    }
  }

  // 主要会場の公式イベントページを読み取り、今日以降の日付に対応する情報をWebViewへ返す。
  // 外部APIや有料サービスは使用しない。
  private class VenueEventsBridge {
    private final String[][] pages={
      {"IGアリーナ","https://www.ig-arena.jp/events/"},
      {"バンテリンドーム ナゴヤ","https://www.nagoya-dome.co.jp/sp/eventcalen.php"},
      {"Port Messe Nagoya","https://portmesse.com/events"},
      {"Aichi Sky Expo","https://www.aichiskyexpo.com/ase-event/"},
      {"クロコくんホール","https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html"},
      {"Zepp Nagoya","https://www.zepp.co.jp/hall/nagoya/schedule/"},
      {"COMTEC PORTBASE","https://portbase.co.jp/schedule/"},
      {"Niterra日本特殊陶業市民会館","https://nagoya-shimin.hall-info.jp/kaikan/event/"},
      {"センチュリーホール","https://nagoya-congress-center.jp/"}
    };
    // 会場ページからリンクされた、確認済みの公式主催者・自治体ドメインのみ追加取得する。
    private boolean isTrustedVenueEventHost(String venue,String baseHost,String candidateHost){
      String base=baseHost==null?"":baseHost.toLowerCase(java.util.Locale.ROOT);
      String host=candidateHost==null?"":candidateHost.toLowerCase(java.util.Locale.ROOT);
      if(host.equals(base))return true;
      String[] allowed=new String[0];
      if("Aichi Sky Expo".equals(venue))
        allowed=new String[]{"pref.aichi.jp","sd-milk.com","jarsia.jp","sileague.aichi.jp","javada.or.jp","jeed.go.jp","kids.jiii.or.jp","onepiece-cardgame.com"};
      else if("IGアリーナ".equals(venue))
        allowed=new String[]{"nagoya-dolphins.jp","bleague.jp"};
      else if("バンテリンドーム ナゴヤ".equals(venue))
        allowed=new String[]{"fuyusupo.jp"};
      else if("Port Messe Nagoya".equals(venue))
        allowed=new String[]{"fuyusupo.jp","merryrockparade.jp","mineralfesta.info","sundayfolk.com","hazkycarmusicevent.com"};
      else if("クロコくんホール".equals(venue))
        allowed=new String[]{"japan-mba.org","sundayfolk.com","nmixxjapan.com"};
      for(String domain:allowed)if(host.equals(domain)||host.endsWith("."+domain))return true;
      return false;
    }
    // 公式会場ページのイベント詳細リンクだけを選び、ニュースや施設案内で上限を消費しない。
    private boolean isVenueEventDetailCandidate(String venue,String path,String query,String anchorText,boolean sameHost){
      String label=anchorText==null?"":anchorText.replaceAll("\\s+"," ").trim();
      if(path==null)return false;
      String p=path.toLowerCase(java.util.Locale.ROOT);
      if("IGアリーナ".equals(venue))return p.matches(".*/events/\\d+/?");
      if("Zepp Nagoya".equals(venue))
        return p.matches(".*/schedule/single/.*")||(p.matches(".*/schedule/")&&query!=null&&query.matches("(?i).*(?:^|&)_d=\\d+.*"));
      if("COMTEC PORTBASE".equals(venue))return p.matches(".*/schedule/20\\d{6}/?");
      if("Niterra日本特殊陶業市民会館".equals(venue))return p.matches(".*/kaikan/event/\\d+\\.html");
      if("Port Messe Nagoya".equals(venue))
        return p.matches(".*/events?/\\d+.*")||(!sameHost&&label.length()>=4&&!label.matches("(?i)(share|more|read more|詳細|こちら|公式サイト|お問い合わせ)"));
      if("Aichi Sky Expo".equals(venue))
        return p.matches(".*/(?:event|events|contents)/.*")||(!sameHost&&label.matches("イベント公式HPへ|イベント公式サイトへ|公式HPへ"));
      if("クロコくんホール".equals(venue))
        return p.matches(".*/(?:event|events|concert)/.*")||(!sameHost&&label.length()>=4&&!label.matches("(?i)(share|more|read more|詳細|こちら|公式サイト|お問い合わせ)"));
      return sameHost&&p.matches(".*/(?:event|events|detail|schedule|performance|concert|show)/.+");
    }
    private String extractBalancedVenueElement(String html,int start,String tag){
      if(html==null||start<0||start>=html.length())return "";
      java.util.regex.Matcher tags=java.util.regex.Pattern.compile("(?is)</?"+tag+"\\b[^>]*>").matcher(html);
      tags.region(start,html.length());
      int depth=0;
      while(tags.find()){
        String token=tags.group();
        if(token.matches("(?is)</"+tag+"\\b.*"))depth--;
        else if(!token.matches("(?is).*/\\s*>$"))depth++;
        if(depth==0)return html.substring(start,Math.min(html.length(),tags.end()));
      }
      return html.substring(start,Math.min(html.length(),start+5000));
    }
    // 会場ごとの一覧構造からイベント枠の文脈を取り出す。固定位置ではなく、日付・イベント情報を含む行/カードを使う。
    private String extractVenueEventContext(String html,int anchorStart,String venue){
      if(html==null||anchorStart<0||anchorStart>=html.length())return "";
      String lower=html.toLowerCase(java.util.Locale.ROOT);
      if("クロコくんホール".equals(venue)){
        int row=lower.lastIndexOf("<tr",anchorStart);
        if(row<0)return "";
        String rowContext=extractBalancedVenueElement(html,row,"tr");
        // Never borrow a dated row that ended before this link.
        return row+rowContext.length()>anchorStart&&hasVenueEventDateEvidence(rowContext)?rowContext:"";
      }
      if("Port Messe Nagoya".equals(venue)||"Aichi Sky Expo".equals(venue)){
        java.util.regex.Matcher cards=java.util.regex.Pattern.compile(
          "(?is)<(?:article|li)\\b[^>]*>|<div\\b[^>]*class\\s*=\\s*['\\\"][^'\\\"]*(?:event|schedule|card|item|program)[^'\\\"]*['\\\"][^>]*>")
          .matcher(html);
        String selectedContext="";int selectedLength=Integer.MAX_VALUE;
        while(cards.find()&&cards.start()<anchorStart){
          String candidateTag=cards.group().matches("(?is)^<article.*")?"article":cards.group().matches("(?is)^<li.*")?"li":"div";
          String candidate=extractBalancedVenueElement(html,cards.start(),candidateTag);
          int candidateEnd=cards.start()+candidate.length();
          // The link must physically belong to this card; select the smallest dated containing card.
          if(candidateEnd<=anchorStart||!hasVenueEventDateEvidence(candidate))continue;
          if(candidate.length()<selectedLength){selectedContext=candidate;selectedLength=candidate.length();}
        }
        return selectedContext;
      }
      int start=Math.max(0,anchorStart-1200),end=Math.min(html.length(),anchorStart+1800);
      return html.substring(start,end);
    }
    private boolean hasVenueEventDateEvidence(String value){
      return value!=null&&java.util.regex.Pattern.compile("(?i)(?:20\\d{2}\\s*(?:年|[./-])\\s*\\d{1,2}|\\d{1,2}\\s*月\\s*\\d{1,2}\\s*日|\\d{1,2}[./]\\d{1,2})").matcher(value).find();
    }
    private boolean isVenueEventDetailCandidate(String venue,String path,String query,String anchorText,boolean sameHost,String context){
      boolean basic=isVenueEventDetailCandidate(venue,path,query,anchorText,sameHost);
      if(!basic)return false;
      // 3会場はイベント枠とリンクを結び付ける。日付のない汎用リンクは候補にしない。
      if("Port Messe Nagoya".equals(venue)||"Aichi Sky Expo".equals(venue)||"クロコくんホール".equals(venue)){
        String evidence=(context==null?"":context)+" "+(anchorText==null?"":anchorText);
        if(!hasVenueEventDateEvidence(evidence))return false;
        if(anchorText==null||anchorText.trim().length()<3)return false;
        if("Aichi Sky Expo".equals(venue)&&!sameHost&&
           !anchorText.matches("(?is).*(?:イベント公式|公式HP|公式サイト|event).*"))return false;
        if("クロコくんホール".equals(venue)&&!context.toLowerCase(java.util.Locale.ROOT).contains("<tr"))return false;
      }
      return true;
    }
    // Prefer dated links inside the registered venue's own event card; external official links remain secondary.
    private int venueDetailCandidatePriority(String venue,String path,String anchorText,boolean sameHost,String context){
      String p=path==null?"":path.toLowerCase(java.util.Locale.ROOT);
      String label=anchorText==null?"":anchorText.replaceAll("\\s+"," ").trim();
      int score=0;
      if(sameHost)score+=40;
      if(p.matches(".*/(?:events?|event|schedule|concert|performance)/.+"))score+=25;
      if(hasVenueEventDateEvidence(context))score+=35;
      if(label.length()>=4&&!label.matches("(?i)(share|more|read more|details?|詳細|こちら|公式サイト|お問い合わせ|イベント公式hpへ|公式hpへ)"))score+=15;
      else score-=15;
      if(!sameHost)score-=10;
      return score;
    }
    private String fetchVenueHtmlWithDiagnostics(String requestedUrl,String pageRole,org.json.JSONArray diagnostics,VenueFetchOperation operation) throws IOException {
      org.json.JSONObject diagnostic=new org.json.JSONObject();
      long started=android.os.SystemClock.elapsedRealtime();
      try{
        diagnostic.put("requestedUrl",safeVenueDiagnosticUrl(requestedUrl));
        diagnostic.put("pageRole",pageRole);
        diagnostic.put("sourceKind","official-venue");
      }catch(Exception ignored){}
      activeVenueFetchDiagnostic.set(diagnostic);
      try{
        String html=operation.run();
        try{if(!diagnostic.has("fetchState"))diagnostic.put("fetchState","HTTP_200");}catch(Exception ignored){}
        return html;
      }catch(IOException error){
        try{
          if(!diagnostic.has("httpStatus")){
            String networkType=venueNetworkErrorType(error);
            if(!diagnostic.has("fetchState"))diagnostic.put("fetchState",networkType);
            diagnostic.put("networkErrorType",networkType);
          }else if(!diagnostic.has("fetchState")){
            String message=error.getMessage()==null?"":error.getMessage();
            diagnostic.put("fetchState",message.contains("HTTPS以外")||message.contains("許可されていません")||message.contains("転送")?"REDIRECT_BLOCKED":"HTTP_OTHER_STATUS");
          }
          diagnostic.put("errorMessage",safeVenueDiagnosticText(error.getMessage(),180));
        }catch(Exception ignored){}
        throw error;
      }finally{
        try{diagnostic.put("elapsedMs",Math.max(0L,android.os.SystemClock.elapsedRealtime()-started));}catch(Exception ignored){}
        activeVenueFetchDiagnostic.remove();
        if(diagnostics!=null)synchronized(diagnostics){diagnostics.put(diagnostic);}
      }
    }

    private String classifyVenueDetailFailure(String message){
      String value=message==null?"":message;
      if(value.matches("(?is).*HTTP\\s+401.*"))return "認証が必要（401）";
      if(value.matches("(?is).*HTTP\\s+403.*"))return "アクセス制限（403）";
      if(value.matches("(?is).*HTTP\\s+404.*"))return "ページ不存在（404）";
      if(value.matches("(?is).*HTTP\\s+410.*"))return "ページ公開終了（410）";
      if(value.matches("(?is).*HTTP\\s+429.*"))return "アクセス頻度制限（429）";
      if(value.contains("アクセス制限ページ")||value.contains("ボット対策"))return "アクセス制限（ボット対策）";
      if(value.contains("許可されていません")||value.contains("許可外"))return "許可リスト対象外の公式リンク先";
      if(value.contains("HTTPS以外"))return "HTTPS以外への転送";
      if(value.contains("転送回数"))return "転送ループ/上限超過";
      if(value.contains("タイムアウト")||value.toLowerCase(java.util.Locale.ROOT).contains("timeout"))return "タイムアウト";
      if(value.contains("SSL")||value.contains("証明書"))return "SSL/TLSエラー";
      if(value.contains("大きすぎ"))return "ページ容量超過";
      return "通信・取得エラー";
    }
    // 個別詳細ページは会場一覧より応答が遅い場合があるため、短い一時障害だけ1回再試行する。
    // 403/404など恒久的な拒否・不存在は再試行せず、取得失敗として正直に記録する。
    private String downloadVenueDetailHtml(String address,String referer) throws IOException {
      IOException lastError=null;
      for(int attempt=0;attempt<2;attempt++){
        try{
          return downloadVenueHtml(address,10000,15000,referer);
        }catch(IOException error){
          lastError=error;
          String message=error.getMessage()==null?"":error.getMessage();
          if(message.matches("(?is).*HTTP\\s+(?:400|401|403|404|410).*")||
             message.contains("許可されていません")||
             message.contains("アクセス制限ページ")||
             message.contains("HTTPS以外への接続")||
             message.contains("ページが大きすぎます"))throw error;
          if(attempt==0){
            try{Thread.sleep(message.matches("(?is).*HTTP\\s+429.*")?1800:900);}
            catch(InterruptedException interrupted){
              Thread.currentThread().interrupt();
              throw new IOException("詳細ページの再試行が中断されました",interrupted);
            }
          }
        }
      }
      throw lastError==null?new IOException("詳細ページを取得できませんでした"):lastError;
    }

    @JavascriptInterface public void fetchUpcomingEvents(){
      new Thread(() -> {
        final org.json.JSONObject[] results=new org.json.JSONObject[pages.length];
        final java.util.concurrent.CountDownLatch latch=new java.util.concurrent.CountDownLatch(pages.length);
        final java.util.concurrent.ExecutorService venueExecutor=java.util.concurrent.Executors.newFixedThreadPool(3);
        final java.util.concurrent.ExecutorService detailExecutor=java.util.concurrent.Executors.newFixedThreadPool(4);
        for(int i=0;i<pages.length;i++){
          final int index=i;
          venueExecutor.submit(() -> {
            org.json.JSONObject item=new org.json.JSONObject();
            org.json.JSONArray httpDiagnostics=new org.json.JSONArray();
            try{
              String html;
              if("愛知県芸術劇場".equals(pages[index][0])){
                try{
                  html=fetchVenueHtmlWithDiagnostics(pages[index][1],"会場一覧",httpDiagnostics,()->downloadVenueHtml(pages[index][1]));
                }catch(IOException primaryError){
                  // イベント一覧が一時的に応答しない場合は、公式トップと一覧の index.html を順に試す。
                  try{
                    html=fetchVenueHtmlWithDiagnostics("https://www-stage.aac.pref.aichi.jp/","会場トップ",httpDiagnostics,()->downloadVenueHtml("https://www-stage.aac.pref.aichi.jp/"));
                  }catch(IOException homeError){
                    try{
                      html=fetchVenueHtmlWithDiagnostics("https://www-stage.aac.pref.aichi.jp/event/index.html","イベント一覧",httpDiagnostics,()->downloadVenueHtml("https://www-stage.aac.pref.aichi.jp/event/index.html"));
                    }catch(IOException indexError){
                      throw new IOException("イベント一覧: "+primaryError.getMessage()+" ／ トップページ: "+homeError.getMessage()+" ／ 一覧ページ: "+indexError.getMessage());
                    }
                  }
                }
              }else{
                html=fetchVenueHtmlWithDiagnostics(pages[index][1],"会場一覧",httpDiagnostics,()->downloadVenueHtml(pages[index][1]));
              }
              item.put("venue",pages[index][0]);item.put("url",pages[index][1]);item.put("html",html);item.put("httpDiagnostics",httpDiagnostics);
              org.json.JSONArray detailPages=new org.json.JSONArray();
              org.json.JSONArray detailFailures=new org.json.JSONArray();
              java.util.LinkedHashMap<String,Integer> detailUrlPriorities=new java.util.LinkedHashMap<>();
              URL baseUrl=new URL(pages[index][1]);
              java.util.regex.Matcher detailMatcher=java.util.regex.Pattern
                .compile("(?is)<a\\b[^>]*href\\s*=\\s*['\\\"]([^'\\\"]+)['\\\"][^>]*>(.*?)</a>")
                .matcher(html);
              int detailLimit=("COMTEC PORTBASE".equals(pages[index][0])||"Zepp Nagoya".equals(pages[index][0])||"Aichi Sky Expo".equals(pages[index][0])||"Port Messe Nagoya".equals(pages[index][0])||"Niterra日本特殊陶業市民会館".equals(pages[index][0]))?20:8;
              // Scan a bounded set of links, rank verified event details, then apply the fetch cap.
              int detailScanLimit=300,scannedDetailLinks=0;
              while(detailMatcher.find()&&scannedDetailLinks++<detailScanLimit){
                String href=detailMatcher.group(1).replace("&amp;","&").trim();
                String anchorText=detailMatcher.group(2).replaceAll("(?is)<[^>]+>"," ").replace("&nbsp;"," ").replace("&amp;","&").replaceAll("\\s+"," ").trim();
                if(href.isEmpty()||href.startsWith("#")||href.startsWith("javascript:")||href.startsWith("mailto:"))continue;
                try{
                  URL detailUrl=new URL(baseUrl,href);
                  if(!("http".equalsIgnoreCase(detailUrl.getProtocol())||"https".equalsIgnoreCase(detailUrl.getProtocol())))continue;
                  boolean sameHost=baseUrl.getHost().equalsIgnoreCase(detailUrl.getHost());
                  if(!isTrustedVenueEventHost(pages[index][0],baseUrl.getHost(),detailUrl.getHost()))continue;
                  String path=detailUrl.getPath().toLowerCase(java.util.Locale.ROOT);
                  String eventContext=extractVenueEventContext(html,detailMatcher.start(),pages[index][0]);
                  if(!isVenueEventDetailCandidate(pages[index][0],path,detailUrl.getQuery(),anchorText,sameHost,eventContext))continue;
                  if(baseUrl.getPath().equals(detailUrl.getPath())&&
                     (baseUrl.getQuery()==null?detailUrl.getQuery()==null:baseUrl.getQuery().equals(detailUrl.getQuery())))continue;
                  String candidateUrl=detailUrl.toString();
                  int priority=venueDetailCandidatePriority(pages[index][0],path,anchorText,sameHost,eventContext);
                  Integer oldPriority=detailUrlPriorities.get(candidateUrl);
                  if(oldPriority==null||priority>oldPriority)detailUrlPriorities.put(candidateUrl,priority);
                }catch(Exception ignored){}
              }
              java.util.ArrayList<java.util.Map.Entry<String,Integer>> rankedDetailUrls=new java.util.ArrayList<>(detailUrlPriorities.entrySet());
              java.util.Collections.sort(rankedDetailUrls,(left,right)->Integer.compare(right.getValue(),left.getValue()));
              java.util.ArrayList<String> orderedDetailUrls=new java.util.ArrayList<>();
              for(java.util.Map.Entry<String,Integer> candidate:rankedDetailUrls){
                if(orderedDetailUrls.size()>=detailLimit)break;
                orderedDetailUrls.add(candidate.getKey());
              }
              java.util.ArrayList<java.util.concurrent.Future<org.json.JSONObject>> detailFutures=new java.util.ArrayList<>();
              java.util.ArrayList<java.util.concurrent.atomic.AtomicLong> detailStartedAt=new java.util.ArrayList<>();
              java.util.ArrayList<Long> detailQueuedAt=new java.util.ArrayList<>();
              for(String detailUrl:orderedDetailUrls){
                java.util.concurrent.atomic.AtomicLong startedAt=new java.util.concurrent.atomic.AtomicLong(0L);
                detailStartedAt.add(startedAt);
                detailQueuedAt.add(System.currentTimeMillis());
                final String requestedDetailUrl=detailUrl;
                final String sourceReferer=pages[index][1];
                detailFutures.add(detailExecutor.submit(() -> {
                  startedAt.set(System.currentTimeMillis());
                  org.json.JSONObject detail=new org.json.JSONObject();
                  detail.put("url",requestedDetailUrl);
                  detail.put("requestedUrl",requestedDetailUrl);
                  detail.put("referer",sourceReferer);
                  detail.put("html",fetchVenueHtmlWithDiagnostics(requestedDetailUrl,"イベント詳細",httpDiagnostics,()->downloadVenueDetailHtml(requestedDetailUrl,sourceReferer)));
                  return detail;
                }));
              }
              final long detailBatchDeadline=System.currentTimeMillis()+125000L;
              for(int detailIndex=0;detailIndex<detailFutures.size();detailIndex++){
                java.util.concurrent.Future<org.json.JSONObject> future=detailFutures.get(detailIndex);
                try{
                  long remainingWait=Math.max(1L,detailBatchDeadline-System.currentTimeMillis());
                  detailPages.put(future.get(remainingWait,java.util.concurrent.TimeUnit.MILLISECONDS));
                }catch(Exception detailError){
                  future.cancel(true);
                  try{
                    Throwable cause=detailError.getCause()==null?detailError:detailError.getCause();
                    org.json.JSONObject failure=new org.json.JSONObject();
                    String failureMessage=cause.getClass().getSimpleName()+(cause.getMessage()==null?"":": "+cause.getMessage());
                    String failedUrl=orderedDetailUrls.get(detailIndex);
                    failure.put("venue",pages[index][0]);
                    failure.put("url",failedUrl);
                    failure.put("requestedUrl",failedUrl);
                    failure.put("referer",pages[index][1]);
                    long taskStartedAt=detailStartedAt.get(detailIndex).get();
                    boolean taskStarted=taskStartedAt>0L;
                    failure.put("failureStage",taskStarted?"詳細ページ取得":"詳細取得の処理待ち");
                    failure.put("pageRole","イベント詳細ページ");
                    failure.put("errorType",taskStarted?classifyVenueDetailFailure(failureMessage):"処理待ちタイムアウト");
                    failure.put("error",taskStarted?failureMessage:"詳細ページ取得処理が混雑し、通信開始前に待ち時間上限へ達しました");
                    failure.put("attempts",!taskStarted?0:failureMessage.matches("(?is).*HTTP\\s+(?:400|401|403|404|410).*")?1:2);
                    java.util.regex.Matcher httpMatcher=java.util.regex.Pattern.compile("HTTP\\s+(\\d{3})").matcher(failureMessage);
                    if(httpMatcher.find())failure.put("httpStatus",Integer.parseInt(httpMatcher.group(1)));
                    failure.put("elapsedMs",Math.max(0L,System.currentTimeMillis()-(taskStarted?taskStartedAt:detailQueuedAt.get(detailIndex))));
                    detailFailures.put(failure);
                  }catch(Exception ignored){}
                }
              }
              // 詳細ページから、出演者・タイムテーブルを示す公式サブページも1段だけ追跡する。
              // 例：Port Messe → MERRY ROCK公式ページ → ARTISTページ。
              java.util.LinkedHashMap<String,String> nestedDetailReferers=new java.util.LinkedHashMap<>();
              for(int parentIndex=0;parentIndex<detailPages.length()&&nestedDetailReferers.size()<4;parentIndex++){
                org.json.JSONObject parent=detailPages.optJSONObject(parentIndex);
                if(parent==null)continue;
                String parentHtml=parent.optString("html","");
                String parentAddress=parent.optString("url","");
                if(parentHtml.isEmpty()||parentAddress.isEmpty())continue;
                try{
                  URL parentBase=new URL(parentAddress);
                  java.util.regex.Matcher nestedMatcher=java.util.regex.Pattern
                    .compile("(?is)<a\\b[^>]*href\\s*=\\s*['\\\"]([^'\\\"]+)['\\\"][^>]*>(.*?)</a>")
                    .matcher(parentHtml);
                  while(nestedMatcher.find()&&nestedDetailReferers.size()<4){
                    String label=nestedMatcher.group(2).replaceAll("(?is)<[^>]+>"," ").replace("&nbsp;"," ").replace("&amp;","&").replaceAll("\\s+"," ").trim();
                    if(!label.matches("(?is).*(?:ARTISTS?|出演者一覧|出演アーティスト|出演者|LINE\\s*UP|TIME\\s*TABLE|タイムテーブル).*"))continue;
                    String href=nestedMatcher.group(1).replace("&amp;","&").trim();
                    if(href.isEmpty()||href.startsWith("#")||href.startsWith("javascript:")||href.startsWith("mailto:"))continue;
                    URL nestedUrl=new URL(parentBase,href);
                    if(!"https".equalsIgnoreCase(nestedUrl.getProtocol()))continue;
                    if(!isTrustedVenueEventHost(pages[index][0],baseUrl.getHost(),nestedUrl.getHost()))continue;
                    String nestedAddress=nestedUrl.toString();
                    if(detailUrlPriorities.containsKey(nestedAddress)||nestedDetailReferers.containsKey(nestedAddress))continue;
                    nestedDetailReferers.put(nestedAddress,parentAddress);
                  }
                }catch(Exception ignored){}
              }
              java.util.ArrayList<java.util.concurrent.Future<org.json.JSONObject>> nestedFutures=new java.util.ArrayList<>();
              java.util.ArrayList<String> nestedAddresses=new java.util.ArrayList<>(nestedDetailReferers.keySet());
              for(String nestedAddress:nestedAddresses){
                final String requestedNestedUrl=nestedAddress;
                final String nestedReferer=nestedDetailReferers.get(nestedAddress);
                nestedFutures.add(detailExecutor.submit(() -> {
                  org.json.JSONObject nested=new org.json.JSONObject();
                  nested.put("url",requestedNestedUrl);
                  nested.put("requestedUrl",requestedNestedUrl);
                  nested.put("referer",nestedReferer);
                  nested.put("pageRole","出演者・タイムテーブル関連ページ");
                  nested.put("html",fetchVenueHtmlWithDiagnostics(requestedNestedUrl,"出演者・タイムテーブル関連",httpDiagnostics,()->downloadVenueDetailHtml(requestedNestedUrl,nestedReferer)));
                  return nested;
                }));
              }
              final long nestedDeadline=System.currentTimeMillis()+15000L;
              for(int nestedIndex=0;nestedIndex<nestedFutures.size();nestedIndex++){
                try{
                  long remainingWait=Math.max(1L,nestedDeadline-System.currentTimeMillis());
                  detailPages.put(nestedFutures.get(nestedIndex).get(remainingWait,java.util.concurrent.TimeUnit.MILLISECONDS));
                }catch(Exception nestedError){
                  nestedFutures.get(nestedIndex).cancel(true);
                  try{
                    Throwable cause=nestedError.getCause()==null?nestedError:nestedError.getCause();
                    String failureMessage=cause.getClass().getSimpleName()+(cause.getMessage()==null?"":": "+cause.getMessage());
                    String failedUrl=nestedAddresses.get(nestedIndex);
                    org.json.JSONObject failure=new org.json.JSONObject();
                    failure.put("venue",pages[index][0]);
                    failure.put("url",failedUrl);
                    failure.put("requestedUrl",failedUrl);
                    failure.put("referer",nestedDetailReferers.get(failedUrl));
                    failure.put("failureStage","出演者・タイムテーブル関連ページ取得");
                    failure.put("pageRole","出演者・タイムテーブル関連ページ");
                    failure.put("errorType",classifyVenueDetailFailure(failureMessage));
                    failure.put("error",failureMessage);
                    failure.put("attempts",failureMessage.matches("(?is).*HTTP\\s+(?:400|401|403|404|410).*")?1:2);
                    detailFailures.put(failure);
                  }catch(Exception ignored){}
                }
              }
              item.put("detailPages",detailPages);
              item.put("httpDiagnostics",httpDiagnostics);
              item.put("detailPageCandidates",detailUrlPriorities.size()+nestedDetailReferers.size());
              item.put("detailPageFetched",detailPages.length());
              item.put("detailPageFailures",detailFailures);
            }catch(Exception e){
              try{item.put("venue",pages[index][0]);item.put("url",pages[index][1]);item.put("error",e.getMessage()==null?"取得できませんでした":e.getMessage());item.put("httpDiagnostics",httpDiagnostics);}catch(Exception ignored){}
            }
            results[index]=item;latch.countDown();
          });
        }
        try{latch.await(145,java.util.concurrent.TimeUnit.SECONDS);}catch(InterruptedException e){Thread.currentThread().interrupt();}
        venueExecutor.shutdownNow();
        detailExecutor.shutdownNow();
        org.json.JSONArray array=new org.json.JSONArray();
        for(int i=0;i<results.length;i++)if(results[i]!=null)array.put(results[i]);
        final String payload=array.toString();
        runOnUiThread(() -> {if(web!=null)web.evaluateJavascript("if(window.renderVenueEventPages)window.renderVenueEventPages("+org.json.JSONObject.quote(payload)+");",null);});
      }).start();
    }

    // 海上保安庁の名古屋港入航予定から旅客フェリー・クルーズ船だけを抽出する。
    @JavascriptInterface public void fetchShipArrivals(){
      new Thread(() -> {
        org.json.JSONObject result=new org.json.JSONObject();
        java.util.LinkedHashMap<String,String> rows=new java.util.LinkedHashMap<>();
        java.util.ArrayList<String> sourceStatus=new java.util.ArrayList<>();
        try{
          String page=downloadShipMovementText("https://www6.kaiho.mlit.go.jp/nagoyako/schedule/NAGOYAKO/schedule_3.html");
          java.util.regex.Matcher updatedMatcher=java.util.regex.Pattern.compile("最終更新日時\\s*[:：]?\\s*([^\\n]+)").matcher(page);
          if(updatedMatcher.find())result.put("updated","海上保安庁 "+updatedMatcher.group(1).trim());
          java.util.regex.Pattern passenger=java.util.regex.Pattern.compile(
            "NAVIGATOR|ナビゲーター|NORWEGIAN|ノルウェージャン|SAPPHIRE PRINCESS|サファイア・プリンセス|WESTERDAM|ウエステルダム|SEVEN SEAS|セブンシーズ|OCEANIA|オーシャニア|SILVER (MUSE|MOON|SHADOW)|シルバー・(ミューズ|ムーン|シャドウ)|AZAMARA|アザマラ|EXPLORA|エクスプローラ|CELEBRITY|セレブリティ|DIAMOND PRINCESS|ダイヤモンド・プリンセス|QUEEN ELIZABETH|クイーン・エリザベス|SEABOURN|シーボーン|MSC BELLISSIMA|コスタ|COSTA|AMADEA|アマデア|REGATTA|レガッタ|CRYSTAL|クリスタル",
            java.util.regex.Pattern.CASE_INSENSITIVE);
          for(String line:page.split("\\n")){
            String clean=line.replaceAll("\\s+"," ").trim();
            if(!clean.matches("^\\d{1,2}/\\d{1,2}\\s*\\|.*"))continue;
            String[] cells=clean.split("\\s*\\|\\s*");
            if(cells.length<9)continue;
            String movement=cells[3].trim(),name=cells[6].trim();
            if(!"入港".equals(movement))continue;
            if(!passenger.matcher(name).find())continue;
            double grossTonnage=parseShipSizeNumber(cells[7]);
            double lengthMeters=parseShipSizeNumber(cells[8]);
            if(grossTonnage<10000d&&lengthMeters<150d)continue;
            String row=cells[0]+"|"+cells[2]+"|入港|"+cells[5]+"|"+name+
              "|海上保安庁・名古屋港入航予定（公式）||||| |"+(grossTonnage>0?String.valueOf((long)grossTonnage):"");
            rows.put(cells[0]+"|"+name,row);
          }
          sourceStatus.add("海上保安庁：取得済み");
        }catch(Exception e){
          sourceStatus.add("海上保安庁：取得失敗");
          try{result.put("coastGuardError",e.getMessage()==null?"取得できませんでした":e.getMessage());}catch(Exception ignored){}
        }
        try{
          org.json.JSONArray crowdRows=fetchPortCrowdsNagoyaRows();
          for(int i=0;i<crowdRows.length();i++){
            String row=crowdRows.optString(i,"");
            String[] p=row.split("\\|",-1);
            if(p.length>=6)rows.put(p[0]+"|"+p[4],row);
          }
          sourceStatus.add("公開クルーズ航程：取得済み");
        }catch(Exception e){
          sourceStatus.add("公開クルーズ航程：取得失敗");
          try{result.put("itineraryError",e.getMessage()==null?"取得できませんでした":e.getMessage());}catch(Exception ignored){}
        }
        org.json.JSONArray array=new org.json.JSONArray();
        for(String row:rows.values())array.put(row);
        try{
          result.put("rows",array);
          result.put("sources",new org.json.JSONArray(sourceStatus));
        }catch(Exception ignored){}
        final String payload=result.toString();
        runOnUiThread(() -> {if(web!=null)web.evaluateJavascript("if(window.renderNagoyaShipArrivals)window.renderNagoyaShipArrivals("+org.json.JSONObject.quote(payload)+");",null);});
      }).start();
    }

    // 公開されている名古屋港向けクルーズ航程一覧を取得する。外部AI/APIは使用しない。
    private org.json.JSONArray fetchPortCrowdsNagoyaRows() throws IOException {
      String html=downloadCruiseSourceHtml("https://portcrowds.app/ports/nagoya/");
      java.util.regex.Matcher tr=java.util.regex.Pattern.compile("(?is)<tr\\b[^>]*>(.*?)</tr>").matcher(html);
      java.util.regex.Pattern cellPattern=java.util.regex.Pattern.compile("(?is)<t[dh]\\b[^>]*>(.*?)</t[dh]>");
      org.json.JSONArray result=new org.json.JSONArray();
      java.util.LinkedHashMap<String,String> routeCache=new java.util.LinkedHashMap<>();
      while(tr.find()){
        java.util.ArrayList<String> cells=new java.util.ArrayList<>();
        java.util.ArrayList<String> rawCells=new java.util.ArrayList<>();
        java.util.regex.Matcher cm=cellPattern.matcher(tr.group(1));
        while(cm.find()){
          rawCells.add(cm.group(1));
          cells.add(cruiseCellText(cm.group(1)));
        }
        if(cells.size()<5)continue;
        String date=parseCruiseMonthDay(cells.get(0));
        if(date.isEmpty())continue;
        String ship=cells.get(1).trim();
        String slug="";
        java.util.regex.Matcher link=java.util.regex.Pattern.compile("(?is)<a\\b[^>]*href=['\"]([^'\"]*/ships/[^'\"]+)['\"][^>]*>(.*?)</a>").matcher(rawCells.get(1));
        if(link.find()){
          ship=cruiseCellText(link.group(2));
          slug=link.group(1);
          if(!slug.startsWith("http"))slug="https://portcrowds.app"+(slug.startsWith("/")?slug:"/"+slug);
        }
        if(ship.isEmpty()||ship.matches("(?i)ship|vessel"))continue;
        String line=cells.get(2).trim();
        String arrival=cells.get(3).trim();
        String departure=cells.get(4).trim();
        if(!arrival.matches("\\d{1,2}:\\d{2}")||!departure.matches("\\d{1,2}:\\d{2}"))continue;
        String passengers=cells.size()>5?cells.get(5).replaceAll("[^0-9,]","").trim():"";
        String previous="未確認",next="未確認";
        if(!slug.isEmpty()){
          String route=routeCache.get(slug);
          if(route==null){
            try{route=fetchPortCrowdsRoute(slug);routeCache.put(slug,route);}
            catch(Exception ignored){route="";routeCache.put(slug,route);}
          }
          String[] ports=portsAroundNagoya(route,date);
          if(ports.length>0&&!ports[0].isEmpty())previous=ports[0];
          if(ports.length>1&&!ports[1].isEmpty())next=ports[1];
        }
        String row=date+"|"+arrival+"|入港|未確認（岸壁未公表）|"+ship+
          "|PortCrowds・公開クルーズ航程（非公式）|"+previous+"|"+next+"|"+line+"|"+passengers+"|"+departure+"|";
        result.put(row);
      }
      if(result.length()==0)throw new IOException("公開航程一覧から名古屋寄港予定を抽出できませんでした");
      return result;
    }

    private String cruiseCellText(String html){
      String value=html==null?"":html.replaceAll("(?i)<br\\s*/?>"," ");
      return android.text.Html.fromHtml(value).toString().replaceAll("\\s+"," ").trim();
    }

    private String parseCruiseMonthDay(String value){
      java.util.regex.Matcher m=java.util.regex.Pattern.compile("(?i)\\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\s+(\\d{1,2})\\b").matcher(value==null?"":value);
      if(!m.find())return "";
      String[] months={"Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"};
      int month=0;
      for(int i=0;i<months.length;i++)if(months[i].equalsIgnoreCase(m.group(1))){month=i+1;break;}
      if(month==0)return "";
      java.util.Calendar now=java.util.Calendar.getInstance();
      int year=now.get(java.util.Calendar.YEAR);
      java.util.Calendar candidate=(java.util.Calendar)now.clone();
      candidate.set(year,month-1,Integer.parseInt(m.group(2)),0,0,0);
      candidate.set(java.util.Calendar.MILLISECOND,0);
      java.util.Calendar today=(java.util.Calendar)now.clone();
      today.set(java.util.Calendar.HOUR_OF_DAY,0);today.set(java.util.Calendar.MINUTE,0);today.set(java.util.Calendar.SECOND,0);today.set(java.util.Calendar.MILLISECOND,0);
      // この一覧は今後の寄港予定だけを掲載するため、今年の日付が過去なら翌年として扱う。
      if(candidate.before(today))year++;
      return year+"/"+month+"/"+Integer.parseInt(m.group(2));
    }

    private String fetchPortCrowdsRoute(String address) throws IOException {
      String html=downloadCruiseSourceHtml(address);
      String prepared=html.replaceAll("(?i)</li>","\\n").replaceAll("(?i)</p>","\\n")
        .replaceAll("(?i)</h[1-6]>","\\n").replaceAll("(?i)<br\\s*/?>","\\n");
      String plain=android.text.Html.fromHtml(prepared).toString().replaceAll("\\r","");
      return plain;
    }

    private String[] portsAroundNagoya(String routeText,String rawDate){
      String[] empty={"",""};
      if(routeText==null||routeText.isEmpty())return empty;
      java.util.regex.Matcher dm=java.util.regex.Pattern.compile("^(\\d{4})/(\\d{1,2})/(\\d{1,2})$").matcher(rawDate);
      if(!dm.find())return empty;
      java.text.SimpleDateFormat fmt=new java.text.SimpleDateFormat("MMM d, yyyy",java.util.Locale.US);
      java.util.Calendar c=java.util.Calendar.getInstance();
      c.set(Integer.parseInt(dm.group(1)),Integer.parseInt(dm.group(2))-1,Integer.parseInt(dm.group(3)));
      String target=fmt.format(c.getTime());
      java.util.ArrayList<String> itinerary=new java.util.ArrayList<>();
      for(String line:routeText.split("\\n")){
        String clean=line.replaceAll("\\s+"," ").trim();
        if(java.util.regex.Pattern.compile("(?i)\\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\s+\\d{1,2},\\s+\\d{4}\\b").matcher(clean).find())
          itinerary.add(clean);
      }
      int at=-1;
      for(int i=0;i<itinerary.size();i++){
        String line=itinerary.get(i);
        if(line.contains(target)&&line.toLowerCase(java.util.Locale.US).contains("nagoya")){at=i;break;}
      }
      if(at<0)return empty;
      String previous="",next="";
      for(int i=at-1;i>=0;i--){previous=portFromCruiseRouteLine(itinerary.get(i));if(!previous.isEmpty())break;}
      for(int i=at+1;i<itinerary.size();i++){next=portFromCruiseRouteLine(itinerary.get(i));if(!next.isEmpty())break;}
      return new String[]{previous,next};
    }

    private String portFromCruiseRouteLine(String line){
      if(line==null||line.isEmpty()||line.toLowerCase(java.util.Locale.US).contains("at sea"))return "";
      String value=line.replaceAll("^\\s*\\d+\\.\\s*","");
      value=value.replaceFirst("(?i)^[A-Z][a-z]{2}\\s+\\d{1,2},\\s+\\d{4}\\s*","");
      value=value.replaceAll("(?i)·\\s*(arr|dep)\\s*\\d{1,2}:\\d{2}","");
      value=value.replaceAll("(?i)\\b(?:Not rated|A Little Crowded|Super Crowded|Crowded|Quietest|Busiest)\\b.*$","");
      value=value.replaceAll("(?i)\\s+\\d+\\s+ships? in port.*$","").replaceAll("\\s+"," ").trim();
      if(value.equalsIgnoreCase("Nagoya")||value.isEmpty())return "";
      return value;
    }

    private String downloadCruiseSourceHtml(String address) throws IOException {
      java.net.URL parsed=new java.net.URL(address);
      String host=parsed.getHost();
      boolean allowed="portcrowds.app".equals(host)||"www.portcrowds.app".equals(host);
      if(!allowed)throw new IOException("許可されていないクルーズ情報源です");
      HttpURLConnection c=(HttpURLConnection)parsed.openConnection();
      c.setInstanceFollowRedirects(true);c.setConnectTimeout(8000);c.setReadTimeout(10000);
      c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36");
      c.setRequestProperty("Accept","text/html,application/xhtml+xml");
      try{
        int code=c.getResponseCode();if(code<200||code>=300)throw new IOException("航程情報 HTTP "+code);
        int declared=c.getContentLength();if(declared>1800000)throw new IOException("航程情報ページが大きすぎます");
        java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();
        try(java.io.InputStream in=c.getInputStream()){
          byte[] buffer=new byte[8192];int n,total=0;
          while((n=in.read(buffer))!=-1){total+=n;if(total>1800000)throw new IOException("航程情報ページが大きすぎます");out.write(buffer,0,n);}
        }
        byte[] bytes=out.toByteArray();
        String html=new String(bytes,java.nio.charset.StandardCharsets.UTF_8);
        if(html.trim().isEmpty())throw new IOException("航程情報ページが空です");
        return html;
      }finally{c.disconnect();}
    }

    private double parseShipSizeNumber(String value) {
      if(value==null)return 0d;
      String normalized=value.replaceAll("[^0-9.]", "");
      if(normalized.isEmpty())return 0d;
      try{return Double.parseDouble(normalized);}catch(NumberFormatException e){return 0d;}
    }

    private String downloadShipMovementText(String address) throws IOException {
      java.net.URL parsed=new java.net.URL(address);
      if(!"www6.kaiho.mlit.go.jp".equals(parsed.getHost()))throw new IOException("許可されていない情報源です");
      HttpURLConnection c=(HttpURLConnection)parsed.openConnection();
      c.setInstanceFollowRedirects(true);c.setConnectTimeout(7000);c.setReadTimeout(9000);
      c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36");
      try{
        int code=c.getResponseCode();if(code<200||code>=300)throw new IOException("HTTP "+code);
        int declared=c.getContentLength();if(declared>1500000)throw new IOException("船舶情報ページが大きすぎます");
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try(InputStream in=c.getInputStream()){
          byte[] buffer=new byte[8192];int n,total=0;
          while((n=in.read(buffer))!=-1){total+=n;if(total>1500000)throw new IOException("船舶情報ページが大きすぎます");out.write(buffer,0,n);}
        }
        String html=new String(out.toByteArray(),java.nio.charset.StandardCharsets.UTF_8)
          .replaceAll("(?i)</tr>","<br/>").replaceAll("(?i)</t[dh]>"," | ").replaceAll("(?i)<br\\s*/?>","<br/>");
        return android.text.Html.fromHtml(html).toString()
          .replaceAll("\\r","").replaceAll("[ \\t]+"," ").trim();
      }finally{c.disconnect();}
    }
  }
  private String safeVenueDiagnosticUrl(String value){
    try{
      java.net.URL url=new java.net.URL(value);
      return url.getProtocol()+"://"+url.getHost()+url.getPath();
    }catch(Exception ignored){return "";}
  }
  private String safeVenueDiagnosticText(String value,int limit){
    if(value==null)return "";
    String text=value.replaceAll("(?is)<script\\b.*?</script>|<style\\b.*?</style>"," ")
      .replaceAll("(?s)<[^>]+>"," ").replaceAll("&nbsp;"," ").replaceAll("&amp;","&")
      .replaceAll("[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}","[email]")
      .replaceAll("(?<!\\d)(?:\\+81[- ]?)?0\\d{1,4}[- ]?\\d{1,4}[- ]?\\d{3,4}(?!\\d)","[phone]")
      .replaceAll("https?://\\S+","[url]").replaceAll("\\s+"," ").trim();
    return text.length()>limit?text.substring(0,limit):text;
  }
  private void captureVenueDiagnosticBody(org.json.JSONObject diagnostic,String html){
    if(diagnostic==null||html==null)return;
    try{
      String visibleHtml=html.replaceAll("(?is)<!--.*?-->"," ")
        .replaceAll("(?is)<(script|style|noscript|svg|template)[^>]*>.*?</\\1>"," ");
      String visibleText=android.text.Html.fromHtml(visibleHtml).toString();
      java.util.regex.Matcher titleMatcher=java.util.regex.Pattern.compile("(?is)<title[^>]*>(.*?)</title>").matcher(html);
      diagnostic.put("htmlTitle",titleMatcher.find()?safeVenueDiagnosticText(android.text.Html.fromHtml(titleMatcher.group(1)).toString(),160):"");
      diagnostic.put("bodyExcerpt",safeVenueDiagnosticText(visibleText,300));
      java.util.ArrayList<String> reasons=new java.util.ArrayList<>();
      if(java.util.regex.Pattern.compile("(?is)(?:cf-chl-|cf-turnstile|challenge-platform)").matcher(visibleHtml).find()||
         java.util.regex.Pattern.compile("(?is)(?:just a moment|checking your browser|verify you are human)").matcher(visibleText).find())reasons.add("cloudflare_challenge");
      if(java.util.regex.Pattern.compile("(?is)(?:captcha|recaptcha|hcaptcha)").matcher(visibleText).find())reasons.add("captcha");
      if(java.util.regex.Pattern.compile("(?is)(?:人間であることを確認|アクセスを拒否|access denied|forbidden)").matcher(visibleText).find())reasons.add("access_denied_or_human_check");
      org.json.JSONArray values=new org.json.JSONArray();for(String reason:reasons)values.put(reason);
      diagnostic.put("challengeReasons",values);
    }catch(Exception ignored){}
  }
  private void addVenueDiagnosticHeaders(org.json.JSONObject diagnostic,HttpURLConnection connection){
    if(diagnostic==null||connection==null)return;
    try{
      org.json.JSONObject headers=new org.json.JSONObject();
      String[] allowed={"Content-Type","Content-Length","Date","Server","Location","Retry-After","Via","CF-Ray","X-Cache","X-Request-Id","Cache-Control"};
      for(String key:allowed){String value=connection.getHeaderField(key);if(value!=null){
        if("Location".equalsIgnoreCase(key)){try{value=safeVenueDiagnosticUrl(new java.net.URL(connection.getURL(),value).toString());}catch(Exception ignored){value="";}}
        else value=safeVenueDiagnosticText(value,180);
        if(!value.isEmpty())headers.put(key.toLowerCase(java.util.Locale.ROOT),value);
      }}
      diagnostic.put("responseHeaders",headers);
    }catch(Exception ignored){}
  }
  private String venueNetworkErrorType(Throwable error){
    Throwable current=error;
    while(current!=null){
      if(current instanceof java.net.SocketTimeoutException)return "TIMEOUT";
      if(current instanceof java.net.UnknownHostException)return "DNS";
      if(current instanceof javax.net.ssl.SSLException)return "TLS";
      if(current instanceof java.net.ConnectException)return "CONNECTION";
      current=current.getCause();
    }
    return "NETWORK";
  }
  private String venueHttpState(int status){
    if(status==403)return "HTTP_403";
    if(status==429)return "HTTP_429";
    if(status>=200&&status<300)return "HTTP_200";
    return "HTTP_OTHER_STATUS";
  }

  // 会場ごとのHTML構造を端末内WebViewで解析するため、テキスト化前のHTMLを返す。
  // 許可した公式ドメインのみ取得し、外部AI/APIへは送信しない。
  private String downloadVenueHtml(String address) throws IOException {
    return downloadVenueHtml(address,20000,25000);
  }

  private String downloadVenueHtml(String address,int connectTimeoutMs,int readTimeoutMs) throws IOException {
    return downloadVenueHtml(address,connectTimeoutMs,readTimeoutMs,null);
  }

  private String downloadVenueHtml(String address,int connectTimeoutMs,int readTimeoutMs,String referer) throws IOException {
    java.net.URL parsed=new java.net.URL(address);
    HttpURLConnection c=null;
    try{
      for(int redirect=0;redirect<=5;redirect++){
        if(!"https".equalsIgnoreCase(parsed.getProtocol()))throw new IOException("HTTPS以外への接続・転送は許可されていません");
        if(!isAllowedVenueEventDownloadHost(parsed.getHost()))throw new IOException("転送先ドメインが許可されていません: "+parsed.getHost());
        c=(HttpURLConnection)parsed.openConnection();
        c.setInstanceFollowRedirects(false);c.setConnectTimeout(connectTimeoutMs);c.setReadTimeout(readTimeoutMs);
        c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36");
        c.setRequestProperty("Accept","text/html,application/xhtml+xml");
        c.setRequestProperty("Accept-Language","ja,en-US;q=0.9,en;q=0.8");
        if(referer!=null&&!referer.trim().isEmpty())c.setRequestProperty("Referer",referer);
        c.setRequestProperty("Cache-Control","no-cache");
        int code=c.getResponseCode();
        org.json.JSONObject diagnostic=activeVenueFetchDiagnostic.get();
        if(diagnostic!=null){
          try{diagnostic.put("httpStatus",code);diagnostic.put("finalUrl",safeVenueDiagnosticUrl(parsed.toString()));addVenueDiagnosticHeaders(diagnostic,c);}catch(Exception ignored){}
        }
        if(code==301||code==302||code==303||code==307||code==308){
          String location=c.getHeaderField("Location");
          if(diagnostic!=null)try{
            org.json.JSONArray chain=diagnostic.optJSONArray("redirectChain");if(chain==null)chain=new org.json.JSONArray();
            org.json.JSONObject hop=new org.json.JSONObject();hop.put("status",code);hop.put("from",safeVenueDiagnosticUrl(parsed.toString()));
            hop.put("to",location==null?"":safeVenueDiagnosticUrl(new java.net.URL(parsed,location).toString()));chain.put(hop);diagnostic.put("redirectChain",chain);
          }catch(Exception ignored){}
          c.disconnect();c=null;
          if(location==null||location.trim().isEmpty())throw new IOException("転送先URLがありません");
          if(redirect==5)throw new IOException("転送回数が上限を超えました");
          parsed=new java.net.URL(parsed,location);continue;
        }
        if(code<200||code>=300){
          if(diagnostic!=null){
            try{
              diagnostic.put("fetchState",venueHttpState(code));
              InputStream errorStream=c.getErrorStream();
              if(errorStream!=null)try(InputStream in=errorStream;ByteArrayOutputStream errorBody=new ByteArrayOutputStream()){
                byte[] errorBuffer=new byte[2048];int errorRead,errorTotal=0;
                while((errorRead=in.read(errorBuffer))!=-1&&errorTotal<32000){int take=Math.min(errorRead,32000-errorTotal);errorBody.write(errorBuffer,0,take);errorTotal+=take;}
                captureVenueDiagnosticBody(diagnostic,new String(errorBody.toByteArray(),java.nio.charset.StandardCharsets.UTF_8));
              }
            }catch(Exception ignored){}
          }
          throw new IOException("HTTP "+code);
        }
        break;
      }
      if(c==null)throw new IOException("公式ページの転送先を確認できませんでした");
      int declared=c.getContentLength();if(declared>700000)throw new IOException("ページが大きすぎます");
      ByteArrayOutputStream out=new ByteArrayOutputStream();
      try(InputStream in=c.getInputStream()){
        byte[] buffer=new byte[8192];int n,total=0;
        while((n=in.read(buffer))!=-1){total+=n;if(total>700000)throw new IOException("ページが大きすぎます");out.write(buffer,0,n);}
      }
      byte[] bytes=out.toByteArray();
      String charsetName=null;
      String contentType=c.getContentType();
      if(contentType!=null){
        java.util.regex.Matcher cm=java.util.regex.Pattern.compile("(?i)charset\\s*=\\s*[\"']?([a-zA-Z0-9._-]+)").matcher(contentType);
        if(cm.find())charsetName=cm.group(1);
      }
      if(charsetName==null){
        String header=new String(bytes,0,Math.min(bytes.length,8192),java.nio.charset.StandardCharsets.ISO_8859_1);
        java.util.regex.Matcher mm=java.util.regex.Pattern.compile("(?i)<meta[^>]+charset\\s*=\\s*[\"']?([a-zA-Z0-9._-]+)").matcher(header);
        if(mm.find())charsetName=mm.group(1);
        if(charsetName==null){
          mm=java.util.regex.Pattern.compile("(?i)<meta[^>]+content=[\"'][^\"']*charset\\s*=\\s*([a-zA-Z0-9._-]+)").matcher(header);
          if(mm.find())charsetName=mm.group(1);
        }
      }
      int offset=0;
      if(bytes.length>=3&&(bytes[0]&255)==0xEF&&(bytes[1]&255)==0xBB&&(bytes[2]&255)==0xBF){charsetName="UTF-8";offset=3;}
      else if(bytes.length>=2&&(bytes[0]&255)==0xFE&&(bytes[1]&255)==0xFF){charsetName="UTF-16BE";offset=2;}
      else if(bytes.length>=2&&(bytes[0]&255)==0xFF&&(bytes[1]&255)==0xFE){charsetName="UTF-16LE";offset=2;}
      java.nio.charset.Charset charset;
      try{charset=charsetName==null?java.nio.charset.StandardCharsets.UTF_8:java.nio.charset.Charset.forName(charsetName);}
      catch(Exception ignored){charset=java.nio.charset.StandardCharsets.UTF_8;}
      String html=new String(bytes,offset,bytes.length-offset,charset);
      String visibleHtml=html.replaceAll("(?is)<!--.*?-->"," ")
        .replaceAll("(?is)<(script|style|noscript|svg|template)[^>]*>.*?</\\1>"," ");
      String visibleText=android.text.Html.fromHtml(visibleHtml).toString();
      org.json.JSONObject diagnostic=activeVenueFetchDiagnostic.get();
      if(diagnostic!=null)captureVenueDiagnosticBody(diagnostic,html);
      java.util.ArrayList<String> challengeReasons=new java.util.ArrayList<>();
      if(java.util.regex.Pattern.compile("(?is)(?:cf-chl-|cf-turnstile|challenge-platform)").matcher(visibleHtml).find()||
         java.util.regex.Pattern.compile("(?is)(?:just a moment|checking your browser|verify you are human)").matcher(visibleText).find())challengeReasons.add("cloudflare_challenge");
      if(java.util.regex.Pattern.compile("(?is)(?:captcha|recaptcha|hcaptcha)").matcher(visibleText).find())challengeReasons.add("captcha");
      if(java.util.regex.Pattern.compile("(?is)(?:人間であることを確認|アクセスを拒否|access denied|forbidden)").matcher(visibleText).find())challengeReasons.add("access_denied_or_human_check");
      if(!challengeReasons.isEmpty()){
        if(diagnostic!=null)try{diagnostic.put("fetchState","HTTP_200_CHALLENGE");}catch(Exception ignored){}
        throw new IOException("公式サイトのアクセス制限ページ（ボット対策）を受信しました");
      }
      if(diagnostic!=null)try{diagnostic.put("fetchState","HTTP_200");}catch(Exception ignored){}
      return visibleHtml.length()>650000?visibleHtml.substring(0,650000):visibleHtml;
    }finally{if(c!=null)c.disconnect();}
  }


  private boolean isAllowedVenueEventDownloadHost(String host){
    if(host==null)return false;
    String h=host.toLowerCase(java.util.Locale.ROOT);
    String[] allowed={"www.kotsu.city.nagoya.jp","kotsu.city.nagoya.jp","map.kotsu.city.nagoya.jp","prd.kotsu.city.nagoya.jp","www.ig-arena.jp","ig-arena.jp","aichi-budo.sakura.ne.jp","www.nagoya-dome.co.jp","www.nespa.or.jp","www-stage.aac.pref.aichi.jp","pref.aichi.jp","www.pref.aichi.jp","sd-milk.com","www.sd-milk.com","jarsia.jp","www.jarsia.jp","sileague.aichi.jp","www.sileague.aichi.jp","nagoya-dolphins.jp","www.nagoya-dolphins.jp","bleague.jp","www.bleague.jp","fuyusupo.jp","www.fuyusupo.jp","merryrockparade.jp","www.merryrockparade.jp","portbase.co.jp","www.portbase.co.jp","nagoya-shimin.hall-info.jp","nagoya-congress-center.jp","www.nagoya-congress-center.jp","www.zepp.co.jp","www.aichiskyexpo.com","aichiskyexpo.com","portmesse.com","www.portmesse.com","nagoya-grampus.jp","www.nagoya-grampus.jp","traininfo.jr-central.co.jp","top.meitetsu.co.jp","www.kintetsu.jp","kintetsu.jp","www.aonamiline.co.jp","javada.or.jp","jeed.go.jp","kids.jiii.or.jp","onepiece-cardgame.com","mineralfesta.info","sundayfolk.com","hazkycarmusicevent.com","japan-mba.org","nmixxjapan.com"};
    for(String domain:allowed)if(h.equals(domain)||h.endsWith("."+domain))return true;
    return false;
  }

  // 地下鉄全線の終発情報を、アプリ内アッシーが名古屋市交通局の公式サイトから直接取得する。
  // 取得内容は端末内で解析し、外部AI/APIには送信しない。
  private class SubwayOfficialBridge {
    @JavascriptInterface public void fetchNagoyaSubwayEndPages(){
      new Thread(() -> {
        org.json.JSONObject result=new org.json.JSONObject();
        org.json.JSONArray pages=new org.json.JSONArray();
        final String[][] sources={
          {"東山線","https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000188.htm"},
          {"名城線・名港線","https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000189.htm"},
          {"鶴舞線","https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000190.htm"},
          {"桜通線","https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000191.htm"},
          {"上飯田線","https://map.kotsu.city.nagoya.jp/rp/subway/TRP0000192.htm"}
        };
        try{
          for(String[] source:sources){
            org.json.JSONObject page=new org.json.JSONObject();
            String html=downloadVenueHtml(source[1]);
            page.put("line",source[0]);page.put("url",source[1]);page.put("html",html);
            pages.put(page);
          }
          result.put("ok",true);result.put("retrievedAt",System.currentTimeMillis());result.put("pages",pages);
        }catch(Exception e){
          try{
            result.put("ok",false);
            result.put("error",e.getMessage()==null?"地下鉄公式ページを取得できませんでした":e.getMessage());
          }catch(org.json.JSONException ignored){}
        }
        final String payload=result.toString();
        runOnUiThread(() -> {if(web!=null)web.evaluateJavascript("if(window.receiveNagoyaSubwayOfficialPages)window.receiveNagoyaSubwayOfficialPages("+org.json.JSONObject.quote(payload)+");",null);});
      }).start();
    }
    private class SubwayHttpResponse {
      final String body;
      final String url;
      final int status;
      SubwayHttpResponse(String body,String url,int status){this.body=body;this.url=url;this.status=status;}
    }
    private SubwayHttpResponse subwayRequest(String address,byte[] postData,
        java.util.LinkedHashMap<String,String> cookies,String referer) throws IOException {
      HttpURLConnection connection=(HttpURLConnection)new URL(address).openConnection();
      connection.setConnectTimeout(12000);
      connection.setReadTimeout(18000);
      connection.setInstanceFollowRedirects(true);
      connection.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android) TsubameTaxiAndroid");
      connection.setRequestProperty("Accept","text/html,application/xhtml+xml");
      connection.setRequestProperty("Accept-Language","ja,en-US;q=0.8");
      connection.setRequestProperty("Cache-Control","no-cache");
      if(referer!=null&&!referer.isEmpty())connection.setRequestProperty("Referer",referer);
      if(!cookies.isEmpty()){
        StringBuilder cookieHeader=new StringBuilder();
        for(java.util.Map.Entry<String,String> entry:cookies.entrySet()){
          if(cookieHeader.length()>0)cookieHeader.append("; ");
          cookieHeader.append(entry.getKey()).append("=").append(entry.getValue());
        }
        connection.setRequestProperty("Cookie",cookieHeader.toString());
      }
      if(postData!=null){
        connection.setRequestMethod("POST");
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type","application/x-www-form-urlencoded");
        connection.setFixedLengthStreamingMode(postData.length);
        try(OutputStream out=connection.getOutputStream()){out.write(postData);}
      }
      int status=connection.getResponseCode();
      java.util.List<String> setCookies=connection.getHeaderFields().get("Set-Cookie");
      if(setCookies!=null){
        for(String setCookie:setCookies){
          if(setCookie==null)continue;
          String pair=setCookie.split(";",2)[0];
          int equals=pair.indexOf('=');
          if(equals>0)cookies.put(pair.substring(0,equals).trim(),pair.substring(equals+1).trim());
        }
      }
      InputStream stream=status>=400?connection.getErrorStream():connection.getInputStream();
      String body="";
      if(stream!=null){
        try(InputStream in=stream;ByteArrayOutputStream out=new ByteArrayOutputStream()){
          byte[] buffer=new byte[8192];int count;
          while((count=in.read(buffer))!=-1){
            if(out.size()+count>2*1024*1024)throw new IOException("地下鉄時刻表の応答が大きすぎます");
            out.write(buffer,0,count);
          }
          body=out.toString("UTF-8");
        }
      }
      String finalUrl=connection.getURL().toString();
      connection.disconnect();
      if(status<200||status>=300)throw new IOException("名古屋市交通局の応答エラー (HTTP "+status+")");
      return new SubwayHttpResponse(body,finalUrl,status);
    }
    private String subwayFormEncode(String value) throws IOException {
      try{return java.net.URLEncoder.encode(value,"UTF-8");}
      catch(Exception e){throw new IOException("検索条件を変換できませんでした",e);}
    }
    @JavascriptInterface public void fetchSubwayNextTrain(String station,String direct,String dayType,String hour,String minute){
      new Thread(() -> {
        org.json.JSONObject result=new org.json.JSONObject();
        try{
          String dep=station==null?"":station.trim();
          String direction=direct==null?"":direct.trim();
          String day=dayType==null?"":dayType.trim();
          int h=Integer.parseInt(hour==null?"-1":hour.trim());
          int m=Integer.parseInt(minute==null?"-1":minute.trim());
          if(dep.isEmpty()||direction.isEmpty()||dep.length()>40||direction.length()>100||
             !("平日".equals(day)||"土休日".equals(day))||h<0||h>23||m<0||m>59)
            throw new IOException("地下鉄時刻表の検索条件が不正です");

          // 公式フォームのCSRFトークンとセッションCookieを取得する。
          java.util.LinkedHashMap<String,String> cookies=new java.util.LinkedHashMap<>();
          String formUrl="https://map.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect";
          SubwayHttpResponse formResponse=subwayRequest(formUrl,null,cookies,null);
          java.util.regex.Matcher tokenMatcher=java.util.regex.Pattern.compile(
            "(?is)<input\\b(?=[^>]*name\\s*=\\s*['\"]__RequestVerificationToken['\"])[^>]*value\\s*=\\s*['\"]([^'\"]+)['\"][^>]*>")
            .matcher(formResponse.body);
          if(!tokenMatcher.find()){
            tokenMatcher=java.util.regex.Pattern.compile(
              "(?is)<input\\b(?=[^>]*value\\s*=\\s*['\"]([^'\"]+)['\"])[^>]*name\\s*=\\s*['\"]__RequestVerificationToken['\"][^>]*>")
              .matcher(formResponse.body);
          }
          if(!tokenMatcher.find(0))throw new IOException("公式時刻表の認証トークンを取得できませんでした");
          String token=tokenMatcher.group(1);
          String selectedDay="平日".equals(day)?"1":"2";
          String hhmm=String.format(java.util.Locale.US,"%02d%02d",h,m);
          String postBody="__RequestVerificationToken="+subwayFormEncode(token)+
            "&StationName="+subwayFormEncode(dep)+
            "&SelectedDayOfWeek="+selectedDay+
            "&SearchTargetTime="+subwayFormEncode(hhmm);
          String postUrl="https://map.kotsu.city.nagoya.jp/Yomiage/SubwayDia/EkiInputTxtRdDirect";
          SubwayHttpResponse lineResponse=subwayRequest(postUrl,postBody.getBytes("UTF-8"),cookies,formUrl);

          // 方面名はアプリ内の隣駅表記と公式サイトの表示が異なるため、終点側で照合する。
          // 先に路線名と検索方面を分離する。名城線・名港線のように
          // 路線名自体に「・」が含まれる場合、先に全体を分割すると誤判定する。
          int amp=direction.lastIndexOf('&');
          String queryDirection=amp>=0?direction.substring(amp+1):direction;
          String targetSuffix="";
          int separator=queryDirection.lastIndexOf('・');
          if(separator>=0)targetSuffix=queryDirection.substring(separator+1);
          else targetSuffix=queryDirection;
          int bracket=targetSuffix.indexOf('[');
          if(bracket>=0)targetSuffix=targetSuffix.substring(0,bracket);
          java.util.regex.Matcher linkMatcher=java.util.regex.Pattern.compile(
            "(?is)<a\\b[^>]*href\\s*=\\s*['\"]([^'\"]*ResultTxtRd\\?[^'\"]*)['\"][^>]*>").matcher(lineResponse.body);
          String selectedUrl=null;
          while(linkMatcher.find()){
            String href=android.text.Html.fromHtml(linkMatcher.group(1)).toString().replace("&amp;","&");
            String absoluteLink=href.startsWith("http")?href:"https://map.kotsu.city.nagoya.jp"+(href.startsWith("/")?href:"/"+href);
            Uri linkUri=Uri.parse(absoluteLink);
            String officialDirect=linkUri.getQueryParameter("direct");
            String normalizedOfficial=officialDirect==null?"":officialDirect.replaceAll("\\[[^\\]]*\\]","")
              .replaceAll("(方面|行き|ゆき)$","").replaceAll("[\\s　]+","").trim();
            String normalizedTarget=targetSuffix.replaceAll("\\[[^\\]]*\\]","")
              .replaceAll("(方面|行き|ゆき)$","").replaceAll("[\\s　]+","").trim();
            boolean loopDirection=("右回り".equals(normalizedTarget)||"左回り".equals(normalizedTarget))&&
              officialDirect!=null&&officialDirect.contains("["+normalizedTarget+"]");
            boolean directionMatch=!normalizedOfficial.isEmpty()&&!normalizedTarget.isEmpty()&&
              (normalizedOfficial.equals(normalizedTarget)||normalizedOfficial.endsWith("・"+normalizedTarget)||
               normalizedOfficial.endsWith(normalizedTarget)||normalizedTarget.endsWith(normalizedOfficial));
            if(loopDirection||directionMatch){
              selectedUrl=linkUri.toString();break;
            }
          }
          if(selectedUrl==null)throw new IOException("公式時刻表から"+targetSuffix+"の方面を特定できませんでした");

          SubwayHttpResponse timetable=subwayRequest(selectedUrl,null,cookies,lineResponse.url);
          String plain=android.text.Html.fromHtml(timetable.body).toString().replace('\u00a0',' ');
          if(!plain.contains("時刻表です"))throw new IOException("公式時刻表の本文を確認できませんでした");
          java.util.regex.Matcher times=java.util.regex.Pattern.compile(
            "(?:[0-2]?\\d)\\s*時\\s*[。．.]?\\s*\\d{1,2}\\s*分|[0-2]?\\d:\\d{2}").matcher(plain);
          if(!times.find())throw new IOException("公式時刻表から発車時刻を読み取れませんでした");

          result.put("ok",true);result.put("station",dep);result.put("direct",direction);
          result.put("dayType",day);result.put("queriedAt",System.currentTimeMillis());
          result.put("url",timetable.url);result.put("html",timetable.body);
        }catch(Exception e){
          try{
            result.put("ok",false);
            result.put("error",e.getMessage()==null?"地下鉄の次発時刻を取得できませんでした":e.getMessage());
            result.put("station",station==null?"":station);
            result.put("direct",direct==null?"":direct);
          }catch(org.json.JSONException ignored){}
        }
        final String payload=result.toString();
        runOnUiThread(() -> {if(web!=null)web.evaluateJavascript("if(window.receiveSubwayNextTrain)window.receiveSubwayNextTrain("+org.json.JSONObject.quote(payload)+");",null);});
      }).start();
    }
    @JavascriptInterface public void fetchHigashiyamaEndPage(){fetchNagoyaSubwayEndPages();}
  }


  // 営業圏に関係する鉄道と東海道新幹線の公式運行情報を取得する。
  // HTMLは端末内で判定し、外部AIや有料APIには送信しない。
  private class RailDisruptionBridge {
    private final String[][] sources={
      {"名古屋市営地下鉄","https://www.kotsu.city.nagoya.jp/rp/emergency/"},
      {"東海道新幹線（名古屋駅関連）","https://traininfo.jr-central.co.jp/shinkansen/pc/ja/index.html"},
      {"JR東海・在来線","https://traininfo.jr-central.co.jp/zairaisen/index.html"},
      {"名古屋鉄道","https://top.meitetsu.co.jp/em/"},
      {"近鉄名古屋線","https://www.kintetsu.jp/unkou/unkou.html"},
      {"あおなみ線","https://www.aonamiline.co.jp/railinfo"}
    };
    @JavascriptInterface public void fetchRailDisruptions(){
      new Thread(() -> {
        final org.json.JSONObject[] rows=new org.json.JSONObject[sources.length];
        final java.util.concurrent.CountDownLatch latch=new java.util.concurrent.CountDownLatch(sources.length);
        for(int i=0;i<sources.length;i++){
          final int index=i;
          new Thread(() -> {
            org.json.JSONObject item=new org.json.JSONObject();
            try{
              String html=downloadVenueHtml(sources[index][1]);
              String accessibleHtml=html.replaceAll("(?is)<img[^>]*alt=\"([^\"]*)\"[^>]*>"," $1 ")
                .replaceAll("(?is)<img[^>]*alt='([^']*)'[^>]*>"," $1 ");
              String plain=android.text.Html.fromHtml(accessibleHtml).toString().replace('\u00a0',' ')
                .replaceAll("[\\r\\t]+"," ").replaceAll("\\s+"," ").trim();
              String status="unknown";
              String detail="";
              boolean normal=plain.contains("平常運行")||plain.contains("平常通り運転")||
                plain.contains("平常通り運行")||plain.contains("通常通り運転")||
                plain.contains("15分以上の列車の遅れはございません")||
                plain.contains("１５分以上の列車の遅れはございません")||
                plain.contains("概ね平常運行しております")||plain.contains("概ね平常運行しています");
              boolean alert=plain.contains("運転を見合わせております")||plain.contains("運転を見合わせています")||
                plain.contains("運転を見合わせ")||plain.contains("運転見合わせ")||
                plain.contains("一部列車に運休")||plain.contains("運休が発生")||
                plain.contains("遅延が発生")||plain.contains("遅れが発生")||
                plain.contains("ダイヤが乱れ")||plain.contains("ダイヤ乱れ");
              if(alert){status="alert";detail=plain.length()>700?plain.substring(0,700)+"…":plain;}
              else if(normal){status="normal";}
              else if(plain.contains("JavaScriptが無効")||plain.length()<30){status="unknown";}
              item.put("ok",true);
              item.put("name",sources[index][0]);
              item.put("url",sources[index][1]);
              item.put("status",status);
              item.put("detail",detail);
              item.put("retrievedAt",System.currentTimeMillis());
            }catch(Exception e){
              try{
                item.put("ok",false);item.put("name",sources[index][0]);item.put("url",sources[index][1]);
                item.put("status","unknown");item.put("detail","公式ページを取得できませんでした。");
                item.put("error",e.getMessage()==null?"取得失敗":e.getMessage());
              }catch(Exception ignored){}
            }
            rows[index]=item;latch.countDown();
          }).start();
        }
        try{latch.await(55,java.util.concurrent.TimeUnit.SECONDS);}catch(InterruptedException e){Thread.currentThread().interrupt();}
        org.json.JSONArray items=new org.json.JSONArray();
        for(int i=0;i<rows.length;i++){
          if(rows[i]!=null)items.put(rows[i]);
          else{
            org.json.JSONObject timeout=new org.json.JSONObject();
            try{timeout.put("ok",false);timeout.put("name",sources[i][0]);timeout.put("url",sources[i][1]);timeout.put("status","unknown");timeout.put("detail","確認がタイムアウトしました。");}catch(Exception ignored){}
            items.put(timeout);
          }
        }
        org.json.JSONObject result=new org.json.JSONObject();
        try{result.put("ok",true);result.put("retrievedAt",System.currentTimeMillis());result.put("items",items);}catch(Exception ignored){}
        final String payload=result.toString();
        runOnUiThread(() -> {if(web!=null)web.evaluateJavascript("if(window.renderRailDisruptions)window.renderRailDisruptions("+org.json.JSONObject.quote(payload)+");",null);});
      }).start();
    }
  }


  // 位置情報はアプリが前面にある間だけ継続取得する。バックグラウンド取得・履歴保存は行わない。
  private class LocationBridge {
    @JavascriptInterface public void openExternalUrl(String rawUrl){
      try{
        Uri uri=Uri.parse(rawUrl);
        String host=uri.getHost();
        boolean eventHost="db.nagoya-info.jp".equals(host) || "www.nagoya-info.jp".equals(host) ||
          "www.ig-arena.jp".equals(host) || "ig-arena.jp".equals(host) || "aichi-budo.sakura.ne.jp".equals(host) ||
          "www.nagoya-dome.co.jp".equals(host) || "www.nespa.or.jp".equals(host) || "www-stage.aac.pref.aichi.jp".equals(host) || "www.zepp.co.jp".equals(host) || "www.aichiskyexpo.com".equals(host) || "aichiskyexpo.com".equals(host) || "portbase.co.jp".equals(host) || "www.portbase.co.jp".equals(host) || "portmesse.com".equals(host) || "www.portmesse.com".equals(host) || "nagoya-shimin.hall-info.jp".equals(host) || "www.nagoya-shimin.hall-info.jp".equals(host) || "nagoya-congress-center.jp".equals(host) || "www.nagoya-congress-center.jp".equals(host) ||
          "fuyusupo.jp".equals(host) || "www.fuyusupo.jp".equals(host) || "merryrockparade.jp".equals(host) || "www.merryrockparade.jp".equals(host) || "mineralfesta.info".equals(host) || "www.mineralfesta.info".equals(host) || "sundayfolk.com".equals(host) || "www.sundayfolk.com".equals(host) || "hazkycarmusicevent.com".equals(host) || "www.hazkycarmusicevent.com".equals(host) ||
          "sd-milk.com".equals(host) || "www.sd-milk.com".equals(host) || "sileague.aichi.jp".equals(host) || "javada.or.jp".equals(host) || "www.javada.or.jp".equals(host) || "jeed.go.jp".equals(host) || "www.jeed.go.jp".equals(host) || "kids.jiii.or.jp".equals(host) || "onepiece-cardgame.com".equals(host) || "www.onepiece-cardgame.com".equals(host) || "japan-mba.org".equals(host) || "www.japan-mba.org".equals(host) || "nmixxjapan.com".equals(host) || "www.nmixxjapan.com".equals(host) || "www6.kaiho.mlit.go.jp".equals(host) || "www.port-of-nagoya.jp".equals(host) || "port-of-nagoya.jp".equals(host) || "www.taiheiyo-ferry.co.jp".equals(host) || "taiheiyo-ferry.co.jp".equals(host) || "portcrowds.app".equals(host) || "www.portcrowds.app".equals(host);
        boolean searchHost="google.com".equals(host) || "www.google.com".equals(host) || "google.co.jp".equals(host) || "www.google.co.jp".equals(host);
        boolean railHost="www.kotsu.city.nagoya.jp".equals(host) || "kotsu.city.nagoya.jp".equals(host) || "map.kotsu.city.nagoya.jp".equals(host) || "prd.kotsu.city.nagoya.jp".equals(host) ||
          "www.meitetsu.co.jp".equals(host) || "railway.jr-central.co.jp".equals(host) ||
          "www.kintetsu.co.jp".equals(host) || "www.aikanrailway.co.jp".equals(host) || "www.toyotetsu.com".equals(host) || "traininfo.jr-central.co.jp".equals(host) || "top.meitetsu.co.jp".equals(host) || "www.kintetsu.jp".equals(host) || "kintetsu.jp".equals(host) || "www.aonamiline.co.jp".equals(host);
        if(!(eventHost||searchHost||railHost)) return;
        String path=uri.getPath();
        if(path==null || (("db.nagoya-info.jp".equals(host)||"www.nagoya-info.jp".equals(host)) && !path.startsWith("/event/")) ||
          (railHost && !path.startsWith("/rp/") && !path.startsWith("/train/") && !path.startsWith("/time-schedule/") && !path.startsWith("/railway/") && !path.startsWith("/Dia/") && !path.startsWith("/timetable/") && !path.startsWith("/shinkansen/") && !path.startsWith("/zairaisen/") && !path.startsWith("/em/") && !path.startsWith("/unkou/") && !path.equals("/railinfo") && !path.equals("/"))) return;
        Intent intent=new Intent(Intent.ACTION_VIEW,uri);
        startActivity(intent);
      }catch(Exception e){
        runOnUiThread(() -> Toast.makeText(MainActivity.this,"公式イベントページを開けませんでした",Toast.LENGTH_SHORT).show());
      }
    }
    @JavascriptInterface public boolean hasPermission(){return hasLocationPermission();}
    @JavascriptInterface public void requestLocation(){
      runOnUiThread(() -> {
        locationFeatureEnabled=true;
        getSharedPreferences(PREFS,MODE_PRIVATE).edit().putBoolean("location_feature_enabled",true).apply();
        if(!activityResumed)return;
        if(android.os.Build.VERSION.SDK_INT>=23 &&
          (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED &&
           checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED)){
          requestPermissions(new String[]{android.Manifest.permission.ACCESS_FINE_LOCATION,android.Manifest.permission.ACCESS_COARSE_LOCATION},LOCATION_PERMISSION_REQUEST);
          return;
        }
        startOneShotLocation();
      });
    }
    @JavascriptInterface public void stopLocation(){runOnUiThread(() -> stopOneShotLocation());}
  }

  private boolean hasLocationPermission(){
    return android.os.Build.VERSION.SDK_INT<23 ||
      checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED ||
      checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED;
  }
  private void startOneShotLocation(){
    if(!activityResumed || !locationFeatureEnabled || !hasLocationPermission())return;
    stopOneShotLocation();
    try{
      if(locationManager==null)locationManager=(LocationManager)getSystemService(LOCATION_SERVICE);
      if(locationManager==null)return;
      // Keep receiving fresh fixes while the app is foregrounded so the nearest-station
      // list follows a taxi that is moving. Never reuse a stale last-known location.
      final boolean[] receivedFirstFix={false};
      activeLocationListener=new LocationListener(){
        @Override public void onLocationChanged(Location location){
          if(location==null)return;
          receivedFirstFix[0]=true;
          if(locationTimeoutRunnable!=null){mainHandler.removeCallbacks(locationTimeoutRunnable);locationTimeoutRunnable=null;}
          deliverLocation(location);
        }
        @Override public void onProviderEnabled(String provider){}
        @Override public void onProviderDisabled(String provider){}
        @SuppressWarnings("deprecation") @Override public void onStatusChanged(String provider,int status,android.os.Bundle extras){}
      };
      boolean requested=false;
      if(android.os.Build.VERSION.SDK_INT<23 || checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED){
        if(locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)){
          locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER,15000L,50f,activeLocationListener,Looper.getMainLooper());
          requested=true;
        }
      }
      if(!requested && (android.os.Build.VERSION.SDK_INT<23 || checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED)){
        if(locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)){
          locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER,15000L,50f,activeLocationListener,Looper.getMainLooper());
          requested=true;
        }
      }
      if(!requested)deliverLocationUnavailable("位置情報サービスがオフです。端末の位置情報をオンにしてください。");
      locationTimeoutRunnable=() -> {
        if(activeLocationListener!=null && !receivedFirstFix[0]){
          stopOneShotLocation();
          deliverLocationUnavailable("現在地を取得できませんでした。GPSの受信状態を確認してください。");
        }
      };
      mainHandler.postDelayed(locationTimeoutRunnable,20000L);
    }catch(SecurityException e){deliverLocationUnavailable("位置情報の許可が必要です。");}
    catch(Exception e){deliverLocationUnavailable("位置情報を取得できませんでした。");}
  }
  private void stopOneShotLocation(){
    if(locationTimeoutRunnable!=null){mainHandler.removeCallbacks(locationTimeoutRunnable);locationTimeoutRunnable=null;}
    if(locationManager!=null && activeLocationListener!=null){
      try{locationManager.removeUpdates(activeLocationListener);}catch(Exception ignored){}
    }
    activeLocationListener=null;
  }
  private void deliverLocation(Location location){
    if(location==null || !activityResumed)return;
    final double lat=location.getLatitude(),lon=location.getLongitude(),accuracy=location.hasAccuracy()?location.getAccuracy():0d;
    runOnUiThread(() -> {
      if(web!=null && activityResumed){
        String script=String.format(java.util.Locale.US,"if(window.onTsubameLocation)window.onTsubameLocation(%.7f,%.7f,%.1f);",lat,lon,accuracy);
        web.evaluateJavascript(script,null);
      }
    });
  }
  private void deliverLocationUnavailable(String message){
    runOnUiThread(() -> {
      if(web!=null && activityResumed){
        String quoted=org.json.JSONObject.quote(message);
        web.evaluateJavascript("if(window.onTsubameLocationError)window.onTsubameLocationError("+quoted+");",null);
      }
    });
  }

  // WebViewで選択・撮影した帳票画像を、端末内のML Kit日本語OCRで解析する。
  // 画像データはネットワークへ送らず、認識結果だけをWebViewへ返す。
  private class JapaneseOcrBridge {    @JavascriptInterface public void recognizeWithGeometry(String base64,String callbackId) {
      if(base64==null || base64.length()>12000000 || callbackId==null || !callbackId.matches("[0-9]{1,20}")) {
        deliver(callbackId,"","画像データが大きすぎるか、形式が不正です"); return;
      }
      try {
        byte[] bytes=Base64.decode(base64,Base64.DEFAULT);
        Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
        if(bitmap==null){deliver(callbackId,"","画像を開けませんでした");return;}
        final int imageWidth=bitmap.getWidth(),imageHeight=bitmap.getHeight();
        InputImage input=InputImage.fromBitmap(bitmap,0);
        com.google.mlkit.vision.text.TextRecognizer recognizer=
          TextRecognition.getClient(new JapaneseTextRecognizerOptions.Builder().build());
        recognizer.process(input)
          .addOnSuccessListener(result -> {
            try {
              org.json.JSONObject payload=new org.json.JSONObject();
              payload.put("text",result.getText());
              payload.put("imageWidth",imageWidth);
              payload.put("imageHeight",imageHeight);
              org.json.JSONArray words=new org.json.JSONArray();
              for(com.google.mlkit.vision.text.Text.TextBlock block:result.getTextBlocks()) {
                for(com.google.mlkit.vision.text.Text.Line line:block.getLines()) {
                  for(com.google.mlkit.vision.text.Text.Element element:line.getElements()) {
                    android.graphics.Rect box=element.getBoundingBox();
                    if(box==null)continue;
                    org.json.JSONObject word=new org.json.JSONObject();
                    word.put("text",element.getText());
                    word.put("confidence",100);
                    word.put("bbox",new org.json.JSONObject()
                      .put("x0",box.left).put("y0",box.top)
                      .put("x1",box.right).put("y1",box.bottom));
                    words.put(word);
                  }
                }
              }
              payload.put("words",words);
              deliver(callbackId,payload.toString(),"");
            } catch(Exception error) {
              deliver(callbackId,"","文字位置情報を作成できませんでした");
            }
          })
          .addOnFailureListener(error -> deliver(callbackId,"","日本語OCRに失敗しました"))
          .addOnCompleteListener(task -> { recognizer.close(); bitmap.recycle(); });
      } catch(Exception e) {
        deliver(callbackId,"","日本語OCRを開始できませんでした");
      }
    }

    @JavascriptInterface public void recognize(String base64,String callbackId) {
      if(base64==null || base64.length()>12000000 || callbackId==null || !callbackId.matches("[0-9]{1,20}")) {
        deliver(callbackId,"","画像データが大きすぎるか、形式が不正です"); return;
      }
      try {
        byte[] bytes=Base64.decode(base64,Base64.DEFAULT);
        Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
        if(bitmap==null){deliver(callbackId,"","画像を開けませんでした");return;}
        InputImage input=InputImage.fromBitmap(bitmap,0);
        com.google.mlkit.vision.text.TextRecognizer recognizer=
          TextRecognition.getClient(new JapaneseTextRecognizerOptions.Builder().build());
        recognizer.process(input)
          .addOnSuccessListener(result -> deliver(callbackId,result.getText(),""))
          .addOnFailureListener(error -> deliver(callbackId,"","日本語OCRに失敗しました"))
          .addOnCompleteListener(task -> { recognizer.close(); bitmap.recycle(); });
      } catch(Exception e) {
        deliver(callbackId,"","日本語OCRを開始できませんでした");
      }
    }
    private void deliver(String callbackId,String recognized,String error) {
      if(callbackId==null || !callbackId.matches("[0-9]{1,20}")) return;
      String text=recognized==null?"":recognized;
      String err=error==null?"":error;
      String script="if(window.__nativeOcrCallbacks&&window.__nativeOcrCallbacks['"+callbackId+"']){"
        +"var f=window.__nativeOcrCallbacks['"+callbackId+"'];delete window.__nativeOcrCallbacks['"+callbackId+"'];"
        +"f("+org.json.JSONObject.quote(text)+","+org.json.JSONObject.quote(err)+");}";
      runOnUiThread(() -> { if(web!=null) web.evaluateJavascript(script,null); });
    }
  }


  // OpenCVによる帳票画像解析。文字認識とは分離し、罫線・表領域の座標だけを端末内で返す。
  private class DocumentAnalysisBridge {
    @JavascriptInterface public void analyze(String base64,String callbackId) {
      if(base64==null || base64.length()>12000000 || callbackId==null || !callbackId.matches("[0-9]{1,20}")) {
        deliverAnalysis(callbackId,"","画像データが大きすぎるか、形式が不正です"); return;
      }
      new Thread(() -> {
        Bitmap bitmap=null;
        try {
          byte[] bytes=Base64.decode(base64,Base64.DEFAULT);
          Bitmap decoded=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
          if(decoded==null){deliverAnalysis(callbackId,"","画像を開けませんでした");return;}
          int maxSide=1800;
          float scale=Math.min(1f,(float)maxSide/Math.max(decoded.getWidth(),decoded.getHeight()));
          if(scale<1f){
            bitmap=Bitmap.createScaledBitmap(decoded,Math.max(1,Math.round(decoded.getWidth()*scale)),Math.max(1,Math.round(decoded.getHeight()*scale)),true);
            decoded.recycle();
          }else bitmap=decoded;
          org.json.JSONObject result=OpenCvDocumentAnalyzer.analyze(bitmap);
          deliverAnalysis(callbackId,result.toString(),"");
        } catch(Exception e) {
          android.util.Log.e("TsubameDocumentCV","帳票画像解析に失敗しました",e);
          deliverAnalysis(callbackId,"","画像解析に失敗しました: "+e.getClass().getSimpleName());
        } finally {
          if(bitmap!=null && !bitmap.isRecycled())bitmap.recycle();
        }
      }).start();
    }
    private void deliverAnalysis(String callbackId,String value,String error) {
      if(callbackId==null || !callbackId.matches("[0-9]{1,20}"))return;
      String script="if(window.__documentAnalysisCallbacks&&window.__documentAnalysisCallbacks['"+callbackId+"']){"
        +"var f=window.__documentAnalysisCallbacks['"+callbackId+"'];delete window.__documentAnalysisCallbacks['"+callbackId+"'];"
        +"f("+org.json.JSONObject.quote(value==null?"":value)+","+org.json.JSONObject.quote(error==null?"":error)+");}";
      runOnUiThread(() -> {if(web!=null)web.evaluateJavascript(script,null);});
    }
  }

  private class CloudBackupBridge {
    @JavascriptInterface public boolean hasFolder(){
      return getSharedPreferences(PREFS,MODE_PRIVATE).contains(KEY_CLOUD_FOLDER_URI);
    }
    @JavascriptInterface public void chooseFolder(){
      // WebView JavaScript bridge から呼ばれるため、Activity起動は必ずUIスレッドで行う。
      runOnUiThread(() -> {
        try{
          Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
          pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
              |Intent.FLAG_GRANT_WRITE_URI_PERMISSION
              |Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
          // resolveActivity() は端末のパッケージ可視性・DocumentsProvider構成により
          // 誤って null を返す場合がある。事前判定せず起動し、実際の例外で判定する。
          Toast.makeText(MainActivity.this,"フォルダ選択画面を開いています…",Toast.LENGTH_LONG).show();
          android.util.Log.i("TsubameCloudBackup","ACTION_OPEN_DOCUMENT_TREE を起動します");
          startActivityForResult(pick,PICK_CLOUD_FOLDER);
        }catch(Exception e){
          String reason=e.getMessage()==null?e.getClass().getSimpleName():e.getMessage();
          android.util.Log.e("TsubameCloudBackup","フォルダ選択画面を起動できません",e);
          notifyCloudBackupStatus(false,"フォルダ選択画面を起動できません: "+reason);
          Toast.makeText(MainActivity.this,"保存先を開けませんでした: "+reason,Toast.LENGTH_LONG).show();
        }
      });
    }
    @JavascriptInterface public void disconnect(){
      String raw=getSharedPreferences(PREFS,MODE_PRIVATE).getString(KEY_CLOUD_FOLDER_URI,null);
      if(raw!=null){
        try{getContentResolver().releasePersistableUriPermission(Uri.parse(raw),Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);}catch(Exception ignored){}
      }
      getSharedPreferences(PREFS,MODE_PRIVATE).edit().remove(KEY_CLOUD_FOLDER_URI).apply();
      notifyCloudBackupStatus(true,"Googleドライブとの同期を解除しました。スマホ内のデータはそのまま残ります。");
    }
    @JavascriptInterface public void saveJson(String json,String filename){
      if(json==null || json.length()>8*1024*1024){notifyCloudBackupStatus(false,"同期データが8MBを超えています。写真はクラウド同期対象外です。");return;}
      String raw=getSharedPreferences(PREFS,MODE_PRIVATE).getString(KEY_CLOUD_FOLDER_URI,null);
      if(raw==null){notifyCloudBackupStatus(false,"先にクラウド保存先を選択してください");return;}
      new Thread(() -> {
        try{
          Uri tree=Uri.parse(raw);
          String name="つばめタクシー日報_ChatGPT用データ.json";
          Uri fileUri=null;
          String parentId=android.provider.DocumentsContract.getTreeDocumentId(tree);
          Uri children=android.provider.DocumentsContract.buildChildDocumentsUriUsingTree(tree,parentId);
          String[] cols={android.provider.DocumentsContract.Document.COLUMN_DOCUMENT_ID,android.provider.DocumentsContract.Document.COLUMN_DISPLAY_NAME};
          try(android.database.Cursor cursor=getContentResolver().query(children,cols,null,null,null)){
            if(cursor!=null)while(cursor.moveToNext()){
              if(name.equals(cursor.getString(1))){
                fileUri=android.provider.DocumentsContract.buildDocumentUriUsingTree(tree,cursor.getString(0));
                break;
              }
            }
          }
          if(fileUri==null)fileUri=android.provider.DocumentsContract.createDocument(getContentResolver(),android.provider.DocumentsContract.buildDocumentUriUsingTree(tree,parentId),"application/json",name);
          if(fileUri==null)throw new IOException("クラウドフォルダにファイルを作成できません");
          try(OutputStream out=getContentResolver().openOutputStream(fileUri,"wt")){
            if(out==null)throw new IOException("クラウドファイルを開けません");
            out.write(json.getBytes("UTF-8"));out.flush();
          }
          notifyCloudBackupStatus(true,"日報データをクラウドに同期しました（写真は含みません）");
        }catch(Exception e){notifyCloudBackupStatus(false,"クラウド同期に失敗しました: "+e.getMessage());}
      }).start();
    }
  }

  private void syncLatestCloudBackup(){
    if(web==null)return;
    web.post(() -> web.evaluateJavascript("(function(){if(typeof buildCloudBackupJson==='function' && window.AndroidCloudBackupBridge){AndroidCloudBackupBridge.saveJson(buildCloudBackupJson(),'つばめタクシー日報_ChatGPT用データ.json');}})();",null));
  }
  private void notifyCloudBackupStatus(boolean ok,String message){
    String script="if(typeof cloudBackupStatus==='function')cloudBackupStatus("+ok+","+org.json.JSONObject.quote(message)+");";
    runOnUiThread(() -> {if(web!=null)web.evaluateJavascript(script,null);});
  }

  private class BackupBridge {
    @JavascriptInterface public void saveBackup(String json,String filename) {
      if(json==null || json.length()>350*1024*1024){
        showUpdateStatus("バックアップが大きすぎます。写真を整理してから再試行してください");return;
      }
      runOnUiThread(() -> {
        try{
          pendingBackupJson=json;
          pendingBackupName=(filename==null || filename.trim().isEmpty())?"taxi-backup.json":filename.replaceAll("[\\\\/:*?\"<>|]","_");
          Intent create=new Intent(Intent.ACTION_CREATE_DOCUMENT);
          create.addCategory(Intent.CATEGORY_OPENABLE);
          create.setType("application/json");
          create.putExtra(Intent.EXTRA_TITLE,pendingBackupName);
          startActivityForResult(create,CREATE_BACKUP_FILE);
        }catch(Exception e){pendingBackupJson=null;showUpdateStatus("保存先を開けませんでした: "+e.getMessage());}
      });
    }
  }

  private class ShareBridge {
    @JavascriptInterface public void shareImages(String payload) {
      try {
        org.json.JSONArray items=new org.json.JSONArray(payload);
        if(items.length()<1 || items.length()>9) throw new IllegalArgumentException("共有できるファイルは1〜9件です");
        File dir=new File(getCacheDir(),"shared");
        if(!dir.exists() && !dir.mkdirs()) throw new IOException("共有用フォルダを作成できません");
        File[] old=dir.listFiles(); if(old!=null) for(File f:old) try{f.delete();}catch(Exception ignored){}
        java.util.ArrayList<Uri> uris=new java.util.ArrayList<>();
        long total=0;
        for(int i=0;i<items.length();i++){
          org.json.JSONObject item=items.getJSONObject(i); String encoded=item.getString("data");
          total+=encoded.length();
          if(encoded.length()>28000000 || total>56000000) throw new IllegalArgumentException("ファイルの合計サイズが大きすぎます");
          byte[] bytes=Base64.decode(encoded,Base64.DEFAULT);
          if(bytes.length==0 || bytes.length>20*1024*1024) throw new IllegalArgumentException("ファイルサイズが上限を超えています");
          String name=item.optString("name","report_"+(i+1)+".dat").replaceAll("[^a-zA-Z0-9._-]","_");
          if(name.length()>100) name=name.substring(name.length()-100);
          File out=new File(dir,String.format(java.util.Locale.US,"%02d_%s",i+1,name));
          try(FileOutputStream stream=new FileOutputStream(out)){stream.write(bytes);stream.flush();}
          uris.add(FileProvider.getUriForFile(MainActivity.this,getPackageName()+".fileprovider",out));
        }
        Intent send=new Intent(Intent.ACTION_SEND_MULTIPLE); send.setType("*/*");
        send.putParcelableArrayListExtra(Intent.EXTRA_STREAM,uris);
        send.putExtra(Intent.EXTRA_TEXT,"添付したタクシー日報を日付・帳票種類ごとに読み取り、読めない値は推測せずnullにしてください。回答の最後にJSONコードブロックを1つ付けてください。同じ営業日の複数帳票はdocuments配列にまとめてください。営業日報はtype=sales、date、startTime、endTime、operatingCount、landingCount、dispatch、totalRevenue、salesを出力してください。営業明細はtype=detail、date、rows配列を出力してください。各行にはlineNo、boardTime、alightTime、duration、boardPlace、alightPlace、distance、dispatchLabel、cash、ticket、card、fare、isCancelledを含めてください。現収+チケット+カードまたはプリペイドを各行のfareにしてください。配車区分はつばめ、Uber、GO、DiDi、S.RIDE、迎を区別してください。");
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if(android.os.Build.VERSION.SDK_INT>=16){ android.content.ClipData clip=android.content.ClipData.newUri(getContentResolver(),"日報データ",uris.get(0)); for(int i=1;i<uris.size();i++) clip.addItem(new android.content.ClipData.Item(uris.get(i))); send.setClipData(clip); }
        runOnUiThread(() -> { try{startActivity(Intent.createChooser(send,"日報データを共有"));}catch(Exception e){Toast.makeText(MainActivity.this,"共有画面を開けませんでした",Toast.LENGTH_LONG).show();} });
      } catch(Exception e) { runOnUiThread(() -> Toast.makeText(MainActivity.this,"ファイルの共有に失敗しました："+e.getMessage(),Toast.LENGTH_LONG).show()); }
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
    activityResumed=false;
    stopOneShotLocation();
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
    if(!updateFailureDialogShown) {
      mainHandler.postDelayed(() -> {
        if(isFinishing() || updateFailureDialogShown) return;
        String pending=getSharedPreferences(PREFS,MODE_PRIVATE).getString(KEY_LAST_UPDATE_ERROR,null);
        if(pending!=null && !pending.trim().isEmpty()) showUpdateFailure(pending);
      },250);
    }
    activityResumed=true;
    locationFeatureEnabled=getSharedPreferences(PREFS,MODE_PRIVATE).getBoolean("location_feature_enabled",false);
    if(locationFeatureEnabled && hasLocationPermission())mainHandler.postDelayed(() -> startOneShotLocation(),700L);
    if(pendingWebPause!=null){
      mainHandler.removeCallbacks(pendingWebPause);
      pendingWebPause=null;
    }
    if(web!=null)web.onResume();
    // アプリを開いた／前面に戻した瞬間を、駅の次発検索の基準時刻としてWebViewへ通知する。
    if(webPageReady && web!=null) mainHandler.postDelayed(() -> {
      if(web!=null && webPageReady) web.evaluateJavascript(
          "if(window.onTsubameAppForeground)window.onTsubameAppForeground();",null);
    },500L);
    if(pendingUpdateApk!=null && android.os.Build.VERSION.SDK_INT>=26 && getPackageManager().canRequestPackageInstalls()) {
      File apk=pendingUpdateApk; pendingUpdateApk=null; promptInstallUpdate(apk,"更新版");
    }
  }

  @Override protected void onDestroy(){
    activityResumed=false;
    stopOneShotLocation();
    super.onDestroy();
  }

  @Override public void onBackPressed(){
    if(web!=null && web.canGoBack()) web.goBack(); else super.onBackPressed();
  }
}