// Browser tests: players' chip sets (long-press the intro chips) and Export / Import / Merge.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { setup, btn, stored, ROSTER, loadCore } = require("./harness");
const { clock } = require("../helpers");

let h;
test.before(async () => { h = await setup(); });
test.after(async () => { await h.close(); });

const CKEY = "pokerbank.chips.v1", SKEY = "pokerbank.chipsets.v1", HKEY = "pokerbank.history.v1", RKEY = "pokerbank.roster.v1";
const BOB = [{ cents: 5, color: "red", count: 250 }, { cents: 25, color: "green", count: 100 }, { cents: 100, color: "black", count: 50 },
  { cents: 500, color: "purple", count: 25 }, { cents: 1000, color: "yellow", count: 25 }, { cents: 5000, color: "orange", count: 25 }];
const PLAIN = [{ cents: 5, color: "red", count: 100 }, { cents: 25, color: "green", count: 100 }, { cents: 100, color: "black", count: 100 },
  { cents: 500, color: "purple", count: 50 }, { cents: 1000, color: "yellow", count: 20 }];

async function hold(page, locator, ms = 1200) {
  const b = await locator.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up();
}

test("Chip Sets: long-press a chip, switch to Bob's set, save it as Ann's, switch back", async () => {
  const page = await h.page({ seed: { [RKEY]: ROSTER, [CKEY]: PLAIN, [SKEY]: { sets: { 2: BOB }, owner: null } } });
  assert.equal(await page.locator(".home-chips .chip-btn").count(), 5);
  await hold(page, page.locator(".home-chips .chip-btn").first());
  await page.getByRole("heading", { name: "Chip Sets" }).waitFor();
  await page.locator('.cs-row[data-r="2"]').click();
  await page.waitForTimeout(200);
  assert.deepEqual(await stored(page, CKEY), BOB, "Bob's chips are in use");
  assert.equal((await stored(page, SKEY)).owner, 2);
  if (await page.getByRole("heading", { name: "Chip Sets" }).isHidden()) await hold(page, page.locator(".home-chips .chip-btn").first());
  await page.locator('[data-x="chips-saveas"][data-r="1"]').click();
  await page.waitForTimeout(200);
  const cs = await stored(page, SKEY);
  assert.deepEqual(cs.sets[1], BOB); assert.equal(cs.owner, 1);
  if (await page.getByRole("heading", { name: "Chip Sets" }).isHidden()) await hold(page, page.locator(".home-chips .chip-btn").first());
  await page.locator('.cs-row[data-r=""]').click();
  await page.waitForTimeout(200);
  assert.deepEqual(await stored(page, CKEY), PLAIN, "back to the plain set");
  if (await page.locator('[data-x="cancel"]').isVisible()) await page.locator('[data-x="cancel"]').click();
  assert.equal(await page.locator(".home-chips .chip-btn").count(), 5);
  assert.deepEqual(page.errors, []);
});

test("Chip Sets can't be switched during a session, and the session records whose chips it used", async () => {
  const page = await h.page({ seed: { [RKEY]: ROSTER, [CKEY]: BOB, [SKEY]: { sets: { 2: BOB }, owner: 2, base: PLAIN } } });
  await btn(page, "Create New Session").click();
  await btn(page, "+ Add Player").click(); await btn(page, "Ann").click(); await page.locator("#f-ok").click();
  assert.equal((await stored(page, "pokerbank.session.v1")).chipOwner, 2);
  await btn(page, "Save & Exit").click();
  await hold(page, page.locator(".home-chips .chip-btn").first());
  await page.getByText("Finish the session in progress to switch chips.").waitFor();
  assert.ok(await page.locator('.cs-row[data-r=""]').isDisabled());
  assert.equal(await page.locator('[data-x="chips-saveas"]').count(), 0);
  assert.deepEqual(page.errors, []);
});

