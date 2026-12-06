#!/usr/bin/env python3
"""Extract Nagoya's last Shinkansen stop times from JR Central's searchable official timetable PDF."""
import json
import re
import urllib.request
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "android/app/src/main/assets/www/shinkansen-last-arrivals.generated.js"
PDF_URL = "https://railway.jr-central.co.jp/pwd/_pdf/N700S-every.pdf"
SOURCE_PAGE = "https://global.jr-central.co.jp/en/info/timetable/"
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.147)"

STATIONS = {
    "東京": ("東京", "tokyo"),
    "品川": ("品川", "shinagawa"),
    "新横浜": ("新横浜", "shinyokohama"),
    "小田原": ("小田原", "odawara"),
    "熱海": ("熱海", "atami"),
    "三島": ("三島", "mishima"),
    "新富士": ("新富士", "shinf uji"),
    "静岡": ("静岡", "shizuoka"),
    "掛川": ("掛川", "kakegawa"),
    "浜松": ("浜松", "hamamatsu"),
    "豊橋": ("豊橋", "toyohashi"),
    "三河安城": ("三河安城", "mikawaanjo"),
    "名古屋": ("名古屋", "nagoya"),
    "岐阜羽島": ("岐阜羽島", "gifuhashima"),
    "米原": ("米原", "maibara"),
    "京都": ("京都", "kyoto"),
    "新大阪": ("新大阪", "shinosaka"),
    "新神戸": ("新神戸", "shinkobe"),
    "西明石": ("西明石", "nishiakashi"),
    "姫路": ("姫路", "himeji"),
    "相生": ("相生", "aioi"),
    "岡山": ("岡山", "okayama"),
    "新倉敷": ("新倉敷", "shinkurashiki"),
    "福山": ("福山", "fukuyama"),
    "新尾道": ("新尾道", "shinon omichi"),
    "三原": ("三原", "mihara"),
    "東広島": ("東広島", "higashihiroshima"),
    "広島": ("広島", "hiroshima"),
    "新岩国": ("新岩国", "shiniwakuni"),
    "徳山": ("徳山", "tokuyama"),
    "新山口": ("新山口", "shinyamaguchi"),
    "厚狭": ("厚狭", "asa"),
    "新下関": ("新下関", "sh inshimonoseki"),
    "小倉": ("小倉", "kokura"),
    "博多": ("博多", "hakata"),
    "新鳥栖": ("新鳥栖", "shintosu"),
    "久留米": ("久留米", "kurume"),
    "筑後船小屋": ("筑後船小屋", "chikugofunagoya"),
    "新大牟田": ("新大牟田", "shin omuta"),
    "新玉名": ("新玉名", "shintamana"),
    "熊本": ("熊本", "kumamoto"),
    "新八代": ("新八代", "shinyatsushiro"),
    "新水俣": ("新水俣", "shinminamata"),
    "出水": ("出水", "izumi"),
    "川内": ("川内", "sendai"),
    "鹿児島中央": ("鹿児島中央", "kagoshimachuo"),
}
TOKYO_SIDE = {"東京", "品川", "新横浜", "小田原", "熱海", "三島", "新富士", "静岡", "掛川", "浜松", "豊橋", "三河安城"}
OSAKA_SIDE = {"岐阜羽島", "米原", "京都", "新大阪", "新神戸", "西明石", "姫路", "相生", "岡山", "新倉敷", "福山", "新尾道", "三原", "東広島", "広島", "新岩国", "徳山", "新山口", "厚狭", "新下関", "小倉", "博多", "新鳥栖", "久留米", "筑後船小屋", "新大牟田", "新玉名", "熊本", "新八代", "新水俣", "出水", "川内", "鹿児島中央"}
TRAIN_RE = re.compile(r"(のぞみ|ひかり|こだま|みずほ|さくら|つばめ)\s*\d+")


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as response:
        return response.read()


def norm(value):
    return re.sub(r"[\s　・･/‐‑‒–—−-]", "", str(value or "")).lower()


