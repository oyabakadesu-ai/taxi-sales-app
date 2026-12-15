# Clean standalone APK rebuild

Purpose: regenerate the standalone Android APK for a clean reinstall after the previous app installation was removed.

- Application ID: `jp.co.tsubame.taxi`
- App label: `つばめタクシー日報`
- Current app version: `1.1.2` (versionCode 11)
- Build workflow: `.github/workflows/android-apk.yml`
- User data is intentionally not migrated; the app starts fresh after reinstall.
