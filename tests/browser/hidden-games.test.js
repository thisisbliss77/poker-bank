// Browser tests for the hidden games: blackjack, Ultimate Texas Hold'em, the shared bankroll, the secret boards and the reset.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { setup, btn, stored, taps, ROSTER, loadCore } = require("./harness");
const { clock } = require("../helpers");

let h;
test.before(async () => { h = await setup(); });
test.after(async () => { await h.close(); });

const JKEY = "pokerbank.blackjack.v1";
/** A finished night in which Ann won a Curtis Game, so the Curtis Game board (the hold'em door) shows. */
function history() {
  const C = loadCore(), l = new C.Ledger([], [], clock());
  const a = l.addPlayer("Ann", 2000, "CASH", 1), b = l.addPlayer("Bob", 2000, "CASH", 2);
  l.spinCurtis(); l.setCurtisWinners([a]);
  l.cashOutAll([{ pid: a, chips: 3000 }, { pid: b, chips: 1000 }]);
  return [{ id: 1, events: JSON.parse(JSON.stringify(l.events)), voided: [] }];
}
const ROSTER2 = ROSTER.slice(0, 2);

/** Plays out the hand on the table with simple moves until the next hand can start. */
async function playHand(page) {
  for (let i = 0; i < 60; i++) {
    const vis = await page.locator("[data-bj]:visible").evaluateAll(es => es.map(e => e.dataset.bj));
    if (vis.includes("next")) return;
    const m = ["ins:no", "ritual-skip", "stand", "check", "bet1", "fold"].find(x => vis.includes(x));
    if (m) await page.locator(`[data-bj="${m}"]`).first().click(); else await page.waitForTimeout(250);
  }
  throw new Error("the hand never finished");
}
const visibleText = page => page.evaluate(() => document.body.innerText);

test("blackjack opens on 7 taps of the title, plays hands, and keeps the bankroll", async () => {
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER2 } });
  await taps(page.locator(".home-title"));
  await page.getByText("Who's Playing?").waitFor();
  await page.locator('[data-bj="sit:1"]').click();
  await page.getByText(/Ann buys in for ₯500\.00/).waitFor();
  for (let hand = 0; hand < 5; hand++) {
    if (hand === 0) await page.locator('[data-bj="chip:2500"]').click();
    await page.locator('[data-bj="deal"]').click();
    await playHand(page);
    const j = await stored(page, JKEY), r = j.records[1], seat = j.table.seats.find(s => s.rid === 1);
    assert.equal(r.bj.hands, hand + 1);
    assert.equal(r.stack, seat.stack, "the bankroll follows the table");
    assert.equal(r.bj.net, r.stack - r.bought, "chips won or lost add up");
    await page.locator('[data-bj="next"]').click();
  }
  await page.locator('[data-bj="leave"]').click();
  await page.locator('[data-bj="close"]').click();
  assert.deepEqual(page.errors, []);
});

test("hold'em opens on 7 taps of the Curtis Game title and shares the bankroll", async () => {
  const seed = { "pokerbank.roster.v1": ROSTER2, "pokerbank.history.v1": history(),
    [JKEY]: { records: { 1: { stack: 42000, bought: 50000, updated: 1, bj: { hands: 4, net: -8000 } } }, table: null } };
  const page = await h.page({ seed });
  await btn(page, "Leaderboard").click();
  await taps(page.locator(".curtis-board h3"));
  await page.getByText("Who's Playing?").waitFor();
  assert.match(await visibleText(page), /₯420\.00/, "Ann's blackjack bankroll comes with her");
  await page.locator('[data-bj="sit:1"]').click();
  const amt = page.locator('[data-bj="amt-ok"]');
  if (await amt.isVisible().catch(() => false)) await amt.click();               // returning players choose how much to bring
  for (let hand = 0; hand < 5; hand++) {
    if (hand === 0) await page.locator('[data-bj="chip:500"]').click();
    await page.locator('[data-bj="deal"]').click();
    await playHand(page);
    const j = await stored(page, JKEY), r = j.records[1];
    assert.equal(r.uth.hands, hand + 1);
    assert.equal(r.bj.net + r.uth.net, r.stack - r.bought, "both games add up to the one bankroll");
    await page.locator('[data-bj="next"]').click();
  }
  assert.deepEqual(page.errors, []);
});

test("heads-up hold'em deals the same bets again in one tap", async () => {
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER2, "pokerbank.history.v1": history() } });
  await btn(page, "Leaderboard").click();
  await taps(page.locator(".curtis-board h3"));
  await page.getByText("Who's Playing?").waitFor();
  await page.locator('[data-bj="sit:1"]').click();
  const amt = page.locator('[data-bj="amt-ok"]');
  if (await amt.isVisible().catch(() => false)) await amt.click();
  await page.locator('[data-bj="chip:500"]').click();
  const deal = page.locator('[data-bj="deal"]');
  assert.equal((await deal.innerText()).trim(), "Deal");
  await deal.click();
  await playHand(page);
  assert.match(await deal.innerText(), /^Deal Again\s*₯10$/, "shows what goes out (Ante and Blind)");
  await deal.click();                                                             // one tap, no Next Hand
  const j = await stored(page, JKEY);
  assert.notEqual(j.uth.phase, "done");
  assert.equal(j.uth.round, 2);
  assert.equal(j.uth.seats[0].ante, 500, "same Ante as last hand");
  assert.deepEqual(page.errors, []);
});

