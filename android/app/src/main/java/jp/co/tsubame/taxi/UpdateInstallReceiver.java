package jp.co.tsubame.taxi;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

/** Receives the definitive Android package installation result for an in-app update. */
public class UpdateInstallReceiver extends BroadcastReceiver {
  public static final String ACTION_INSTALL_STATUS = "jp.co.tsubame.taxi.UPDATE_INSTALL_STATUS";
  private static final String PREFS = "tsubame_auto_update";
  private static final String KEY_LAST_UPDATE_ERROR = "last_update_error";

  @Override public void onReceive(Context context, Intent intent) {
    if(intent==null || !ACTION_INSTALL_STATUS.equals(intent.getAction())) return;
    int status=intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
    String detail=intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
    if(status==PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent confirmation=intent.getParcelableExtra(Intent.EXTRA_INTENT);
      if(confirmation!=null) {
        confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(confirmation);
      } else {
        saveFailure(context,"Androidのインストール確認画面を開けませんでした。STATUS_PENDING_USER_ACTION");
      }
      return;
    }
    if(status==PackageInstaller.STATUS_SUCCESS) {
      context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit()
          .remove(KEY_LAST_UPDATE_ERROR).apply();
      Toast.makeText(context,"つばめタクシー日報の更新が完了しました",Toast.LENGTH_LONG).show();
      return;
    }
    String reason=reasonFor(status);
    String message="Androidがアプリ更新を拒否しました。\n結果コード: "+status+" ("+reason+")";
    if(detail!=null && !detail.trim().isEmpty()) message+="\nAndroidの詳細: "+detail;
    saveFailure(context,message);
    Toast.makeText(context,"アプリ更新に失敗しました。アプリを開いて詳細を確認してください。",Toast.LENGTH_LONG).show();
  }

  private void saveFailure(Context context,String message) {
    SharedPreferences prefs=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE);
    prefs.edit().putString(KEY_LAST_UPDATE_ERROR,message).commit();
    android.util.Log.e("TsubameUpdater",message);
  }

  private String reasonFor(int status) {
    switch(status) {
      case PackageInstaller.STATUS_FAILURE_BLOCKED: return "インストールがブロックされました";
      case PackageInstaller.STATUS_FAILURE_ABORTED: return "インストールが中断またはキャンセルされました";
      case PackageInstaller.STATUS_FAILURE_INVALID: return "APKの形式または内容が無効です";
      case PackageInstaller.STATUS_FAILURE_CONFLICT: return "既存アプリとの競合（署名・共有UID・パッケージ競合など）";
      case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE: return "端末またはAndroidバージョンとの互換性がありません";
      case PackageInstaller.STATUS_FAILURE_STORAGE: return "端末の空き容量が不足しています";
      case PackageInstaller.STATUS_FAILURE: return "Android側でインストールに失敗しました";
      default: return "その他のインストールエラー";
    }
  }
}
