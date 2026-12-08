// Money audit: every session must reconcile to the cent.
// 15 hand-written scenarios, then 20,000 random sessions (seeded, so any failure can be replayed).
// Set AUDIT_SESSIONS to run more or fewer random sessions.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadCore } = require("../load-core");
const { rng, clock } = require("../helpers");

const C = loadCore();
const { Ledger, Report } = C;
const N = Number(process.env.AUDIT_SESSIONS || 20000);

/** Every reconciliation check on the report passes. */
function reconciles(l, where) {
  for (const c of Report.checks(l)) {
    // This check flags chips still on the table or a forced count, so it only has to agree with the numbers.
    if (c.label === "Chips bought = chips cashed out") { assert.equal(c.ok, l.chipsInPlay === 0, `${where}: ${c.label}`); continue; }
    assert.ok(c.ok, `${where}: ${c.label} — ${c.detail}`);
  }
  const exact = l.players().reduce((s, p) => s + p.exactNet, 0);
  assert.equal(exact + l.chipsInPlay, 0, `${where}: exact results balance`);
  assert.ok(Ledger.valid(JSON.parse(JSON.stringify(l.events)), JSON.parse(JSON.stringify(l.voided))), `${where}: log passes Ledger.valid`);
}

/** Pays every line of the Settle Up plan, then checks that nobody owes or is owed anything. */
function settleAll(l, r, where) {
  for (let guard = 0; guard < 100; guard++) {
    const plan = Report.settleUp(l); assert.ok(plan, `${where}: Settle Up is ready`);
    if (!plan.length) break;
    const t = plan[0], how = m => (m === "CASH" || m === "VENMO" ? m : r() < 0.5 ? "CASH" : "VENMO");
    if (t.kind === "iou-bank") l.settle(t.fromPid, t.cents, "CASH");
    else if (t.method === "SPLIT") { l.pay(null, t.toPid, t.parts.CASH, "CASH"); l.pay(null, t.toPid, t.parts.VENMO, "VENMO"); }
    else l.pay(t.fromPid, t.toPid, t.cents, t.kind === "bank" ? t.method : how(t.method));
    reconciles(l, `${where} (settling)`);
  }
  assert.deepEqual(Report.settleUp(l).length, 0, `${where}: plan is empty once paid`);
  for (const p of l.players()) { assert.equal(p.iou, 0, `${where}: ${p.name} owes nothing`); assert.equal(p.due, 0, `${where}: ${p.name} is owed nothing`); }
  assert.equal(l.cash + l.venmo + l.roundingNet, 0, `${where}: the bank ends with exactly minus the rounding`);
  assert.equal(l.players().reduce((s, p) => s + p.actualNet, 0), l.roundingNet, `${where}: what players actually won adds up to the rounding`);
}