test("Walk Away and Add Player sit in the top bar, open between hands, and fit small phones", async () => {
  const page = await h.page({ phone: "Galaxy S8", seed: { "pokerbank.roster.v1": ROSTER2 } });
  await taps(page.locator(".home-title"));
  await page.locator('[data-bj="sit:1"]').click();
  const add = page.locator('.bj-top [data-bj="pick"]'), leave = page.locator('.bj-top [data-bj="leave"]');
  assert.equal(await page.locator('.bj-rail [data-bj="leave"], .bj-rail [data-bj="pick"]').count(), 0, "no longer on the rail");
  assert.ok(await add.isEnabled() && await leave.isEnabled());
  const fits = await page.locator(".bj-top").evaluate(e => e.scrollWidth <= e.clientWidth && [...e.querySelectorAll("button")].every(b => b.getBoundingClientRect().right <= innerWidth));
  assert.ok(fits, "the top bar fits a 360px phone");
  await add.click(); await page.locator('[data-bj="sit:2"]').click();
  await page.locator('[data-bj="chip:2500"]').click();
  await page.locator('[data-bj="deal"]').click();
  const vis = await page.locator("[data-bj]:visible").evaluateAll(es => es.map(e => e.dataset.bj));
  if (!vis.includes("next")) assert.ok(await leave.isDisabled() && await add.isDisabled(), "closed during a hand");
  await playHand(page);
  await leave.click();
  assert.equal((await stored(page, JKEY)).table.seats.length, 1);
  assert.deepEqual(page.errors, []);
});

test("secret boards stay masked until everyone has played; 7 taps show Bankroll; hold-and-code reset", async () => {
  const recs = { 1: { stack: 60000, bought: 50000, updated: 1, bj: { hands: 3, net: 10000 } } };
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER2, [JKEY]: { records: recs, table: null } } });
  await btn(page, "Leaderboard").click();
  const boards = page.locator(".egg-board h3");
  assert.deepEqual(await boards.allInnerTexts(), ["???"], "only Ann has played blackjack, so its name stays hidden");
  await taps(page.locator(".report-head h2"));
  assert.deepEqual(await boards.allInnerTexts(), ["Bankroll", "???"]);
  assert.match(await page.locator(".egg-board").first().innerText(), /Ann[\s\S]*₯600\.00/);

  // press and hold the Bankroll title, then the code
  const title = page.locator(".egg-board h3[data-reset]"), box = await title.boundingBox();
  await page.mouse.move(box.x + 10, box.y + 5); await page.mouse.down(); await page.waitForTimeout(1500); await page.mouse.up();
  await page.getByText("Reset Secret Games").waitFor();
  assert.doesNotMatch(await visibleText(page), /777/, "the code is never shown");
  await page.locator("#f-code").fill("123");
  await page.locator('[data-x="egg-reset-ok"]').click();
  assert.ok(Object.keys((await stored(page, JKEY)).records).length, "a wrong code changes nothing");
  await page.locator("#f-code").fill("777");
  await page.locator('[data-x="egg-reset-ok"]').click();
  await page.waitForTimeout(300);
  const j = await stored(page, JKEY);
  assert.equal(Object.keys((j && j.records) || {}).length, 0, "every bankroll is cleared");
  assert.deepEqual(page.errors, []);
});

test("secret boards show each player's biggest win; older records without one still load", async () => {
  const recs = { 1: { stack: 60000, bought: 50000, updated: 1, bj: { hands: 3, net: 10000, best: 25000 }, uth: { hands: 2, net: -500, best: 0 } },
    2: { stack: 40000, bought: 50000, updated: 1, bj: { hands: 2, net: -10000 } } };
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER2, [JKEY]: { records: recs, table: null } } });
  await btn(page, "Leaderboard").click();
  const [bjBoard, uthBoard] = await page.locator(".egg-board").allInnerTexts();
  assert.match(bjBoard, /Ann\s*Best ₯250\.00/);
  assert.doesNotMatch(bjBoard, /Bob\s*Best/, "no best saved, none shown");
  assert.doesNotMatch(uthBoard, /Best/, "no winning hand yet, none shown");
  assert.deepEqual(page.errors, []);
});

test("both blackjack names show once every roster player has played", async () => {
  const recs = { 1: { stack: 60000, bought: 50000, updated: 1, bj: { hands: 3, net: 10000 } }, 2: { stack: 40000, bought: 50000, updated: 1, bj: { hands: 2, net: -10000 }, uth: { hands: 1, net: 0 } } };
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER2, [JKEY]: { records: recs, table: null } } });
  await btn(page, "Leaderboard").click();
  assert.deepEqual(await page.locator(".egg-board h3").allInnerTexts(), ["Blackjack", "????"]);
});
