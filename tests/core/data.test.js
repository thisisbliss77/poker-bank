// Core unit tests: chip sets, players' chip sets, Export / Import / Merge.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadCore } = require("../load-core");
const { clock } = require("../helpers");

const J = x => JSON.parse(JSON.stringify(x));
const same = (a, b, m) => assert.deepEqual(J(a), J(b), m);
const BOB = [{ cents: 5, color: "red", count: 250 }, { cents: 25, color: "green", count: 100 }, { cents: 100, color: "black", count: 50 },
  { cents: 500, color: "purple", count: 25 }, { cents: 1000, color: "yellow", count: 25 }, { cents: 5000, color: "orange", count: 25 }];

test("chip sets: normalize, apply and the smallest unit", () => {
  const C = loadCore();
  same(C.ChipSet.normalize([1, 2, 3, 4, 5]).map(c => c.count), [1, 2, 3, 4, 5], "first-version saves were five counts");
  assert.equal(C.ChipSet.normalize(BOB.slice(0, 4)), null, "at least 5 chips");
  assert.equal(C.ChipSet.normalize([...BOB, BOB[0]]), null, "values must differ");
  assert.equal(C.ChipSet.normalize(BOB.map(c => ({ ...c, color: "red" }))), null, "colors must differ");
  C.ChipSet.apply(BOB);
  same(C.Chips.denoms(), [5, 25, 100, 500, 1000, 5000]);
  assert.equal(C.CFG.unit, 5);
  C.ChipSet.apply([{ cents: 25, color: "green", count: 1 }, { cents: 100, color: "black", count: 1 }, { cents: 500, color: "purple", count: 1 }, { cents: 1000, color: "yellow", count: 1 }, { cents: 2500, color: "blue", count: 1 }]);
  assert.equal(C.CFG.unit, 25, "buy-ins must be multiples of the smallest chip");
  const l = new C.Ledger();
  assert.throws(() => l.addPlayer("Ann", 2010, "CASH"), /multiple of \$0.25/);
  assert.equal(C.ChipSet.value(BOB), 250 * 5 + 100 * 25 + 50 * 100 + 25 * 500 + 25 * 1000 + 25 * 5000);
});

test("starter stacks and suggestions", () => {
  const C = loadCore(); C.ChipSet.apply(BOB);
  same(C.ChipSet.starter(2000), [40, 20, 8, 1, 0, 0], "$2 red, $5 green, $8 black, $5 purple");
  assert.equal(C.Chips.total(C.ChipSet.starter(5000)), 5000);
  assert.equal(C.ChipSet.starter(1234), null);
  same(C.ChipSet.suggest(6000), [0, 0, 0, 0, 1, 1]);
  same(C.ChipSet.suggest(6000, [0, 0, 0, 0, 10, 0]).slice(4), [6, 0], "keeps to what's left in the box");
  assert.equal(C.Chips.total(C.ChipSet.suggest(6000, [100, 100, 100, 100, 0, 0])), 6000, "falls back when big chips are gone");
});

test("chips left in the box follow buy-ins and cash-outs", () => {
  const C = loadCore(); C.ChipSet.apply(BOB);
  const l = new C.Ledger([], [], clock());
  const a = l.addPlayer("Ann", 2000, "CASH", null, [40, 20, 8, 1, 0, 0]);
  same(C.ChipSet.leftBySlot(BOB, l.events), [210, 80, 42, 24, 25, 25]);
  l.cashOut(a, 0, "CASH", true, [0, 0, 0, 0, 2, 0]);
  same(C.ChipSet.leftBySlot(BOB, l.events), [210, 80, 42, 24, 27, 25]);
  same(C.ChipSet.room(BOB, 0), { value: C.ChipSet.value(BOB), onTable: 0, left: C.ChipSet.value(BOB) });
});

test("players' chip sets: switch, save and switch back", () => {
  const C = loadCore();
  const plain = C.DEFAULT_CHIPS.map(c => ({ ...c, count: 100 }));
  let cs = C.ChipSets.clean(null);
  assert.equal(C.ChipSets.use(cs, plain, 2), null, "Bob has no set yet");
  cs = C.ChipSets.saveAs(cs, BOB, 2);
  assert.equal(cs.owner, 2);
  const back = C.ChipSets.use(cs, BOB, null);
  same(back.set, BOB, "the plain set was the one in use when Bob's was saved");
  const again = C.ChipSets.use(back.cs, plain, 2);
  same(again.set, BOB);
  same(again.cs.base, plain);
  same(C.ChipSets.clean({ sets: { 2: BOB, 9: BOB, x: BOB }, owner: 9 }, new Set([2])), { sets: { 2: BOB }, owner: null, base: null });
});

/** A finished session for the export tests. */
function session(C, id, rids, names = ["Ann", "Bob"]) {
  const l = new C.Ledger([], [], clock(id * 1e6));
  const ps = names.map((n, i) => l.addPlayer(n, 2000, "CASH", rids[i]));
  l.cashOutAll(ps.map((pid, i) => ({ pid, chips: i ? 1000 : 3000 })));
  return { id, events: J(l.events), voided: [] };
}

