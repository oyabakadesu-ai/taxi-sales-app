#!/usr/bin/env python3
"""Diagnose official venue source responses without bypassing access controls."""
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse, urlunparse
from urllib.request import HTTPRedirectHandler, Request, build_opener
import json
import os
import re
import sys
import time

HTML_PATH = Path("android/app/src/main/assets/www/index.html")
EXPECTED = [
    ("IGアリーナ", "https://www.ig-arena.jp/events/", (r"/events/", r"20\d{2}", r"イベント|EVENTS")),
    ("バンテリンドーム ナゴヤ", "https://www.nagoya-dome.co.jp/sp/eventcalen.php", (r"イベントカレンダー", r"開場", r"開始")),
    ("Port Messe Nagoya", "https://portmesse.com/events", (r"イベント", r"20\d{2}", r"MERRY ROCK|イベント")),
    ("Aichi Sky Expo", "https://www.aichiskyexpo.com/ase-event/", (r"イベント情報|イベント", r"20\d{2}", r"event")),
    ("クロコくんホール", "https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html", (r"コンサート等イベント情報|イベント名", r"開場[:：]|開演[:：]", r"20\d{2}年\s*\d{1,2}月")),
    ("Zepp Nagoya", "https://www.zepp.co.jp/hall/nagoya/schedule/", (r"SCHEDULE", r"\[OPEN\]", r"\[START\]")),
    ("COMTEC PORTBASE", "https://portbase.co.jp/schedule/", (r"EVENT LIST|公演一覧|SCHEDULE", r"20\d{2}", r"公演|ライブ")),
    ("Niterra日本特殊陶業市民会館", "https://nagoya-shimin.hall-info.jp/kaikan/event/", (r"公演イベント情報|イベントカレンダー", r"2026年12月|2027年1月", r"Niterra日本特殊陶業市民会館")),
    ("センチュリーホール", "https://nagoya-congress-center.jp/", (r"センチュリーホール", r"改修中|休場期間|大規模改修")),
]
SAFE_HEADERS = ("content-type", "content-length", "date", "server", "location", "retry-after", "via", "cf-ray", "x-cache", "x-served-by", "x-request-id", "cache-control")
CHALLENGES = (
    ("cloudflare_challenge", r"cf-chl-|cf-turnstile|challenge-platform|cloudflare ray id"),
    ("captcha", r"captcha|recaptcha|hcaptcha"),
    ("human_verification", r"checking your browser|verify you are human|人間であることを確認|本人確認"),
    ("access_denied_page", r"access denied|アクセスを拒否|forbidden"),
)