def parse_time(text):
    value = str(text or "").strip()
    m = re.fullmatch(r"(\d{1,2}):(\d{2})", value)
    if m:
        hour, minute = int(m.group(1)), int(m.group(2))
    else:
        digits = re.sub(r"\D", "", value)
        if not re.fullmatch(r"\d{3,4}", digits):
            return None
        hour, minute = int(digits[:-2]), int(digits[-2:])
    if hour > 23 or minute > 59:
        return None
    return hour * 60 + minute + (1440 if hour == 0 else 0)


def fmt(value):
    value %= 1440
    return f"{value // 60:02d}:{value % 60:02d}"


def extract_rows(page):
    spans = []
    for block in page.get_text("dict").get("blocks", []):
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                text = str(span.get("text", "")).strip()
                if not text:
                    continue
                x0, y0, x1, y1 = span["bbox"]
                spans.append({"x": (x0 + x1) / 2, "y": (y0 + y1) / 2, "text": text})
    spans.sort(key=lambda s: (s["y"], s["x"]))
    rows = []
    for span in spans:
        row = next((r for r in reversed(rows) if abs(r["y"] - span["y"]) <= 2.5), None)
        if row is None:
            row = {"y": span["y"], "spans": []}
            rows.append(row)
        row["spans"].append(span)
    for row in rows:
        row["spans"].sort(key=lambda s: s["x"])
        row["text"] = "".join(s["text"] for s in row["spans"])
    return rows


def page_direction(page, page_count):
    content = norm(page.get_text("text"))
    if "東京⇒新大阪" in content or "tokyo→shinosaka" in content:
        return "tokyo"
    if "鹿児島中央⇒博多⇒新大阪⇒東京" in content or "kagoshimachuo→hakata→shinosaka→tokyo" in content:
        return "osaka"
    # The official PDF is split into two direction sections. If its route title
    # is rendered as artwork rather than text, use the page's half of the PDF.
    return "tokyo" if page.number < max(1, page_count / 2) else "osaka"


def station_name_for_span(text):
    value = norm(text)
    for jp, aliases in STATIONS.items():
        if norm(jp) in value:
            return jp
        alias = norm(aliases[1])
        if alias and alias in value:
            return jp
    return None


def station_header(rows, direction):
    approach = TOKYO_SIDE if direction == "tokyo" else OSAKA_SIDE
    best = None
    best_count = 0
    for row in rows:
        found = {}
        for span in row["spans"]:
            station = station_name_for_span(span["text"])
            if station:
                found[station] = span["x"]
        count = len(found)
        if "名古屋" in found and len(found.keys() & (approach | {"名古屋"})) >= 4 and count > best_count:
            best, best_count = found, count
    if not best:
        return None
    return best


def nearest_cell_text(row, x, tolerance=22):
    candidates = [s for s in row["spans"] if abs(s["x"] - x) <= tolerance]
    return "".join(s["text"] for s in candidates)


def nearest_time(row, x, tolerance=22):
    candidates = []
    for span in row["spans"]:
        if abs(span["x"] - x) > tolerance:
            continue
        value = parse_time(span["text"])
        if value is not None:
            candidates.append((abs(span["x"] - x), value))
    return min(candidates)[1] if candidates else None


def header_positions(rows):
    header = None
    for row in rows:
        text = norm(row["text"])
        if "列車名" in text and "運転日注意" in text and "行先" in text:
            header = row
            break
    if not header:
        return None, None
    run_x = next((s["x"] for s in header["spans"] if "運転日注意" in norm(s["text"])), None)
    dest_x = next((s["x"] for s in header["spans"] if "行先" in norm(s["text"])), None)
    return run_x, dest_x