test("Export then Import gives back the same data", () => {
  const C = loadCore();
  const roster = [{ id: 1, name: "Ann", nick: "A", motto: "m", hand: "A♠ K♥" }, { id: 2, name: "Bob" }];
  const history = [session(C, 5, [1, 2])];
  const bj = { 1: { stack: 60000, bought: 50000, updated: 1, bj: { hands: 3, net: 10000 } } };
  const text = C.DataFile.make({ roster, history, session: null, chips: BOB, blackjack: bj, blackjackPot: { amount: 12345, resets: 1 }, chipSets: { sets: { 2: BOB }, owner: 2 } }, 1000);
  const d = C.DataFile.read(text);
  same(d.roster, roster); same(d.history, history); assert.equal(d.session, null);
  same(d.chips, BOB); assert.equal(d.blackjack[1].stack, 60000); assert.equal(d.blackjackPot.amount, 12345);
  same(d.chipSets.sets[2], BOB); assert.equal(d.exportedAt, 1000);
  assert.match(C.DataFile.fileName(Date.UTC(2026, 11, 8, 12)), /^poker-bank-2026-12-0\d\.json$/);
});

test("Import refuses damaged or foreign files", () => {
  const C = loadCore();
  const ok = JSON.parse(C.DataFile.make({ roster: [{ id: 1, name: "Ann" }], history: [session(C, 5, [1, null])] }));
  const bad = (f, re) => { const d = J(ok); f(d); assert.throws(() => C.DataFile.read(JSON.stringify(d)), re); };
  assert.throws(() => C.DataFile.read(""), /empty/);
  assert.throws(() => C.DataFile.read("{nope"), /couldn't be read/);
  bad(d => (d.app = "Other"), /isn't a Poker Bank export/);
  bad(d => (d.format = 99), /newer version/);
  bad(d => d.roster.push({ id: 1, name: "Dup" }), /player record/);
  bad(d => (d.history[0].events.find(e => e.t === "out").payout += 100), /past session/);
  bad(d => (d.chips = [1, 2]), /chip set/);
  const withBom = "﻿" + JSON.stringify(ok);
  assert.equal(C.DataFile.read(withBom).roster.length, 1);
  const d = J(ok); d.roster[0].photo = "javascript:alert(1)";
  assert.equal(C.DataFile.read(JSON.stringify(d)).roster[0].photo, undefined, "a bad photo is dropped, not the player");
});

test("Merge matches players by name and keeps both phones' sessions", () => {
  const C = loadCore();
  const local = { roster: [{ id: 1, name: "Ann" }, { id: 2, name: "Bob" }], history: [session(C, 10, [1, 2])], session: null, chips: BOB,
    blackjack: { 1: { stack: 50000, bought: 50000, updated: 5 } }, chipSets: { sets: { 1: BOB }, owner: null } };
  const fileRoster = [{ id: 1, name: "  bob ", nick: "Bobby", motto: "Hi", hand: "Q♠ Q♥" }, { id: 7, name: "Cy" }];
  const file = { roster: fileRoster, history: [session(C, 20, [1, 7], ["Bob", "Cy"]), session(C, 10, [1, 7], ["Bob", "Cy"])],
    session: { events: [{}] }, blackjack: { 1: { stack: 90000, bought: 50000, updated: 9 } }, chipSets: { sets: { 1: BOB, 7: BOB } } };
  const m = C.DataFile.merge(local, file);
  same(m.roster.map(r => [r.id, r.name, r.nick || null]), [[1, "Ann", null], [2, "Bob", "Bobby"], [3, "Cy", null]]);
  assert.equal(m.addedPlayers, 1); assert.equal(m.addedSessions, 1); assert.equal(m.sameSessions, 1);
  same(m.history.map(h => h.id), [20, 10]);
  same(m.history[0].events.filter(e => e.t === "add").map(e => e.rid), [2, 3], "the file's player numbers are moved to this phone's");
  assert.equal(m.blackjack[2].stack, 90000, "file's Bob record lands on this phone's Bob");
  same(Object.keys(m.chipSets.sets).sort(), ["1", "2", "3"]);
  same(m.chipSets.sets[1], BOB, "this phone's own sets win");
  assert.ok(m.skippedLive);
  assert.match(C.DataFile.mergeSummary(m), /Added 1 past session and 1 player\. .*game in progress/);
  const again = C.DataFile.merge(m, file);
  assert.equal(again.addedSessions, 0); assert.equal(again.addedPlayers, 0);
  assert.match(C.DataFile.mergeSummary({ ...again, skippedLive: false }), /Nothing new/);
});

test("Merge keeps the copy of a session with more edits", () => {
  const C = loadCore();
  const s = session(C, 10, [1, 2]);
  const longer = J(s);
  const l = new C.Ledger(longer.events, longer.voided); l.reopen(); l.conclude();
  const local = { roster: [{ id: 1, name: "Ann" }, { id: 2, name: "Bob" }], history: [s], session: null };
  const m = C.DataFile.merge(local, { roster: local.roster, history: [{ id: 10, events: l.events, voided: l.voided }] });
  assert.equal(m.updatedSessions, 1);
  assert.equal(m.history[0].voided.length, 1);
});

test("Merge drops sessions that fail the ledger check", () => {
  const C = loadCore();
  const bad = session(C, 30, [1, 2]); bad.events.find(e => e.t === "out").payout += 100;
  const m = C.DataFile.merge({ roster: [], history: [], session: null }, { roster: [{ id: 1, name: "Ann" }, { id: 2, name: "Bob" }], history: [bad] });
  assert.equal(m.badSessions, 1); assert.equal(m.history.length, 0);
});
