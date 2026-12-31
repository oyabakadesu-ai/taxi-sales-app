package jp.co.tsubame.taxi;

/**
 * Formats PackageInstaller failure extras without depending on newer Android APIs.
 * Kept Android-free so the diagnostic rules can be regression-tested with a plain JDK.
 */
final class InstallFailureDiagnostics {
  private InstallFailureDiagnostics() {}

  static String statusLabel(int status) {
    switch(status) {
      case 1: return "一般的なインストール失敗";
      case 2: return "Androidの検証機能または端末ポリシーによるブロック";
      case 3: return "インストール中断（ユーザー操作または検証処理の可能性。キャンセルとは断定できません）";
      case 4: return "APK形式・内容・署名の検証失敗";
      case 5: return "既存アプリとの競合";
      case 6: return "保存容量またはストレージの問題";
      case 7: return "端末との互換性の問題";
      case 8: return "インストール処理のタイムアウト";
      default: return "未分類のインストール失敗";
    }
  }

  static String legacyStatusLabel(int status) {
    switch(status) {
      case -22: return "パッケージ検証で拒否された、または端末設定が拒否のときに検証がタイムアウトした（検証担当アプリは未特定）";
      case -21: return "パッケージ検証タイムアウト";
      case -7: return "既存アプリと更新APKの署名が不一致";
      case -2: return "APK形式または内容が不正";
      default: return "";
    }
  }

  static String developerVerificationLabel(int reason) {
    switch(reason) {
      case 0: return "理由不明・検証側のタイムアウト等";
      case 1: return "検証時のネットワーク利用不可";
      case 2: return "開発者を確認できないとの検証結果";
      default: return "未定義の検証理由";
    }
  }

  static String format(int status, Integer legacyStatus, String statusMessage,
      String otherPackageName, Integer developerVerificationReason, Boolean liteVerificationPerformed) {
    StringBuilder out=new StringBuilder();
    out.append("Androidがアプリ更新を完了できませんでした。\n");
    out.append("結果コード: ").append(status).append(" (").append(statusLabel(status)).append(")");
    if(legacyStatus!=null) {
      out.append("\n旧形式コード: ").append(legacyStatus);
      String legacyLabel=legacyStatusLabel(legacyStatus);
      if(!legacyLabel.isEmpty()) out.append("（").append(legacyLabel).append("）");
    }
    if(otherPackageName!=null && !otherPackageName.trim().isEmpty())
      out.append("\n関連パッケージ: ").append(otherPackageName.trim());
    if(developerVerificationReason!=null) {
      out.append("\n開発者検証理由: ").append(developerVerificationReason)
          .append(" (").append(developerVerificationLabel(developerVerificationReason)).append(")");
    }
    if(liteVerificationPerformed!=null)
      out.append("\n簡易検証実施: ").append(liteVerificationPerformed.booleanValue()?"はい":"いいえ");
    if(statusMessage!=null && !statusMessage.trim().isEmpty())
      out.append("\nAndroid詳細: ").append(statusMessage.trim());
    return out.toString();
  }
}
