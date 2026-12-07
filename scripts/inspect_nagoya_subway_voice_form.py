#!/usr/bin/env python3
"""Inspect the official Nagoya subway voice timetable form without submitting it.

This is a source-discovery utility only. It reports form method/action and field
names so a later native Android adapter can be implemented without guessing
request parameters or sending user data anywhere.
"""
from html.parser import HTMLParser
from urllib.request import Request, urlopen
from urllib.parse import urljoin

SOURCE = "https://prd.kotsu.city.nagoya.jp/Yomiage/SubWayDia/EkiInputTxtRdDirect"
UA = "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9.150)"


class FormInspector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.forms = []
        self.current = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag.lower() == "form":
            self.current = {
                "action": attrs.get("action", ""),
                "method": attrs.get("method", "get").lower(),
                "enctype": attrs.get("enctype", ""),
                "fields": [],
            }
            self.forms.append(self.current)
        elif self.current is not None and tag.lower() in ("input", "select", "textarea", "button"):
            self.current["fields"].append({
                "tag": tag.lower(),
                "name": attrs.get("name", ""),
                "type": attrs.get("type", ""),
                "id": attrs.get("id", ""),
            })

    def handle_endtag(self, tag):
        if tag.lower() == "form":
            self.current = None


def main():
    request = Request(SOURCE, headers={"User-Agent": UA, "Accept": "text/html"})
    with urlopen(request, timeout=20) as response:
        html = response.read().decode(response.headers.get_content_charset() or "utf-8", "replace")
        final_url = response.geturl()
    parser = FormInspector()
    parser.feed(html)
    print("source_url:", final_url)
    print("forms_found:", len(parser.forms))
    for index, form in enumerate(parser.forms, 1):
        print("form", index)
        print(" method:", form["method"])
        print(" action:", urljoin(final_url, form["action"]) if form["action"] else "(same page)")
        print(" enctype:", form["enctype"] or "(default)")
        for field in form["fields"]:
            print(" field:", field["tag"], "name=" + repr(field["name"]),
                  "type=" + repr(field["type"]), "id=" + repr(field["id"]))
    if not parser.forms:
        print("No static HTML form found; page may build its form dynamically.")
        raise SystemExit(2)


if __name__ == "__main__":
    main()
