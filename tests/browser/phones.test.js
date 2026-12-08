// Browser test: the main screens at four phone sizes fit the width and throw no errors.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { setup, btn, taps, PHONES, ROSTER } = require("./harness");

let h;
test.before(async () => { h = await setup(); });
test.after(async () => { await h.close(); });

const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

for (const phone of Object.keys(PHONES)) {
  test(`${phone}: home, demo session, leaderboard and blackjack fit the screen`, async () => {
    const page = await h.page({ phone, seed: { "pokerbank.roster.v1": ROSTER } });
    assert.ok(await fits(page), "home");
    await page.locator(".demo-link").click();
    await page.waitForTimeout(400);
    assert.ok(await fits(page), "demo");
    const shot = await page.screenshot();
    assert.ok(shot.length > 1000);
    await page.reload();
    await btn(page, "Leaderboard").click();
    assert.ok(await fits(page), "leaderboard");
    await btn(page, "← Back").click();
    await taps(page.locator(".home-title"));
    await page.locator('[data-bj="sit:1"]').click();
    await page.locator('[data-bj="chip:2500"]').click();
    await page.locator('[data-bj="deal"]').click();
    await page.waitForTimeout(600);
    assert.ok(await fits(page), "blackjack table");
    assert.deepEqual(page.errors, []);
  });
}
