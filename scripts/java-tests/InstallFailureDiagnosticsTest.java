package jp.co.tsubame.taxi;

public final class InstallFailureDiagnosticsTest {
  private static void check(boolean condition,String message) {
    if(!condition) throw new AssertionError(message);
  }
  public static void main(String[] args) {
    String aborted=InstallFailureDiagnostics.format(3,null,"INSTALL_FAILED_VERIFICATION_FAILURE",null,null,null);
    check(aborted.contains("結果コード: 3"),"status must be retained");
    check(aborted.contains("中断"),"status 3 must be described as interrupted");
    check(!aborted.contains("キャンセルされました"),"status 3 must not be mislabeled as user cancellation");
    check(aborted.contains("キャンセルとは断定できません"),"status 3 ambiguity must be explicit");

    String blocked=InstallFailureDiagnostics.format(2,3,"blocked by verifier","com.android.packageinstaller",2,Boolean.TRUE);
    check(blocked.contains("Androidの検証機能"),"blocked status must identify verifier/device-policy block");
    check(blocked.contains("旧形式コード: 3"),"legacy status must be retained");
    check(blocked.contains("関連パッケージ: com.android.packageinstaller"),"other package must be retained");
    check(blocked.contains("開発者検証理由: 2"),"developer verification reason must be retained");
    check(blocked.contains("開発者を確認できない"),"developer verification reason must be decoded");
    check(blocked.contains("簡易検証実施: はい"),"lite verification flag must be retained");
    check(blocked.contains("blocked by verifier"),"raw Android detail must be retained");

    check(InstallFailureDiagnostics.developerVerificationLabel(1).contains("ネットワーク"),"network reason mapping");
    check(InstallFailureDiagnostics.developerVerificationLabel(99).contains("未定義"),"unknown future reason must remain visible");
    String minimal=InstallFailureDiagnostics.format(99,null,null,null,null,null);
    check(minimal.contains("未分類"),"unknown status must be handled");
    System.out.println("InstallFailureDiagnostics: all tests passed");
  }
}