def parse_direction(page, direction):
    rows = extract_rows(page)
    station_x = station_header(rows, direction)
    run_x, dest_x = header_positions(rows)
    if not station_x or "名古屋" not in station_x:
        print("JR Central Shinkansen header diagnostic:", direction, "page", page.number, "rows", [r["text"][:80] for r in rows[:35]])
        raise RuntimeError(f"Nagoya station column not found in JR Central PDF: {direction}")
    approach = TOKYO_SIDE if direction == "tokyo" else OSAKA_SIDE
    values = {"weekday": [], "holiday": []}
    train_rows = 0
    for row in rows:
        first = row["spans"][0]["text"] if row["spans"] else ""
        if not TRAIN_RE.search(first):
            continue
        train_rows += 1
        nagoya_time = nearest_time(row, station_x["名古屋"])
        if nagoya_time is None:
            continue
        has_approach_time = any(
            station in station_x and nearest_time(row, station_x[station]) is not None
            for station in approach
        )
        if not has_approach_time:
            continue
        run_mark = nearest_cell_text(row, run_x) if run_x is not None else ""
        destination = nearest_cell_text(row, dest_x) if dest_x is not None else ""
        if "◆" in run_mark and "土休日運休" not in destination and "平日運休" not in destination:
            continue
        train_name = first.strip()
        if "土休日運休" in destination:
            values["weekday"].append((nagoya_time, train_name))
        elif "平日運休" in destination:
            values["holiday"].append((nagoya_time, train_name))
        else:
            values["weekday"].append((nagoya_time, train_name))
            values["holiday"].append((nagoya_time, train_name))
    if not train_rows:
        raise RuntimeError(f"No Shinkansen train rows parsed: {direction}")
    result = {}
    for day_type, candidates in values.items():
        if not candidates:
            raise RuntimeError(f"No Nagoya arrival candidates: {direction} {day_type}")
        value, train = max(candidates, key=lambda item: item[0])
        result[day_type] = {"time": fmt(value), "train": train}
    print(f"JR Central Shinkansen {direction}: parsed {train_rows} trains; weekday {result['weekday']['time']} ({result['weekday']['train']}), holiday {result['holiday']['time']} ({result['holiday']['train']})")
    return result


def main():
    try:
        doc = fitz.open(stream=fetch(PDF_URL), filetype="pdf")
        results = {}
        current_direction = None
        print("JR Central Shinkansen official PDF pages:", doc.page_count)
        for page in doc:
            detected = page_direction(page, doc.page_count)
            if detected:
                current_direction = detected
            print("JR Central Shinkansen page", page.number, "direction", current_direction, "text head", repr(page.get_text("text")[:220]))
            if current_direction in ("tokyo", "osaka"):
                page_result = parse_direction(page, current_direction)
                if current_direction not in results:
                    results[current_direction] = page_result
                else:
                    for day_type in ("weekday", "holiday"):
                        if parse_time(page_result[day_type]["time"]) > parse_time(results[current_direction][day_type]["time"]):
                            results[current_direction][day_type] = page_result[day_type]
        if set(results) != {"tokyo", "osaka"}:
            raise RuntimeError("Both Tokyo-side and Osaka-side timetable pages were not parsed")
        payload = {
            "revision": "2026-03-14",
            "status": "available",
            "sourcePage": SOURCE_PAGE,
            "sourceNote": "JR東海の公式基本時刻表に掲載された名古屋駅の停車時刻です。運転日注意の列車・臨時列車は含めていません。臨時列車や季節・イベントによる変更は公式ページで確認してください。",
            "arrivals": results,
        }
    except Exception as exc:
        payload = {
            "revision": "2026-03-14",
            "status": "unavailable",
            "sourcePage": SOURCE_PAGE,
            "sourceNote": "公式PDFから到着時刻を検証できなかったため、未確認の時刻は表示しません。公式時刻表ページを確認してください。",
            "arrivals": {},
        }
        print("WARNING: JR Central Shinkansen times not extracted; safe empty data written:", repr(exc))
    OUT.write_text(
        "/* Generated from JR Central official Shinkansen timetable PDF. */\n"
        "window.TSUBAME_SHINKANSEN_GENERATED=" +
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    if payload["status"] == "available":
        print("JR Central Shinkansen Nagoya directional arrival data generated")


if __name__ == "__main__":
    main()
