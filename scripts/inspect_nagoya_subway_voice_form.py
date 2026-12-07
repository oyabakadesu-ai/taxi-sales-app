#!/usr/bin/env python3
"""Inspect and make a controlled test query to Nagoya City's official subway timetable."""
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
        self.current_link = None
        self.text = []
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        tag = tag.lower()
        if tag == "form":
            self.current = {"action": attrs.get("action", ""), "method": attrs.get("method", "get").lower(),
                            "enctype": attrs.get("enctype", ""), "fields": [], "options": {}}
            self.forms.append(self.current)
        elif self.current is not None and tag in ("input", "select", "textarea", "button"):
            field = {"tag": tag, "name": attrs.get("name", ""), "type": attrs.get("type", ""),
                     "id": attrs.get("id", ""), "value": attrs.get("value", "")}
            self.current["fields"].append(field)
            if tag == "select":
                self.current_select = field["name"]
                self.current["options"][self.current_select] = []
        elif tag == "option" and self.current is not None and self.current_select:
            self._option_value = attrs.get("value", "")
            self._option_text = []
        elif tag == "a":
            self.current_link = {"href": attrs.get("href", ""), "text": []}
        elif tag in ("script", "style"):
            self._skip_text = True

    def handle_data(self, data):
        if getattr(self, "_skip_text", False):
            return
        value = data.strip()
        if value:
            self.text.append(value)
            if self.current_link is not None:
                self.current_link["text"].append(value)
        if self.current is not None and getattr(self, "_option_text", None) is not None:
            self._option_text.append(value)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "a" and self.current_link is not None:
            self.current_link["text"] = " ".join(self.current_link["text"]).strip()
            self.links.append(self.current_link)
            self.current_link = None
        elif tag == "option" and self.current is not None and self.current_select:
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
    opener = build_opener(HTTPCookieProcessor(CookieJar()))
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
    weekday = next((o for o in form["options"].get("SelectedDayOfWeek", [])
                    if "平日" in o["label"]), None)
    if not values.get("__RequestVerificationToken") or not weekday:
        raise SystemExit("Anti-forgery token or weekday option missing; refusing to guess")
    values.update({"StationName": TEST_STATION, "SelectedDayOfWeek": weekday["value"],
                   "SearchTargetTime": TEST_TIME})
    post_request = Request(action, data=urlencode(values).encode("utf-8"), headers={
        "User-Agent": UA, "Accept": "text/html", "Content-Type": "application/x-www-form-urlencoded",
        "Referer": page_url, "Origin": "https://prd.kotsu.city.nagoya.jp"}, method="POST")
    post_status, result_url, result_html = read_response(opener, post_request)
    result = PageInspector()
    result.feed(result_html)
    result_text = " ".join(result.text)
    print("POST status:", post_status)
    print("result_url:", result_url)
    print("result_text_sample:", result_text[:3000])
    print("result_links:", repr(result.links))

    candidate = next((link for link in result.links
                      if link["text"].rstrip("。．.") == "なごや" and link["href"]), None)
    if candidate:
        candidate_url = urljoin(result_url, candidate["href"])
        candidate_request = Request(candidate_url, headers={
            "User-Agent": UA, "Accept": "text/html", "Referer": result_url})
        candidate_status, candidate_final_url, candidate_html = read_response(opener, candidate_request)
        candidate_page = PageInspector()
        candidate_page.feed(candidate_html)
        print("candidate_status:", candidate_status)
        print("candidate_url:", candidate_final_url)
        print("candidate_text:", " ".join(candidate_page.text)[:4000])
        print("candidate_links:", repr(candidate_page.links))
        direction = next((link for link in candidate_page.links
                          if "ひがしやません" in link["text"] and "ふじがおか方面" in link["text"]
                          and link["href"]), None)
        if direction:
            timetable_url = urljoin(candidate_final_url, direction["href"])
            timetable_request = Request(timetable_url, headers={
                "User-Agent": UA, "Accept": "text/html", "Referer": candidate_final_url})
            timetable_status, timetable_final_url, timetable_html = read_response(opener, timetable_request)
            timetable_page = PageInspector()
            timetable_page.feed(timetable_html)
            print("timetable_status:", timetable_status)
            print("timetable_url:", timetable_final_url)
            print("timetable_text:", " ".join(timetable_page.text)[:8000])
            print("timetable_links:", repr(timetable_page.links))
            all_times = next((link for link in timetable_page.links
                              if "すべての時刻を表示する" in link["text"] and link["href"]), None)
            if all_times:
                all_url = urljoin(timetable_final_url, all_times["href"])
                all_request = Request(all_url, headers={
                    "User-Agent": UA, "Accept": "text/html", "Referer": timetable_final_url})
                all_status, all_final_url, all_html = read_response(opener, all_request)
                all_page = PageInspector()
                all_page.feed(all_html)
                print("all_times_status:", all_status)
                print("all_times_url:", all_final_url)
                print("all_times_text:", " ".join(all_page.text)[:12000])
            else:
                print("ALL_TIMES_LINK_NOT_FOUND")
        else:
            print("TARGET_DIRECTION_NOT_FOUND")
    else:
        print("EXACT_STATION_CANDIDATE_NOT_FOUND")
    if post_status < 200 or post_status >= 300:
        raise SystemExit("Official timetable search did not return HTTP success")


if __name__ == "__main__":
    main()
