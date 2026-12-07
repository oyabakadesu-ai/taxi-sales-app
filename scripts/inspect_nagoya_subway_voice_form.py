#!/usr/bin/env python3
"""Inspect and make one controlled test query to Nagoya City's official subway timetable.

Uses only the official voice-search form. It first obtains the anti-forgery token
and session cookie, then submits a test station/day/time. No user location or
personal data is sent.
"""
from html.parser import HTMLParser
from urllib.request import Request, build_opener, HTTPCookieProcessor
from urllib.parse import urljoin, urlencode
from http.cookiejar import CookieJar
import re

SOURCE = "https://prd.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect"
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.150)"
TEST_STATION = "名古屋"
TEST_TIME = "2310"


class PageInspector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.forms = []
        self.current = None
        self.current_select = None
        self.text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        tag = tag.lower()
        if tag == "form":
            self.current = {
                "action": attrs.get("action", ""),
                "method": attrs.get("method", "get").lower(),
                "enctype": attrs.get("enctype", ""),
                "fields": [],
                "options": {},
            }
            self.forms.append(self.current)
        elif self.current is not None and tag in ("input", "select", "textarea", "button"):
            field = {"tag": tag, "name": attrs.get("name", ""),
                     "type": attrs.get("type", ""), "id": attrs.get("id", ""),
                     "value": attrs.get("value", "")}
            self.current["fields"].append(field)
            if tag == "select":
                self.current_select = field["name"]
                self.current["options"][self.current_select] = []
        elif self.current is not None and tag == "option" and self.current_select:
            self._option_value = attrs.get("value", "")
            self._option_text = []
        elif tag in ("script", "style"):
            self._skip_text = True

    def handle_data(self, data):
        if getattr(self, "_skip_text", False):
            return
        value = data.strip()
        if value:
            self.text.append(value)
        if self.current is not None and getattr(self, "_option_text", None) is not None:
            self._option_text.append(value)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "option" and self.current is not None and self.current_select:
            label = " ".join(getattr(self, "_option_text", [])).strip()
            self.current["options"][self.current_select].append(
                {"value": getattr(self, "_option_value", ""), "label": label})
            self._option_text = None
        elif tag == "select":
            self.current_select = None
        elif tag == "form":
            self.current = None
        elif tag in ("script", "style"):
            self._skip_text = False


def read_response(opener, request):
    with opener.open(request, timeout=25) as response:
        raw = response.read(1_500_001)
        if len(raw) > 1_500_000:
            raise RuntimeError("Official response exceeded 1.5 MB limit")
        charset = response.headers.get_content_charset() or "utf-8"
        return response.status, response.geturl(), raw.decode(charset, "replace")


def main():
    cookies = CookieJar()
    opener = build_opener(HTTPCookieProcessor(cookies))
    get_request = Request(SOURCE, headers={"User-Agent": UA, "Accept": "text/html"})
    status, page_url, html = read_response(opener, get_request)
    page = PageInspector()
    page.feed(html)
    print("GET status:", status)
    print("source_url:", page_url)
    print("forms_found:", len(page.forms))
    if len(page.forms) != 1:
        raise SystemExit("Expected exactly one official search form")
    form = page.forms[0]
    action = urljoin(page_url, form["action"]) if form["action"] else page_url
    print("method:", form["method"])
    print("action:", action)
    for field in form["fields"]:
        print("field:", field["tag"], "name=" + repr(field["name"]),
              "type=" + repr(field["type"]), "id=" + repr(field["id"]))
    for name, options in form["options"].items():
        print("select_options:", name, repr(options))

    values = {field["name"]: field["value"] for field in form["fields"]
              if field["name"] and field["tag"] == "input"}
    day_options = form["options"].get("SelectedDayOfWeek", [])
    weekday = next((o for o in day_options if "平日" in o["label"]), None)
    if not values.get("__RequestVerificationToken") or not weekday:
        raise SystemExit("Anti-forgery token or weekday option missing; refusing to guess")
    values.update({
        "StationName": TEST_STATION,
        "SelectedDayOfWeek": weekday["value"],
        "SearchTargetTime": TEST_TIME,
    })
    post_request = Request(
        action,
        data=urlencode(values).encode("utf-8"),
        headers={
            "User-Agent": UA,
            "Accept": "text/html",
            "Content-Type": "application/x-www-form-urlencoded",
            "Referer": page_url,
            "Origin": "https://prd.kotsu.city.nagoya.jp",
        },
        method="POST",
    )
    post_status, result_url, result_html = read_response(opener, post_request)
    result = PageInspector()
    result.feed(result_html)
    result_text = " ".join(result.text)
    print("POST status:", post_status)
    print("result_url:", result_url)
    print("result_text_chars:", len(result_text))
    print("result_text_sample:", result_text[:5000])
    if post_status < 200 or post_status >= 300:
        raise SystemExit("Official timetable search did not return HTTP success")
    if not re.search(r"\\d+\\s*時", result_text) and "時刻表" not in result_text:
        print("WARNING: response did not contain recognizable timetable markers")


if __name__ == "__main__":
    main()