class PageProbe(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags, self.text_parts, self.title_parts = {}, [], []
        self.in_title = False
        self.skip_depth = 0
    def handle_starttag(self, tag, attrs):
        self.tags[tag] = self.tags.get(tag, 0) + 1
        if tag.lower() in ("script", "style"):
            self.skip_depth += 1
        if tag.lower() == "title": self.in_title = True
    def handle_endtag(self, tag):
        if tag.lower() in ("script", "style") and self.skip_depth:
            self.skip_depth -= 1
        if tag.lower() == "title": self.in_title = False
    def handle_data(self, data):
        if self.skip_depth:
            return
        value = data.strip()
        if value:
            self.text_parts.append(value)
            if self.in_title: self.title_parts.append(value)

class TraceRedirect(HTTPRedirectHandler):
    def __init__(self): self.hops = []
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        self.hops.append({"status": int(code), "from": safe_url(req.full_url), "to": safe_url(newurl)})
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def safe_url(value):
    try:
        p = urlparse(value)
        return urlunparse((p.scheme, p.netloc, p.path, "", "", ""))
    except Exception: return "[invalid-url]"

def safe_excerpt(value, limit=320):
    text = re.sub(r"(?is)<script\b.*?</script>|<style\b.*?</style>", " ", value or "")
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    text = re.sub(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[email]", text)
    text = re.sub(r"(?<!\d)(?:\+81[- ]?)?0\d{1,4}[- ]?\d{1,4}[- ]?\d{3,4}(?!\d)", "[phone]", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]

def challenge_reasons(page, visible_text=""):
    # Script bundles often contain captcha/denial strings even on normal pages.
    # Only treat user-visible challenge text as proof, except for explicit
    # Cloudflare interstitial markers that are specific to the response body.
    visible = visible_text or ""
    reasons = []
    if re.search(r"cf-chl-|challenge-platform", page or "", re.I) or re.search(
        r"just a moment|checking your browser|verify you are human", visible, re.I
    ):
        reasons.append("cloudflare_challenge")
    if re.search(r"captcha|recaptcha|hcaptcha|ロボットではないことを確認", visible, re.I):
        reasons.append("captcha")
    if re.search(r"checking your browser|verify you are human|人間であることを確認|本人確認", visible, re.I):
        reasons.append("human_verification")
    if re.search(r"access denied|アクセスを拒否|forbidden", visible, re.I):
        reasons.append("access_denied_page")
    return reasons

def classify_response(status, page, content_type, requested_url, final_url, visible_text=""):
    if status == 403: return "HTTP_403"
    if status == 429: return "HTTP_429"
    if status != 200: return "HTTP_OTHER_STATUS"
    reasons = challenge_reasons(page, visible_text)
    if reasons: return "HTTP_200_CHALLENGE"
    if "text/html" not in (content_type or "").lower() and "application/xhtml+xml" not in (content_type or "").lower(): return "UNEXPECTED_CONTENT_TYPE"
    requested_host = urlparse(requested_url).netloc.lower().removeprefix("www.")
    final_host = urlparse(final_url).netloc.lower().removeprefix("www.")
    if final_host != requested_host: return "REDIRECT_OUTSIDE_REGISTERED_HOST"
    if len(page or "") < 1000: return "RESPONSE_TOO_SHORT"
    return "HTTP_200_UNCLASSIFIED"

def safe_headers(headers):
    out = {}
    for key, value in (headers.items() if headers else []):
        if key.lower() in SAFE_HEADERS:
            out[key.lower()] = str(value)[:240]
    return out

def check_source(venue, url, signatures):
    started = time.monotonic()
    trace = TraceRedirect()
    request = Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
    })
    opener = build_opener(trace)
    response = None
    error = None
    try:
        response = opener.open(request, timeout=25)
    except HTTPError as exc:
        response, error = exc, exc
    except (URLError, TimeoutError, OSError) as exc:
        error = exc
    if response is None:
        reason = getattr(error, "reason", None) or error
        if isinstance(reason, (TimeoutError, socket.timeout)):
            state = "FETCH_TIMEOUT"
        elif isinstance(reason, ssl.SSLError):
            state = "TLS_FAILURE"
        elif isinstance(reason, socket.gaierror):
            state = "DNS_FAILURE"
        else:
            state = "NETWORK_FAILURE"
        message = str(reason or "unknown network error") or type(error).__name__
        elapsed = round((time.monotonic() - started) * 1000)
        return {"venue": venue, "requested_url": safe_url(url), "redirect_chain": trace.hops,
                "elapsed_ms": elapsed, "state": state,
                "error_type": type(reason).__name__ if reason else type(error).__name__,
                "error_message": safe_excerpt(message, 180)}
    try:
        status = int(getattr(response, "status", response.getcode()))
        final_url = response.geturl()
        headers = safe_headers(response.headers)
        body = response.read(2_000_000)
    finally:
        response.close()
    elapsed = round((time.monotonic() - started) * 1000)
    record = {"venue": venue, "requested_url": safe_url(url), "redirect_chain": trace.hops, "elapsed_ms": elapsed}
    charset = "utf-8"
    content_type = headers.get("content-type", "")
    match = re.search(r"charset\\s*=\\s*['\\"]?([\\w.-]+)", content_type, re.I)
    if match: charset = match.group(1)
    page = body.decode(charset, errors="replace")
    probe = PageProbe(); probe.feed(page)
    visible = " ".join(probe.text_parts)
    title = " ".join(probe.title_parts)[:180]
    state = classify_response(status, page, content_type, url, final_url, visible)
    reasons = challenge_reasons(page, visible)
    missing = []
    if state == "HTTP_200_UNCLASSIFIED":
        combined = page + " " + visible
        missing = [pattern for pattern in signatures if not re.search(pattern, combined, re.I)]
        if missing: state = "PAGE_SIGNATURE_MISMATCH"
        elif venue != "センチュリーホール" and not re.search(r"20\\d{2}\\s*(?:年|[./-])\\s*\\d{1,2}|20\\d{2}\\s+\\d{1,2}[./]\\d{1,2}|\\d{1,2}月\\d{1,2}日|\\d{1,2}/\\d{1,2}|\\d{1,2}月\\d{1,2}\\s+20\\d{2}", visible): state = "NO_DATED_SCHEDULE_TEXT"
        elif venue == "センチュリーホール" and not re.search(r"改修中|休場期間|大規模改修", visible): state = "CLOSURE_STATE_NOT_FOUND"
        else: state = "PASS"
    record.update(state=state, http_status=status, final_url=safe_url(final_url), response_headers=headers,
                  content_type=content_type, html_title=title, challenge_reasons=reasons,
                  body_excerpt=safe_excerpt(visible), html_chars=len(page), visible_chars=len(visible),
                  link_count=probe.tags.get("a", 0), missing_signatures=missing)
    return record

