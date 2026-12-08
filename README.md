# Poker Bank

Bank for a home poker game. One self-contained HTML file; the live home-screen app is served by GitHub Pages from the repo root.

- `src/poker-bank.html`: the source, copied unchanged from the "Poker Bank" artifact page.
- `src/pwa/`: the PWA head, manifest, service worker template and icons used to wrap it.
- `scripts/make-iphone.sh`: builds the 7 Pages files into `build/Poker Bank GitHub/`.
- `scripts/sync-web.sh`: runs the build and copies the 7 files to the repo root. Run only on "publish".

## Tests

```
npm install            # once, for the browser tests (Playwright)
npx playwright install chromium
npm test               # everything, about 1.5 minutes
npm run test:core      # core unit tests only (Node, no browser)
npm run test:audit     # money audit: 15 scenarios + 20,000 random sessions
npm run test:browser   # phone-size browser tests on the built app
```

- `tests/core/`: the code between `/*CORE-START*/` and `/*CORE-END*/`, loaded in Node.
- `tests/audit/`: every session must reconcile to the cent, including after every Undo. `AUDIT_SESSIONS=100000 npm run test:audit` runs more.
- `tests/browser/`: builds the 7 Pages files, serves them locally and drives them in Chromium at iPhone and Android sizes: a full night with Settle Up, the Undo pop-up, both hidden games, the bankroll and reset, chip sets, Export, Import and Merge.

The root files (`index.html`, `manifest.webmanifest`, `sw.js`, four icons) are the live site. Don't edit them by hand.
