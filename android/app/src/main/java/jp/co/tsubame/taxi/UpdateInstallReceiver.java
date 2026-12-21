package jp.co.tsubame.taxi;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

/** Receives and preserves the definitive Android package installation result. */
public class UpdateInstallReceiver extends BroadcastReceiver {
  public static final String ACTION_INSTALL_STATUS = "jp.co.tsubame.taxi.UPDATE_INSTALL_STATUS";
  private static final String PREFS = "tsubame_auto_update";
  private static final String KEY_LAST_UPDATE_ERROR = "last_update_error";
  // These extras are not public on every Android release. Read by their stable wire names
  // so Android 10 remains compatible and newer systems can provide additional diagnostics.
  private static final String EXTRA_LEGACY_STATUS = "android.content.pm.extra.LEGACY_STATUS";
  private static final String EXTRA_DEVELOPER_VERIFICATION_FAILURE_REASON =
      "android.content.pm.extra.DEVELOPER_VERIFICATION_FAILURE_REASON";
  private static final String EXTRA_DEVELOPER_VERIFICATION_LITE_PERFORMED =
      "android.content.pm.extra.DEVELOPER_VERIFICATION_LITE_PERFORMED";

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

    Integer legacyStatus=intent.hasExtra(EXTRA_LEGACY_STATUS)
        ?Integer.valueOf(intent.getIntExtra(EXTRA_LEGACY_STATUS,Integer.MIN_VALUE)):null;
    String otherPackage=intent.getStringExtra(PackageInstaller.EXTRA_OTHER_PACKAGE_NAME);
    Integer developerReason=intent.hasExtra(EXTRA_DEVELOPER_VERIFICATION_FAILURE_REASON)
        ?Integer.valueOf(intent.getIntExtra(EXTRA_DEVELOPER_VERIFICATION_FAILURE_REASON,Integer.MIN_VALUE)):null;
    Boolean liteVerification=intent.hasExtra(EXTRA_DEVELOPER_VERIFICATION_LITE_PERFORMED)
        ?Boolean.valueOf(intent.getBooleanExtra(EXTRA_DEVELOPER_VERIFICATION_LITE_PERFORMED,false)):null;

    String message=InstallFailureDiagnostics.format(status,legacyStatus,detail,otherPackage,
        developerReason,liteVerification);
    saveFailure(context,message);
    Toast.makeText(context,"アプリ更新に失敗しました。診断情報を保存しました。",Toast.LENGTH_LONG).show();
  }

  private void saveFailure(Context context,String message) {
    SharedPreferences prefs=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE);
    prefs.edit().putString(KEY_LAST_UPDATE_ERROR,message).commit();
    android.util.Log.e("TsubameUpdater",message);
  }
}
