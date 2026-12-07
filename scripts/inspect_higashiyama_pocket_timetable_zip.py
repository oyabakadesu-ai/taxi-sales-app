#!/usr/bin/env python3
"""Inspect the official Higashiyama pocket-timetable ZIP without committing timetable data.

This is a build-time research/validation helper only. It downloads the public
Nagoya City open-data resource into memory, lists its PDF members, and samples
embedded text so the Android on-demand parser can be designed against the real
file structure. It does not write the timetable into app assets.
"""
from __future__ import annotations

import io
import urllib.request
import zipfile

import fitz

URL = (
    "https://data.bodik.jp/dataset/"
    "e4b42f45-e415-4a48-9ff3-20faeb7c3400/resource/"
    "46beb3f0-6707-46ee-9d9d-2b3bb2567965/download/"
    "20250329_subway-timetable-higashiyamaline_.zip"
)
MAX_ARCHIVE_BYTES = 5 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024
MAX_MEMBERS = 100


def main() -> None:
    request = urllib.request.Request(
        URL,
        headers={"User-Agent": "Mozilla/5.0 (compatible; TsubameTaxiDailyReport/1.9)"},
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        final_url = response.geturl()
        if not final_url.startswith("https://data.bodik.jp/"):
            raise RuntimeError("ZIP download redirected outside the official BODIK host")
        archive = response.read(MAX_ARCHIVE_BYTES + 1)

    if len(archive) > MAX_ARCHIVE_BYTES:
        raise RuntimeError("Official ZIP exceeds the 5 MB safety limit")
    if not archive.startswith(b"PK"):
        raise RuntimeError("Official resource did not return a ZIP archive")

    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        members = [item for item in bundle.infolist() if not item.is_dir()]
        if len(members) > MAX_MEMBERS:
            raise RuntimeError(f"ZIP contains too many members: {len(members)}")
        total_size = sum(item.file_size for item in members)
        if total_size > MAX_UNCOMPRESSED_BYTES:
            raise RuntimeError(f"ZIP expands beyond safety limit: {total_size} bytes")

        pdfs = [item for item in members if item.filename.lower().endswith(".pdf")]
        print(f"Official resource: {final_url}")
        print(f"Archive bytes: {len(archive)}")
        print(f"Members: {len(members)} / PDF files: {len(pdfs)}")
        print(f"Uncompressed bytes: {total_size}")

        for item in members:
            raw = bundle.read(item)
            suffix = item.filename.rsplit(".", 1)[-1].lower() if "." in item.filename else "[no extension]"
            signature = raw[:16].hex(" ")
            print(
                "MEMBER:",
                item.filename,
                "| bytes:",
                item.file_size,
                "| suffix:",
                suffix,
                "| signature:",
                signature,
            )
            if item.filename.lower().endswith(".pdf"):
                try:
                    with fitz.open(stream=raw, filetype="pdf") as pdf:
                        text = "\\n".join(page.get_text("text") for page in pdf)
                        compact = " ".join(text.split())
                        print(
                            "PDF TEXT:",
                            item.filename,
                            "| pages:",
                            len(pdf),
                            "| text chars:",
                            len(compact),
                        )
                        print("TEXT SAMPLE:", compact[:700] if compact else "[NO EMBEDDED TEXT]")
                except Exception as exc:
                    raise RuntimeError(f"Could not inspect PDF {item.filename}: {exc}") from exc
            elif suffix in {"txt", "csv", "html", "htm", "xml", "json"}:
                decoded = raw.decode("utf-8-sig", "replace")
                print("TEXT SAMPLE:", " ".join(decoded.split())[:700])

        if not pdfs:
            print("No PDF members: archive uses another format; inspect member listing above before choosing the Android parser.")



if __name__ == "__main__":
    main()
