from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
html = (ROOT / "android/app/src/main/assets/www/index.html").read_text(encoding="utf-8")
activity = (ROOT / "android/app/src/main/java/jp/co/tsubame/taxi/MainActivity.java").read_text(encoding="utf-8")
gradle = (ROOT / "android/app/build.gradle").read_text(encoding="utf-8")
manifest = (ROOT / "android/app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
gradle = (ROOT / "android/app/build.gradle").read_text(encoding="utf-8")
model_manager = (ROOT / "android/app/src/main/kotlin/jp/co/tsubame/taxi/ppocr/PpOcrv5ModelManager.kt").read_text(encoding="utf-8")

for value in (
    "Content-Security-Policy",
    "default-src 'self' data: blob:",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "createNativeMlKitWorker",
    "for(const mode of ['contrast','binary'])",
    "AndroidJapaneseOcrBridge.recognizeWithGeometry",
):
    if value not in html:
        raise SystemExit(f"Missing WebView/local OCR hardening: {value}")

if "confidence:85" in html or "参考精度" in html:
    raise SystemExit("ML Kit does not expose numeric confidence; do not display fabricated OCR accuracy")

for value in (
    "Tesseract",
    "tessdata.projectnaptha.com",
    "cdn.jsdelivr.net/npm",
    "PaddleOCR",
    "onnxruntime-web",
    "import('https://",
):
    if value.lower() in html.lower():
        raise SystemExit(f"External executable OCR dependency remains: {value}")

for value in (
    "WebViewAssetLoader",
    "https://appassets.androidplatform.net/assets/www/index.html",
    "shouldInterceptRequest",
    "shouldOverrideUrlLoading",
    "new LocationBridge().openExternalUrl",
    "isTrustedAppAssetUrl",
    'word.put("block_num",blockNumber);',
    'word.put("line_num",lineNumber);',
    "s.setAllowFileAccess(false);",
    "MIXED_CONTENT_NEVER_ALLOW",
    "setJavaScriptCanOpenWindowsAutomatically(false)",
    '!"https".equalsIgnoreCase(uri.getScheme())',
):
    if value not in activity:
        raise SystemExit(f"Missing Android WebView security control: {value}")

if "androidx.webkit:webkit:1.12.1" not in gradle:
    raise SystemExit("WebViewAssetLoader dependency is missing")
if "android.permission.REQUEST_INSTALL_PACKAGES" not in manifest or "PackageInstaller" not in activity:
    raise SystemExit("The official in-app updater flow was removed")
if "CloudBackupBridge" not in activity or "saveJson" not in activity or "saveBackup" not in activity:
    raise SystemExit("Google Drive or local backup support was removed")
if 'android:usesCleartextTraffic="false"' not in manifest:
    raise SystemExit("Cleartext network traffic is not disabled")

# PP-OCRv5 downloads immutable, checksum-pinned model assets only. The selected
# report photos and OCR output never enter this HTTP download path.
if 'https://models.ente.io/PP-OCRv5/' not in model_manager or 'requestMethod = "GET"' not in model_manager:
    raise SystemExit("PP-OCRv5 model download must use the pinned HTTPS model host and GET")
if 'MessageDigest.getInstance("SHA-256")' not in model_manager or 'verifySha256' not in model_manager:
    raise SystemExit("PP-OCRv5 model files must be SHA-256 verified before use")
if any(value in model_manager for value in ('requestMethod = "POST"', 'setDoOutput', 'outputStream', 'doOutput = true')):
    raise SystemExit("PP-OCRv5 model manager must never upload request bodies")
bridge_start = activity.find("private class PpOcrv5Bridge")
bridge_end = activity.find("// OpenCVによる帳票画像解析", bridge_start)
if bridge_start < 0 or bridge_end < 0:
    raise SystemExit("Local PP-OCRv5 Android bridge is missing")
pp_bridge = activity[bridge_start:bridge_end]
for value in ("Base64.decode", "BitmapFactory.decodeByteArray", "current.recognize(bitmap)", "AndroidPpOcrv5Bridge"):
    if value not in activity:
        raise SystemExit(f"PP-OCRv5 image processing path is missing: {value}")
if "HttpURLConnection" in pp_bridge or "new URL(" in pp_bridge:
    raise SystemExit("Report images must not be sent from the PP-OCRv5 bridge")
if "com.microsoft.onnxruntime:onnxruntime-android" not in gradle:
    raise SystemExit("ONNX Runtime Android dependency is missing")

print("WebView origin, CSP, ML Kit, local PP-OCRv5/ONNX model-only download, updater and backup security checks passed")