/** A finished night between roster players, made with the app's own core. */
function night(C, id, players) {
  const l = new C.Ledger([], [], clock(id * 1e7));
  const ps = players.map(([name, rid]) => l.addPlayer(name, 2000, "CASH", rid));
  l.cashOutAll(ps.map((pid, i) => ({ pid, chips: i ? 1000 : 2000 + 1000 * (ps.length - 1) })));
  return { id, title: `Night ${id}`, summary: "", events: JSON.parse(JSON.stringify(l.events)), voided: [] };
}

test("Merge from a file adds the other phone's players and nights, matched by name", async () => {
  const C = loadCore();
  const local = { [RKEY]: ROSTER.slice(0, 2), [HKEY]: [night(C, 100, [["Ann", 1], ["Bob", 2]])] };
  const file = C.DataFile.make({
    roster: [{ id: 5, name: "bob", nick: "B", motto: "m", hand: "Q♠ Q♥" }, { id: 6, name: "Dee", nick: "D", motto: "m", hand: "J♠ J♥" }],
    history: [night(C, 200, [["bob", 5], ["Dee", 6]]), night(C, 100, [["Ann", 1], ["Bob", 2]])],
    blackjack: { 6: { stack: 70000, bought: 50000, updated: 9, bj: { hands: 5, net: 20000 } } },
  });
  const page = await h.page({ seed: local });
  await page.locator(".foot-link", { hasText: "Import" }).click();
  await page.locator("#f-file").setInputFiles({ name: "poker-bank.json", mimeType: "application/json", buffer: Buffer.from(file) });
  await page.locator('[data-x="import-merge"]').click();
  await page.getByText(/Added 1 past session and 1 player\./).waitFor();
  const roster = await stored(page, RKEY), history = await stored(page, HKEY);
  assert.deepEqual(roster.map(r => r.name), ["Ann", "Bob", "Dee"]);
  assert.deepEqual(history.map(x => x.id), [200, 100]);
  const dee = roster.find(r => r.name === "Dee").id;
  assert.deepEqual(history[0].events.filter(e => e.t === "add").map(e => e.rid), [2, dee], "the file's Bob is this phone's Bob");
  assert.equal((await stored(page, "pokerbank.blackjack.v1")).records[dee].stack, 70000, "hidden-game records travel with Merge");
  await btn(page, "Leaderboard").click();
  assert.match(await page.locator("body").innerText(), /Dee/);
  assert.deepEqual(page.errors, []);
});

test("Export Data downloads a file that Import accepts on another phone (Replace)", async () => {
  const C = loadCore();
  const seed = { [RKEY]: ROSTER, [HKEY]: [night(C, 100, [["Ann", 1], ["Bob", 2], ["Cy", 3]])], [CKEY]: BOB };
  const a = await h.page({ seed });
  await a.locator(".foot-link", { hasText: "Export" }).click();
  const [dl] = await Promise.all([a.waitForEvent("download"), a.locator('[data-x="export-download"]').click()]);
  assert.match(dl.suggestedFilename(), /^poker-bank-\d{4}-\d\d-\d\d\.json$/);
  const text = fs.readFileSync(await dl.path(), "utf8");
  const d = C.DataFile.read(text);
  assert.equal(d.roster.length, 3); assert.equal(d.history.length, 1);

  const b = await h.page({ seed: { [RKEY]: [{ id: 1, name: "Zed", nick: "Z", motto: "m", hand: "2♠ 3♥" }] } });
  await b.locator(".foot-link", { hasText: "Import" }).click();
  await b.locator("#f-paste").fill(text);
  await b.locator('[data-x="import-paste"]').click();
  await b.locator('[data-x="import-apply"]').click();
  await b.waitForTimeout(300);
  assert.deepEqual((await stored(b, RKEY)).map(r => r.name), ["Ann", "Bob", "Cy"]);
  assert.equal((await stored(b, HKEY)).length, 1);
  assert.deepEqual([...a.errors, ...b.errors], []);
});
