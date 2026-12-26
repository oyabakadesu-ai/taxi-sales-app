#!/usr/bin/env python3
"""Verify the pinned PP-OCRv5 model assets without storing or uploading user data."""
import hashlib
import urllib.request

BASE_URL = "https://models.ente.io/PP-OCRv5/"
ASSETS = (
    ("det.onnx", "d7fe3ea74652890722c0f4d02458b7261d9f5ae6c92904d05707c9eb155c7924", 4_748_769),
    ("rec.onnx", "bf66820f48fa99f779974c4df78e5274a9d8e0458c4137e8c5357e40e2c3faf2", 16_517_247),
    ("ppocrv5_dict.txt", "d1979e9f794c464c0d2e0b70a7fe14dd978e9dc644c0e71f14158cdf8342af1b", 74_012),
)

for filename, expected_sha, expected_size in ASSETS:
    request = urllib.request.Request(
        BASE_URL + filename,
        headers={"User-Agent": "TsubameTaxi-ModelAsset-Verification/1.0"},
    )
    digest = hashlib.sha256()
    size = 0
    with urllib.request.urlopen(request, timeout=120) as response:
        if response.status != 200:
            raise SystemExit(f"{filename}: HTTP {response.status}")
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
            size += len(chunk)
    actual_sha = digest.hexdigest()
    if size != expected_size:
        raise SystemExit(f"{filename}: size mismatch {size} != {expected_size}")
    if actual_sha != expected_sha:
        raise SystemExit(f"{filename}: SHA-256 mismatch {actual_sha}")
    print(f"Verified {filename}: {size} bytes, SHA-256 OK")

print("All pinned PP-OCRv5 model assets verified.")