const fresh = (seed = 1) => new Ledger([], [], clock(), rng(seed));
const scenarios = {
  "everyone pays cash and cashes out for cash": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
    l.cashOut(a, 2500, "CASH"); l.cashOut(b, 1500, "CASH"); l.conclude();
    assert.equal(l.cash, 0);
  },
  "exact 50¢ payouts alternate and even out": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
    l.cashOut(a, 2550, "CASH");
    assert.equal(l.roundingNet, 50); assert.equal(l.cash, 4000 - 2600);
    l.cashOut(b, 1450, "CASH");
    assert.equal(l.roundingNet, 50 - 50); assert.equal(l.cash, 0);
  },
  "rounding down leaves the bank ahead": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
    l.cashOut(a, 2520, "CASH"); l.cashOut(b, 1480, "CASH");
    assert.equal(l.roundingNet, -20 + 20); assert.equal(l.cash, 0);
    const c = fresh(), x = c.addPlayer("X", 2000, "CASH"), y = c.addPlayer("Y", 2000, "CASH");
    c.cashOut(x, 2520, "CASH"); c.cashOut(y, 1460, "CASH", true);
    assert.equal(c.roundingNet, -20 + 40); reconciles(c, "rounding down (forced short)");
  },
  "an IOU is repaid from chips": l => {
    const a = l.addPlayer("Ann", 5000, "IOU"), b = l.addPlayer("Bob", 5000, "CASH");
    l.cashOut(a, 7000, "CASH"); l.cashOut(b, 3000, "CASH");
    assert.equal(l.player(a).iou, 0); assert.equal(l.cash, 0);
  },
  "a busted IOU player owes the bank": l => {
    const a = l.addPlayer("Ann", 5000, "IOU"), b = l.addPlayer("Bob", 5000, "CASH");
    l.cashOut(a, 0, "CASH"); l.cashOut(b, 10000, "CASH");
    assert.equal(l.player(a).iou, 5000); assert.equal(l.cash, -5000);
    l.settle(a, 5000, "CASH"); assert.equal(l.cash, 0);
  },
  "re-buys and buying back in": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
    l.buyIn(a, 2000, "CASH"); l.cashOut(a, 0, "CASH"); l.buyIn(a, 2000, "IOU"); l.buyIn(b, 1000, "CASH");
    l.cashOut(a, 4500, "CASH"); l.cashOut(b, 4500, "CASH");
    assert.equal(l.player(a).exactNet, -1500);
  },
  "Settle Up with the bank's cash, IOUs and a cover": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 3000, "IOU"), c = l.addPlayer("Cy", 1000, "IOU");
    l.cashOutAll([{ pid: a, chips: 4530 }, { pid: b, chips: 970 }, { pid: c, chips: 500 }]);
  },
  "transfer payouts": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
    l.cashOut(a, 3000, "VENMO"); l.cashOut(b, 1000, "CASH");
    assert.equal(l.venmo, -3000); assert.equal(l.cash, 3000);
  },
  "IOU taken while a Settle Up payout is waiting": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
    l.cashOut(a, 3000, "PLAN"); l.buyIn(a, 1000, "IOU"); l.cashOut(a, 500, "PLAN"); l.cashOut(b, 1500, "PLAN"); l.conclude();
  },
  "IOU paid to the bank before the end": l => {
    const a = l.addPlayer("Ann", 4000, "IOU"), b = l.addPlayer("Bob", 4000, "CASH");
    l.settle(a, 1500, "CASH"); l.cashOutAll([{ pid: a, chips: 1000 }, { pid: b, chips: 7000 }]);
  },
  "a count that comes up short is forced": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
    l.cashOutAll([{ pid: a, chips: 2500 }, { pid: b, chips: 1000 }], true);
    assert.equal(l.chipsInPlay, 500);
  },
  "chip counts by color at buy-in and cash-out": l => {
    const a = l.addPlayer("Ann", 2000, "CASH", null, [0, 0, 5, 1, 1]), b = l.addPlayer("Bob", 1630, "IOU", null, [1, 1, 1, 1, 1]);
    l.cashOutAll([{ pid: a, counts: [2, 2, 10, 2, 1] }, { pid: b, counts: [0, 0, 6, 1, 0] }], true);
    reconciles(l, "counts");
  },
  "ten players, everyone in on IOUs": l => {
    const ids = Array.from({ length: 10 }, (_, i) => l.addPlayer(`P${i}`, 2000, "IOU"));
    l.startSession();
    l.cashOutAll(ids.map((pid, i) => ({ pid, chips: [5000, 0, 0, 3000, 1000, 2000, 0, 4000, 5000, 0][i] })));
  },
  "undo after a cash-out restores the bank": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"); l.addPlayer("Bob", 2000, "CASH");
    const before = l.cash; l.cashOut(a, 2550, "CASH"); l.undo();
    assert.equal(l.cash, before); assert.equal(l.roundingNet, 0);
  },
  "reopen, more play, end again": l => {
    const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "IOU");
    l.cashOutAll([{ pid: a, chips: 3000 }, { pid: b, chips: 1000 }]); l.reopen();
    l.addPlayer("Cy", 2000, "CASH"); const c = l.players().find(p => p.name === "Cy").id;
    l.cashOut(c, 2000, "PLAN"); l.conclude();
  },
};

