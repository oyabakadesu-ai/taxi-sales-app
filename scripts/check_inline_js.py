#!/usr/bin/env python3
"""Syntax-check inline JavaScript blocks embedded in the Android WebView HTML."""
from html.parser import HTMLParser
from pathlib import Path
import subprocess
import tempfile

class InlineScripts(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.current = None
        self.blocks = []
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "script":
            attributes = dict(attrs)
            self.current = [] if not attributes.get("src") else None
    def handle_data(self, data):
        if self.current is not None:
            self.current.append(data)
    def handle_endtag(self, tag):
        if tag.lower() == "script" and self.current is not None:
            source = "".join(self.current)
            if source.strip():
                self.blocks.append(source)
            self.current = None

def main():
    html_path = Path("android/app/src/main/assets/www/index.html")
    parser = InlineScripts()
    parser.feed(html_path.read_text(encoding="utf-8"))
    if not parser.blocks:
        raise SystemExit("No inline JavaScript blocks found")
    for index, source in enumerate(parser.blocks, start=1):
        with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as handle:
            handle.write(source)
            handle.flush()
            subprocess.run(["node", "--check", handle.name], check=True)
        print(f"Inline script {index}/{len(parser.blocks)} syntax OK")
    print(f"Validated {len(parser.blocks)} inline JavaScript blocks")

if __name__ == "__main__":
    main()
