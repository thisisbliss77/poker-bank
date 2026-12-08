#!/bin/sh
# Wrap the Poker Bank page as the GitHub Pages home-screen app (7 files).
# Usage: scripts/make-iphone.sh [source.html] [out-dir]
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SRC=${1:-"$ROOT/src/poker-bank.html"}
OUT=${2:-"$ROOT/build/Poker Bank GitHub"}
PWA="$ROOT/src/pwa"
BUILD=${BUILD_ID:-$(date +%Y%m%d%H%M%S)}

grep -q '/\*CORE-START\*/' "$SRC" && grep -q '/\*CORE-END\*/' "$SRC" || { echo "make-iphone: CORE markers missing in $SRC" >&2; exit 1; }

rm -rf "$OUT"; mkdir -p "$OUT"

# index.html: PWA head + page body (artifact viewer wrapper line dropped) + service worker registration.
{
  cat "$PWA/head.html"
  awk -v reg="$PWA/sw-register.html" '
    NR == 1 && /^<!doctype html><html><head><meta charset=utf8>.*<body>$/ { next }
    { line[++n] = $0 }
    END {
      if (n && line[n] == "</body></html>") n--
      while (n && line[n] == "") n--
      for (i = 1; i <= n; i++) print line[i]
      print ""
      while ((getline r < reg) > 0) print r
      print "</body></html>"
    }' "$SRC"
} > "$OUT/index.html"

cp "$PWA/manifest.webmanifest" "$OUT/"
sed "s/__BUILD__/$BUILD/" "$PWA/sw.js" > "$OUT/sw.js"
cp "$PWA/icons/icon-180.png" "$PWA/icons/icon-192.png" "$PWA/icons/icon-512.png" "$PWA/icons/icon-maskable-512.png" "$OUT/"

COUNT=$(ls "$OUT" | wc -l | tr -d ' ')
[ "$COUNT" = 7 ] || { echo "make-iphone: expected 7 files, got $COUNT" >&2; exit 1; }
echo "Built $COUNT files in $OUT (cache pokerbank-$BUILD)"
