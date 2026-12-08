# Poker Bank

Bank for a home poker game. One self-contained HTML file; the live home-screen app is served by GitHub Pages from the repo root.

- `src/poker-bank.html`: the source, copied unchanged from the "Poker Bank" artifact page.
- `src/pwa/`: the PWA head, manifest, service worker template and icons used to wrap it.
- `scripts/make-iphone.sh`: builds the 7 Pages files into `build/Poker Bank GitHub/`.
- `scripts/sync-web.sh`: runs the build and copies the 7 files to the repo root. Run only on "publish".

The root files (`index.html`, `manifest.webmanifest`, `sw.js`, four icons) are the live site. Don't edit them by hand.
