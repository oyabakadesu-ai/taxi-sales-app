package jp.co.tsubame.taxi;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import android.content.Intent;
import android.net.Uri;
import android.view.*;

public class MainActivity extends Activity {
  private WebView web;
  private ValueCallback<Uri[]> upload;
  private static final int PICK_FILE = 42;
  @Override public void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().setStatusBarColor(android.graphics.Color.rgb(23,59,87));
    web = new WebView(this);
    web.setBackgroundColor(android.graphics.Color.rgb(243,246,248));
    WebSettings s=web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setDatabaseEnabled(true); s.setAllowFileAccess(true); s.setAllowContentAccess(true); s.setJavaScriptCanOpenWindowsAutomatically(true);
    web.setWebViewClient(new WebViewClient());
    web.setWebChromeClient(new WebChromeClient(){
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params){
        if(upload!=null) upload.onReceiveValue(null); upload=cb;
        Intent i=params.createIntent(); try { startActivityForResult(i,PICK_FILE); } catch(Exception e){ upload=null; return false; } return true;
      }
    });
    setContentView(web); web.loadUrl("file:///android_asset/www/index.html");
  }
  @Override protected void onActivityResult(int req,int result,Intent data){ super.onActivityResult(req,result,data); if(req==PICK_FILE && upload!=null){ Uri[] r=WebChromeClient.FileChooserParams.parseResult(result,data); upload.onReceiveValue(r); upload=null; } }
  @Override public void onBackPressed(){ if(web!=null && web.canGoBack()) web.goBack(); else super.onBackPressed(); }
}