def self_test():
    assert classify_response(403, "", "text/html", "https://a.test/", "https://a.test/") == "HTTP_403"
    assert classify_response(429, "", "text/html", "https://a.test/", "https://a.test/") == "HTTP_429"
    assert classify_response(200, "<html>cf-chl- challenge-platform</html>", "text/html", "https://a.test/", "https://a.test/") == "HTTP_200_CHALLENGE"
    assert classify_response(200, "<html>" + "x"*1200 + "</html>", "text/html", "https://a.test/", "https://b.test/") == "REDIRECT_OUTSIDE_REGISTERED_HOST"
    assert classify_response(503, "", "text/html", "https://a.test/", "https://a.test/") == "HTTP_OTHER_STATUS"
    assert challenge_reasons("<title>Verify you are human</title>", "Verify you are human") == ["cloudflare_challenge", "human_verification"]
    assert not challenge_reasons("<script>captcha access denied</script><html><body>普通のイベント一覧</body></html>", "普通のイベント一覧"), "script-only captcha strings must not create a false challenge"
    probe = PageProbe(); probe.feed("<html><script>captcha secret</script><body>公開イベント一覧</body></html>")
    assert "captcha" not in " ".join(probe.text_parts) and "公開イベント一覧" in " ".join(probe.text_parts), "script text must not leak into visible body excerpt"
    assert "[email]" in safe_excerpt("Contact a@example.com")
    assert "[phone]" in safe_excerpt("090-1234-5678")
    assert "token" not in safe_url("https://a.test/path?token=secret#x")
    class FixtureHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/r1":
                self.send_response(302); self.send_header("Location", "/r2"); self.end_headers()
            elif self.path == "/r2":
                self.send_response(301); self.send_header("Location", "/blocked"); self.end_headers()
            else:
                self.send_response(403); self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("X-Request-Id", "fixture-request"); self.end_headers()
                self.wfile.write(b"<html><title>Denied</title><body>Access denied</body></html>")
        def log_message(self, *_args): pass
    server = HTTPServer(("127.0.0.1", 0), FixtureHandler)
    thread = Thread(target=server.serve_forever, daemon=True); thread.start()
    try:
        result = check_source("fixture", f"http://127.0.0.1:{server.server_port}/r1", ())
        assert result["state"] == "HTTP_403", result
        assert [hop["status"] for hop in result["redirect_chain"]] == [302, 301], result
        assert result["response_headers"].get("x-request-id") == "fixture-request", result
    finally:
        server.shutdown(); thread.join(); server.server_close()
    print("Event source diagnostic self-tests passed (403/429/200 challenge/redirect-chain/headers/redaction)")

def main():
    if "--self-test" in sys.argv:
        self_test(); return
    html = HTML_PATH.read_text(encoding="utf-8")
    registry = re.search(r"const NAGOYA_VENUE_SOURCES=\[(.*?)\];", html, re.S)
    if not registry: raise SystemExit("NAGOYA_VENUE_SOURCES registry was not found")
    actual = re.findall(r"\{venue:'([^']+)',url:'([^']+)'\}", registry.group(1))
    if actual != [(name, url) for name, url, _ in EXPECTED]: raise SystemExit("App official source URLs differ from live-test allowlist")
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(lambda item: check_source(*item), EXPECTED))
    for item in results:
        print(json.dumps(item, ensure_ascii=False, sort_keys=True))
        print(f"{'PASS' if item['state']=='PASS' else 'UNVERIFIED'} {item['venue']}: {item['state']} (HTTP {item.get('http_status','n/a')}, {item['elapsed_ms']} ms)")
    passed = sum(item["state"] == "PASS" for item in results)
    lines = ["### Official event source diagnostics", "", f"- Verified responses: **{passed}/{len(results)}**", "", "| Venue | State | HTTP | ms | Title / reason |", "|---|---|---:|---:|---|"]
    for item in results:
        reason = ", ".join(item.get("challenge_reasons", [])) or item.get("error_message", "") or item.get("html_title", "")
        lines.append(f"| {item['venue']} | {item['state']} | {item.get('http_status','—')} | {item['elapsed_ms']} | {reason.replace('|','/')} |")
    lines += ["", "HTTP_403, HTTP_429 and HTTP_200_CHALLENGE are separate states. Diagnostic requests do not bypass access controls."]
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as output: output.write("\n".join(lines) + "\n")
    print(f"Live source diagnostic complete: {passed} verified, {len(results)-passed} unverified. Unverified sources do not fail offline parser tests.")

if __name__ == "__main__": main()
