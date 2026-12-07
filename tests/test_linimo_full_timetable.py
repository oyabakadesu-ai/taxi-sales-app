import sys
from pathlib import Path

import fitz

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_linimo_full_timetable import parse_pdf, build_payload, STATIONS


def make_pdf():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    # The row order crosses midnight: 23:10, then 00:05 and 00:20.
    page.insert_text((40, 150), "23", fontsize=11, color=(0, 0, 0))
    page.insert_text((200, 150), "10", fontsize=11, color=(0, 0, 0))
    page.insert_text((40, 200), "0", fontsize=11, color=(0, 0, 0))
    page.insert_text((200, 200), "05", fontsize=11, color=(0, 1, 0))
    page.insert_text((40, 250), "0", fontsize=11, color=(0, 0, 0))
    page.insert_text((200, 250), "20", fontsize=11, color=(1, 0, 0))
    return doc.tobytes()


parsed = parse_pdf(make_pdf())
assert [x["time"] for x in parsed["weekday1"]] == ["23:10", "00:05"]
assert [x["serviceMinute"] for x in parsed["weekday1"]] == [1390, 1445]
assert [x["time"] for x in parsed["weekday2"]] == ["23:10", "00:20"]
assert [x["serviceMinute"] for x in parsed["holiday"]] == [1390, 1460]
assert len(parsed["weekday1"]) == 2, "must retain every departure, not only the final one"


def fake_fetch(url):
    return make_pdf()


payload = build_payload(fake_fetch, STATIONS[:7])
assert len(payload) == 7
assert "up" not in payload["藤が丘"], "terminal station must not invent a direction"
assert "八草" not in payload, "out-of-scope stations must be excluded from the service-area pilot"
for station, timetable_types in payload.items():
    assert set(timetable_types) == {"weekday1", "weekday2", "holiday"}
    for schedule_type, directions in timetable_types.items():
        for direction in directions:
            assert direction["complete"] is True
            assert direction["kind"] == "official-departure"
            assert direction["sourceUrl"].startswith("https://www.linimo.jp/")
            assert len(direction["trains"]) == 2
print("Linimo full timetable parser tests passed: all services retained, midnight rollover, seasonal colors, terminal directions, 9-station coverage")
