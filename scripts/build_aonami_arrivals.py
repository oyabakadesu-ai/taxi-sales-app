#!/usr/bin/env python3
"""Extract Aonami station arrival times from the operator's official timetable PDFs."""
import json
import re
import urllib.request
from pathlib import Path

import fitz

BASE = "https://www.aonamiline.co.jp/sys/wp-content/uploads/"
OUT = Path("android/app/src/main/assets/www/aonami-last-arrivals.generated.js")
REVISION = "2026-03-14"
STATIONS = ["名古屋", "ささしまライブ", "小本", "荒子", "南荒子",
            "中島", "港北", "荒子川公園", "稲永", "野跡", "金城ふ頭"]
FILES = {
    ("weekday", "from_kinjo"): "timetable_weekup2026.pdf",
    ("weekday", "from_nagoya"): "timetable_weekdown2026.pdf",
    ("holiday", "from_kinjo"): "timetable_holiup2026.pdf",
    ("holiday", "from_nagoya"): "timetable_holidown2026.pdf",
}
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.132)"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as response:
        return response.read()


def parse_rows(pdf_bytes):
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    found = {}
    for page in doc:
        words = page.get_text("words")
        rows = []
        for word in sorted(words, key=lambda w: ((w[1] + w[3]) / 2, w[0])):
            y = (word[1] + word[3]) / 2
            if not rows or abs(y - rows[-1][0]) > 2.2:
                rows.append([y, [word]])
            else:
                rows[-1][1].append(word)
                rows[-1][0] = sum((w[1] + w[3]) / 2 for w in rows[-1][1]) / len(rows[-1][1])
        for _, row_words in rows:
            row_words.sort(key=lambda w: w[0])
            tokens = [str(w[4]).strip() for w in row_words]
            if not tokens:
                continue
            station = tokens[0]
            if station not in STATIONS:
                continue
            times = [token for token in tokens[1:] if re.fullmatch(r"\d{1,2}:\d{2}", token)]
            if times:
                found[station] = times[-1]
    return found


def normalize_time(value):
    hour, minute = value.split(":")
    return f"{int(hour):02d}:{minute}"


def main():
    result = {name: {"weekday": [], "holiday": []} for name in STATIONS}
    urls = {}
    for (day_type, direction_key), filename in FILES.items():
        url = BASE + filename
        rows = parse_rows(fetch(url))
        origin = "金城ふ頭" if direction_key == "from_kinjo" else "名古屋"
        direction = "金城ふ頭方面から到着" if direction_key == "from_kinjo" else "名古屋方面から到着"
        missing = [name for name in STATIONS if name != origin and name not in rows]
        if missing:
            raise RuntimeError(f"{filename}: 公式PDFから駅行の時刻を取得できません: {missing}")
        if origin in rows:
            # Origin row contains departure times, never treat them as arrivals.
            rows.pop(origin)
        for station, value in rows.items():
            if station in STATIONS and station != origin:
                result[station][day_type].append({
                    "direction": direction,
                    "time": normalize_time(value),
                    "sourceUrl": url,
                })
        urls[day_type + "_" + direction_key] = url

    for station, data in result.items():
        for day_type in ("weekday", "holiday"):
            data[day_type].sort(key=lambda x: x["direction"])
        expected = 1 if station in ("名古屋", "金城ふ頭") else 2
        for day_type in ("weekday", "holiday"):
            if len(data[day_type]) != expected:
                raise RuntimeError(f"{station} {day_type}: 到着方面数が不正です {len(data[day_type])}")
    payload = {
        "revision": REVISION,
        "sourcePage": "https://www.aonamiline.co.jp/aonamitimetable",
        "stations": result,
        "sourceUrls": urls,
    }
    OUT.write_text(
        "/* Official Aonami timetable stop times; origin departure rows excluded. */\n"
        "window.TSUBAME_AONAMI_GENERATED=" +
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    print("あおなみ線公式到着時刻:", len(result), "駅 / 平日・土休日 / 4公式PDF")
    for station, data in result.items():
        print("あおなみ線:", station, "平日", len(data["weekday"]), "方面 土休日", len(data["holiday"]), "方面")


if __name__ == "__main__":
    main()
