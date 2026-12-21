#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
javac -d "$TMP" \
  "$ROOT/android/app/src/main/java/jp/co/tsubame/taxi/InstallFailureDiagnostics.java" \
  "$ROOT/scripts/java-tests/InstallFailureDiagnosticsTest.java"
java -cp "$TMP" jp.co.tsubame.taxi.InstallFailureDiagnosticsTest
