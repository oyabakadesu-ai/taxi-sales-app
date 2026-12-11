#!/usr/bin/env python3
"""Collect event listings from the nine configured official Nagoya-area venues.

The collector deliberately uses only Python's standard library. It preserves
previously published records when a venue cannot be fetched or an event is not
present in a partial page response; absence alone is never treated as a
cancellation.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

SOURCES = [
    ("バンテリンドーム ナゴヤ", "https://www.nagoya-dome.co.jp/sp/eventcalen.php"),
    ("IGアリーナ", "https://www.ig-arena.jp/events/"),
    ("愛知県武道館", "https://aichi-budo.sakura.ne.jp/event.html"),
    ("日本ガイシホール", "https://www.nespa.or.jp/sports-plaza/hall/event-schedule/concert.html"),
    ("愛知県芸術劇場", "https://www-stage.aac.pref.aichi.jp/event/"),
    ("Port Messe Nagoya", "https://portmesse.com/events/upcoming"),
    ("パロマ瑞穂スタジアム", "https://nagoya-grampus.jp/game/fixtures-results/"),
    ("Aichi Sky Expo", "https://www.aichiskyexpo.com/ase-event/"),
    ("Zepp Nagoya", "https://www.zepp.co.jp/hall/nagoya/schedule/"),
]
USER_AGENT = "TsubameTaxiEventCollector/1.0 (+https://github.com/oyabakadesu-ai/taxi-sales-app)"
BLOCK_TAGS = {"p", "div", "li", "tr", "td", "th", "h1", "h2", "h3", "h4", "article", "section", "br"}
DATE_PATTERNS = [
    re.compile(r"(?P<y>20\d{2})\s*[./年-]\s*(?P<m>\d{1,2})\s*[./月-]\s*(?P<d>\d{1,2})\s*日?"),
    re.compile(r"(?<!\d)(?P<m>\d{1,2})\s*[./月]\s*(?P<d>\d{1,2})\s*日?(?!\d)"),
]
TIME_RE = re.compile(r"(?:(?:開場|OPEN)\s*)?(?P<h>[01]?\d|2[0-3])[:：](?P<min>[0-5]\d)")
NOISE = re.compile(r"^(イベント|event|schedule|スケジュール|公演情報|開催日程|一覧|トップ|ホーム|お知らせ|アクセス|チケット|お問い合わせ|詳細|公式サイト)$", re.I)
CANCEL_RE = re.compile(r"開催中止|公演中止|イベント中止|中止となりました|中止のお知らせ|開催を中止")
POSTPONE_RE = re.compile(r"延期|開催を延期")
DATE_CHANGE_RE = re.compile(r"開催日変更|日程変更|開催日が変更|日程を変更|振替公演|開催日を変更")


class TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.lines: list[str] = []
        self.parts: list[str] = []
        self.json_ld: list[str] = []
        self._script_type = ""
        self._script_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_map = dict(attrs)
        if tag == "script":
            self._script_type = (attrs_map.get("type") or "").lower()
            self._script_parts = []
        elif tag in BLOCK_TAGS:
            self._flush()

    def handle_endtag(self, tag: str) -> None:
        if tag == "script":
            if "ld+json" in self._script_type:
                raw = "".join(self._script_parts).strip()
                if raw:
                    self.json_ld.append(raw)
            self._script_type = ""
            self._script_parts = []
        elif tag in BLOCK_TAGS:
            self._flush()

    def handle_data(self, data: str) -> None:
        if self._script_type:
            self._script_parts.append(data)
        else:
            value = re.sub(r"\s+", " ", data).strip()
            if value:
                self.parts.append(value)

    def _flush(self) -> None:
        if self.parts:
            line = " ".join(self.parts).strip()
            if line:
                self.lines.append(line)
            self.parts = []

    def close(self) -> None:
        super().close()
        self._flush()


def fetch_page(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml"})
    with urllib.request.urlopen(request, timeout=25) as response:
        if response.status != 200:
            raise RuntimeError(f"HTTP {response.status}")
        body = response.read(5 * 1024 * 1024 + 1)
        if len(body) > 5 * 1024 * 1024:
            raise RuntimeError("response exceeds 5 MiB safety limit")
        charset = response.headers.get_content_charset() or "utf-8"
        return body.decode(charset, errors="replace")


def month_bounds(today: date) -> tuple[date, date]:
    first = today.replace(day=1)
    if first.month == 12:
        next_month = first.replace(year=first.year + 1, month=1)
    else:
        next_month = first.replace(month=first.month + 1)
    return first, next_month - timedelta(days=1)


def parse_date(value: str, today: date) -> date | None:
    raw = str(value or "").strip()
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00")).date()
        return parsed
    except ValueError:
        pass
    for pattern in DATE_PATTERNS:
        match = pattern.search(raw)
        if not match:
            continue
        year = int(match.groupdict().get("y") or today.year)
        month, day = int(match.group("m")), int(match.group("d"))
        try:
            candidate = date(year, month, day)
        except ValueError:
            continue
        if not match.groupdict().get("y"):
            candidates = [date(y, month, day) for y in (today.year - 1, today.year, today.year + 1)
                          if valid_date(y, month, day)]
            if not candidates:
                continue
            candidate = min(candidates, key=lambda d: abs((d - today).days))
        return candidate
    return None


def valid_date(year: int, month: int, day: int) -> bool:
    try:
        date(year, month, day)
        return True
    except ValueError:
        return False


def classify(title: str, venue: str) -> str:
    if re.search(r"プロレス|格闘技|ボクシング|RIZIN|K-1", title, re.I):
        return "格闘技"
    if re.search(r"野球|サッカー|バスケ|スポーツ|競技会|大会|試合|リーグ|マラソン|グランパス|ドルフィンズ", title, re.I):
        return "スポーツ"
    if re.search(r"ライブ|コンサート|TOUR|ツアー|LIVE|FES|フェス|アイドル|ファンミーティング|オーケストラ|交響楽団|クラシック|吹奏楽|合唱|オペラ|バレエ|ミュージカル|演奏会", title, re.I):
        return "音楽"
    if re.search(r"展示会|見本市|EXPO|ショー|フェア|商談会|技術展|モーターショー", title, re.I):
        return "大型催事"
    if "Zepp Nagoya" in venue or "日本ガイシホール" in venue:
        return "音楽"
    if any(x in venue for x in ("バンテリンドーム", "IGアリーナ", "愛知県武道館", "パロマ瑞穂")):
        return "スポーツ"
    if venue in ("Port Messe Nagoya", "Aichi Sky Expo"):
        return "大型催事"
    return "催事"


def normalize_time(value: Any) -> str:
    if not value:
        return ""
    match = TIME_RE.search(str(value))
    if match:
        return f"{int(match.group('h')):02d}:{match.group('min')}"
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.strftime("%H:%M")
    except ValueError:
        return ""


def jsonld_events(raw_blocks: list[str], venue: str, source_url: str, today: date,
                  first: date, last: date, page_text: str) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for child in node:
                walk(child)
            return
        if not isinstance(node, dict):
            return
        kind = node.get("@type", [])
        kinds = [kind] if isinstance(kind, str) else kind
        if any(str(k).lower().endswith("event") for k in kinds):
            start_raw = node.get("startDate", "")
            event_date = parse_date(str(start_raw), today)
            title = str(node.get("name") or "").strip()
            if event_date and first <= event_date <= last and title:
                end_raw = node.get("endDate", "")
                end_date = parse_date(str(end_raw), today) if end_raw else event_date
                location = node.get("location")
                event_url = node.get("url") or source_url
                status_raw = str(node.get("eventStatus") or "")
                status = "cancelled" if "cancelled" in status_raw.lower() else ""
                context = page_text[max(0, page_text.find(title) - 180):page_text.find(title) + len(title) + 260] if title in page_text else ""
                if not status and context:
                    status = detect_status(context)
                found.append(make_record(
                    venue, title, event_date, event_url, normalize_time(node.get("doorTime")),
                    normalize_time(start_raw), normalize_time(end_raw), end_date, status
                ))
        for key, value in node.items():
            if key in ("@context", "@type"):
                continue
            if isinstance(value, (dict, list)):
                walk(value)

    for raw in raw_blocks:
        try:
            walk(json.loads(raw))
        except (json.JSONDecodeError, TypeError):
            continue
    return found


def detect_status(context: str) -> str:
    if CANCEL_RE.search(context):
        return "cancelled"
    if DATE_CHANGE_RE.search(context):
        return "date-changed"
    if POSTPONE_RE.search(context):
        return "postponed"
    return ""


def make_record(venue: str, title: str, event_date: date, url: str, opening: str,
                start: str, end: str, end_date: date, status: str = "") -> dict[str, Any]:
    category = classify(title, venue)
    return {
        "id": f"{event_date.isoformat()}|{venue}|{title}",
        "dateKey": event_date.isoformat(),
        "title": title,
        "venue": venue,
        "url": url,
        "category": category,
        "open": opening,
        "start": start,
        "end": end,
        "openStatus": "available" if opening else "unreadable",
        "startStatus": "available" if start else "unreadable",
        "endStatus": "available" if end else "unreadable",
        "periodStart": event_date.isoformat(),
        "periodEnd": end_date.isoformat(),
        "status": status,
        "priority": 0,
        "sourceUpdatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
    }


def text_events(lines: list[str], venue: str, source_url: str, today: date,
                first: date, last: date, full_text: str) -> list[dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}
    for index, line in enumerate(lines):
        event_date = parse_date(line, today)
        if not event_date or not first <= event_date <= last:
            continue
        context_lines = lines[max(0, index - 1):min(len(lines), index + 3)]
        context = " ".join(context_lines)
        title = line
        for pattern in DATE_PATTERNS:
            title = pattern.sub(" ", title, count=1)
        title = TIME_RE.sub(" ", title)
        title = re.sub(r"\b(?:OPEN|START|CLOSE)\b", " ", title, flags=re.I)
        title = re.sub(r"\s+", " ", title).strip(" ・|｜:：-")
        if not title or NOISE.match(title) or len(title) < 3:
            candidates = [x for x in context_lines if len(x) >= 4 and not NOISE.match(x)]
            title = candidates[-1] if candidates else ""
        title = re.sub(r"\s+", " ", title).strip(" ・|｜:：-")
        if not title or len(title) < 3 or len(title) > 180:
            continue
        if re.fullmatch(r"[\d\s:/年月日()（）曜日土日月火水木金]+", title):
            continue
        # Prefer the title segment following a date when the line contains a menu/calendar.
        title = re.sub(r"^(?:\d{1,2}月\d{1,2}日|\d{1,2}[./]\d{1,2})\s*", "", title)
        opening = ""
        open_match = re.search(r"(?:開場|OPEN)\s*([0-2]?\d[:：][0-5]\d)", context, re.I)
        if open_match:
            opening = normalize_time(open_match.group(1))
        times = [normalize_time(m.group(0)) for m in TIME_RE.finditer(context)]
        start = times[-1] if times else ""
        end = ""
        range_match = re.search(r"([0-2]?\d[:：][0-5]\d)\s*[～〜~\-－]\s*([0-2]?\d[:：][0-5]\d)", context)
        if range_match:
            start, end = normalize_time(range_match.group(1)), normalize_time(range_match.group(2))
        if opening and start == opening and len(times) > 1:
            start = times[1]
        status = detect_status(context)
        record = make_record(venue, title, event_date, source_url, opening, start, end, event_date, status)
        found[record["id"]] = record
    return list(found.values())


def load_previous(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        records = data.get("events", []) if isinstance(data, dict) else []
        return [x for x in records if isinstance(x, dict) and x.get("dateKey") and x.get("title") and x.get("venue")]
    except (OSError, json.JSONDecodeError):
        print(f"WARNING: cannot read previous data {path}; preserving no records from that file", file=sys.stderr)
        return []


def merge_records(previous: list[dict[str, Any]], fresh: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged = {str(x.get("id") or f"{x.get('dateKey')}|{x.get('venue')}|{x.get('title')}"): dict(x) for x in previous}
    for item in fresh:
        key = item["id"]
        old = merged.get(key, {})
        for field in ("open", "start", "end", "url", "category", "periodStart", "periodEnd"):
            if not item.get(field) and old.get(field):
                item[field] = old[field]
        if not item.get("status") and old.get("status"):
            item["status"] = old["status"]
        for field in ("openStatus", "startStatus", "endStatus"):
            if item.get(field) in ("", "unreadable") and old.get(field) == "available" and not item.get(field.replace("Status", "")):
                item[field] = old[field]
        merged[key] = item
    return sorted(merged.values(), key=lambda x: (str(x.get("dateKey")), str(x.get("venue")), str(x.get("title"))))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="events")
    parser.add_argument("--date", help="Override local date (YYYY-MM-DD), primarily for controlled operations")
    args = parser.parse_args()
    today = date.fromisoformat(args.date) if args.date else date.today()
    first, last = month_bounds(today)
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    output_file = output_dir / f"{today.year:04d}" / f"{today.month:02d}.json"
    output_file.parent.mkdir(parents=True, exist_ok=True)
    previous = load_previous(output_file)
    fresh: list[dict[str, Any]] = []
    successes = 0
    failures: list[str] = []
    for venue, url in SOURCES:
        try:
            html = fetch_page(url)
            extractor = TextExtractor()
            extractor.feed(html)
            extractor.close()
            text = " ".join(extractor.lines)
            records = jsonld_events(extractor.json_ld, venue, url, today, first, last, text)
            if not records:
                records = text_events(extractor.lines, venue, url, today, first, last, text)
            fresh.extend(records)
            successes += 1
            print(f"OK {venue}: {len(records)} event(s)")
        except (OSError, urllib.error.URLError, TimeoutError, RuntimeError, ValueError) as exc:
            failures.append(f"{venue}: {exc}")
            print(f"ERROR {venue}: {exc}", file=sys.stderr)
        time.sleep(0.4)

    # Do not replace a previously published month when every source is unavailable.
    if successes == 0 and previous:
        print("All official sources failed; previous monthly data left untouched.", file=sys.stderr)
        return 2
    merged = merge_records(previous, fresh)
    payload = {
        "schemaVersion": 1,
        "month": f"{today.year:04d}-{today.month:02d}",
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "sourceSuccessCount": successes,
        "sourceCount": len(SOURCES),
        "partial": successes != len(SOURCES),
        "failures": failures,
        "events": merged,
    }
    output_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    index_path = Path(args.output) / "index.json"
    index_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        index_data = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"schemaVersion": 1, "months": []}
    except json.JSONDecodeError:
        index_data = {"schemaVersion": 1, "months": []}
    months = set(index_data.get("months", []))
    months.add(payload["month"])
    index_data.update({"schemaVersion": 1, "updatedAt": payload["generatedAt"], "months": sorted(months)})
    index_path.write_text(json.dumps(index_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {output_file}: {len(merged)} event(s), {successes}/{len(SOURCES)} sources.")
    return 0 if successes else 2


if __name__ == "__main__":
    raise SystemExit(main())
