# つばめタクシー日報 Android 署名設定

## 目的
今後の正式版APKを毎回同じ署名鍵で作り、Androidが同じアプリの更新として認識できるようにします。

## 重要な注意
- 署名鍵ファイルとパスワードは絶対にGitHubリポジトリへコミットしないでください。
- 署名鍵を紛失すると、将来の更新ができなくなるため、安全な場所に複数バックアップしてください。
- これまでのCI debug APKはビルドごとに異なるdebug鍵で署名されていました。新しいrelease鍵とは署名が一致しないため、現在インストール済みアプリへそのまま上書きできるとは限りません。
- データのバックアップ・復元を確認するまでは、現在のアプリをアンインストールしないでください。

## 1. 署名鍵を作成（PCが必要）
Android Studio/JDKのkeytoolが使えるPCで、次を実行します。パスワードは自分で決めて安全に保管してください。

```bash
keytool -genkeypair -v -keystore tsubame-release.jks -alias tsubame-release -keyalg RSA -keysize 2048 -validity 10000
```

## 2. Base64化
macOS/Linux:
```bash
base64 -w 0 tsubame-release.jks
```
Windows PowerShell:
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("tsubame-release.jks"))
```

## 3. GitHub Actions Secretsへ登録
リポジトリの Settings → Secrets and variables → Actions → New repository secret で、次の4項目を登録します。

| Secret名 | 値 |
|---|---|
| ANDROID_KEYSTORE_BASE64 | 2で出力したBase64文字列 |
| ANDROID_KEYSTORE_PASSWORD | 鍵作成時のキーストアパスワード |
| ANDROID_KEY_ALIAS | tsubame-release |
| ANDROID_KEY_PASSWORD | 鍵作成時のキーのパスワード |

## 4. ビルド
Secretsが揃うとGitHub Actionsがdebug APKに加えて署名済みrelease APKも生成します。Secretsが未設定でもdebug APKのCIビルドは継続します。

## 移行前の必須確認
現在のアプリ内「全データをバックアップ」でJSONバックアップを保存し、写真を含む復元テストを別環境で行ってから移行します。現在の端末のアプリは、移行手順が確定するまで削除しないでください。
