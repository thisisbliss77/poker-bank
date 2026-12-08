// Shared setup for the browser tests: a built copy of the app on localhost, Chromium at phone sizes,
// helpers to seed saved data, and a check that the page never throws.
"use strict";
const { chromium, devices } = require("playwright");
const { serve } = require("./server");
const { loadCore } = require("../load-core");

const PHONES = {
  "iPhone SE": { viewport: { width: 375, height: 667 } },
  "iPhone 15": { viewport: { width: 393, height: 852 } },
  "Pixel 7": { viewport: { width: 412, height: 915 } },
  "Galaxy S8": { viewport: { width: 360, height: 740 } },
};
const ROSTER = [
  { id: 1, name: "Ann", nick: "Annie", motto: "All in", hand: "A♠ K♠", added: 1 },
  { id: 2, name: "Bob", nick: "Bobby", motto: "Fold", hand: "Q♠ Q♥", added: 2 },
  { id: 3, name: "Cy", nick: "Sy", motto: "Call", hand: "7♠ 2♦", added: 3 },
];

async function setup() {
  const site = await serve();
  const browser = await chromium.launch();
  return {
    site, browser,
    /** A fresh phone-sized page (own storage), with saved data seeded before the app loads. */
    async page({ phone = "iPhone 15", seed = {} } = {}) {
      const context = await browser.newContext({ ...PHONES[phone], hasTouch: true, serviceWorkers: "block" });
      const page = await context.newPage();
      page.errors = [];
      page.on("pageerror", e => page.errors.push(e.message));
      page.on("console", m => { if (m.type() === "error" && !/fonts\.(googleapis|gstatic)/.test(m.text())) page.errors.push(m.text()); });
      page.on("dialog", d => d.accept());
      await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: "text/css", body: "" }));   // tests run offline
      await context.addInitScript(s => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); } }, seed);
      await page.goto(site.url);
      return page;
    },
    async close() { await browser.close(); site.close(); },
  };
}
const btn = (page, name) => page.getByRole("button", { name, exact: true }).first();
const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
/** Taps an element n times quickly (the hidden games open on 7 quick taps). */
async function taps(locator, n = 7) { for (let i = 0; i < n; i++) await locator.click({ delay: 10 }); }
module.exports = { setup, btn, stored, taps, PHONES, ROSTER, loadCore, devices };