test("15 audit scenarios reconcile to the cent", async t => {
  assert.equal(Object.keys(scenarios).length, 15);
  for (const [name, run] of Object.entries(scenarios)) {
    await t.test(name, () => {
      const l = fresh(); run(l); reconciles(l, name);
      if (!l.players().some(p => p.active) && l.players().length) {
        if (l.isConcluded) l.reopen();
        if (l.chipsInPlay === 0) settleAll(l, rng(1), name);
      }
    });
  }
});

/** One random session: buy-ins, re-buys, cash-outs, IOU payments and seat moves, checked after every step. */
function randomSession(seed) {
  const r = rng(seed), l = new Ledger([], [], clock(), r), pick = a => a[Math.floor(r() * a.length)];
  const amt = (max = 10000) => 5 * (1 + Math.floor(r() * (max / 5)));
  const where = `seed ${seed}`;
  const n = 2 + Math.floor(r() * 9);
  for (let i = 0; i < n; i++) l.addPlayer(`P${i}`, amt(), r() < 0.3 ? "IOU" : "CASH");
  if (r() < 0.5) l.startSession();
  const steps = Math.floor(r() * 25);
  for (let k = 0; k < steps; k++) {
    const ps = l.players(), active = ps.filter(p => p.active), idle = ps.filter(p => !p.active), x = r();
    if (x < 0.35 && active.length) l.buyIn(pick(active).id, amt(5000), r() < 0.3 ? "IOU" : "CASH");
    else if (x < 0.55 && active.length > 1) {
      const p = pick(active), max = l.chipsInPlay;
      l.cashOut(p.id, 5 * Math.floor(r() * (max / 5 + 1)), pick(["CASH", "VENMO", "PLAN"]), true);
    } else if (x < 0.65 && idle.length && active.length < 10) l.buyIn(pick(idle).id, amt(), r() < 0.4 ? "IOU" : "CASH");
    else if (x < 0.75) { const owes = ps.filter(p => p.iou > 0); if (owes.length) { const p = pick(owes); l.settle(p.id, 1 + Math.floor(r() * p.iou), "CASH"); } }
    else if (x < 0.8 && l.isStarted && active.length) l.movePlayer(pick(active).id, Math.floor(r() * 10));
    else if (x < 0.85 && l.events.length > n * 2) l.undo();
    reconciles(l, `${where} step ${k}`);
  }
  // End of the night: count everyone still holding chips. Usually exact; sometimes the count is off and forced.
  const active = l.players().filter(p => p.active);
  let left = l.chipsInPlay;
  if (active.length) {
    const entries = active.map((p, i) => {
      const chips = i === active.length - 1 ? left : 5 * Math.floor(r() * (left / 5 + 1)); left -= chips;
      return { pid: p.id, chips, method: pick(["PLAN", "PLAN", "CASH", "VENMO"]) };
    });
    const off = r() < 0.1;
    if (off) entries[0].chips += 5 * (1 + Math.floor(r() * 100));
    l.cashOutAll(entries, off);
  } else l.conclude();
  reconciles(l, `${where} concluded`);
  if (l.chipsInPlay === 0) settleAll(l, r, where);
  // Every so often, undo the whole night step by step: the books must balance after every undo.
  if (seed % 25 === 0) { while (l.canUndo) { l.undo(); reconciles(l, `${where} undo`); } assert.equal(l.players().length, 0); }
  return l;
}

test(`${N.toLocaleString("en-US")} random sessions reconcile to the cent`, () => {
  let settled = 0;
  for (let seed = 1; seed <= N; seed++) { const l = randomSession(seed); if (l.chipsInPlay === 0) settled++; }
  assert.ok(settled > N * 0.8, `most sessions were fully settled (${settled})`);
});
