#!/bin/sh
# Build the 7 GitHub Pages files and copy them to the repo root (the live site).
# Only run this on "publish". Commit and push afterwards to go live.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/build/Poker Bank GitHub"
sh "$ROOT/scripts/make-iphone.sh" "${1:-$ROOT/src/poker-bank.html}" "$OUT"
cp "$OUT"/* "$ROOT/"
echo "Copied to $ROOT. Review with git status, then commit and push."
