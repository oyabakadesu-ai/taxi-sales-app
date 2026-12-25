const fs=require('fs'),assert=require('assert');
const p='android/app/src/main/assets/www/mlkit-evaluation.js',s=fs.readFileSync(p,'utf8');
assert(s.includes('AndroidJapaneseOcrBridge.recognizeWithGeometry'));
assert(s.includes('__nativeOcrCallbacks'));
assert(s.includes('端末内処理'));
assert(s.includes('ML Kit Japanese Text Recognition 16.0.1'));
assert(!/\b(fetch|XMLHttpRequest|sendBeacon)\b/.test(s),'network upload API must not be used');
assert(!/https?:\/\//.test(s),'evaluation module must not contain external URLs');
console.log('Local ML Kit evaluation privacy/bridge contract passed');