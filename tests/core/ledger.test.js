// Core unit tests: money, chips, the session ledger, reports and stats.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadCore } = require("../load-core");
const { rng, clock } = require("../helpers");

const fresh = (seed = 1) => { const C = loadCore(); return { C, l: new C.Ledger([], [], clock(), rng(seed)) }; };
const same = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);
const check = (C, l) => Object.fromEntries(C.Report.checks(l).map(c => [c.label, c.ok]));

test("Money.parse reads dollar amounts into cents", () => {
  const { C } = fresh();
  const cases = { "20": 2000, "$20": 2000, "20.5": 2050, "20.05": 2005, ".25": 25, "1,000": 100000, " $ 7 ": 700, "0": 0 };
  for (const [s, c] of Object.entries(cases)) assert.equal(C.Money.parse(s), c, s);
  for (const s of ["", "abc", "1.234", "1,00", "1.2.3", "-5", null, "1000000000"]) assert.equal(C.Money.parse(s), null, String(s));
});

test("Money.fmt, signed and round", () => {
  const { C } = fresh();
  assert.equal(C.Money.fmt(123456), "$1,234.56");
  assert.equal(C.Money.fmt(-5), "-$0.05");
  assert.equal(C.Money.signed(100), "+$1.00");
  assert.equal(C.Money.signed(-100), "-$1.00");
  assert.equal(C.Money.round(1049), 1000);
  assert.equal(C.Money.round(1050), 1100, "Money.round on its own rounds 50 cents up; cash-outs alternate (see the 50¢ tests)");
  assert.equal(C.Money.round(0), 0);
  assert.throws(() => C.Money.round(-1));
});

test("Chips.total checks counts against the chip set", () => {
  const { C } = fresh();
  same([...C.Chips.denoms()], [5, 25, 100, 500, 1000]);
  assert.equal(C.Chips.total([1, 1, 1, 1, 1]), 1630);
  assert.throws(() => C.Chips.total([1, 1, 1]), C.LedgerError);
  assert.throws(() => C.Chips.total([1, 1, 1, 1, -1]), C.LedgerError);
  assert.equal(C.Chips.parseCount(""), 0);
  assert.equal(C.Chips.parseCount("123456"), null);
});

test("buy-in, re-buy and cash-out with payout rounded to the dollar", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
  l.buyIn(a, 1000, "CASH");
  assert.equal(l.totalIn, 5000);
  const q = l.quote(b, 1260);
  assert.equal(q.payout, 1300); assert.equal(q.rounding, 40);
  l.cashOut(b, 1260, "CASH");
  l.cashOut(a, 3740, "CASH");
  assert.equal(l.chipsInPlay, 0);
  assert.equal(l.roundingNet, 40 - 40);
  assert.equal(l.cash, 5000 - 1300 - 3700);
  assert.ok(Object.values(check(C, l)).every(Boolean));
});

test("chips repay the player's own IOU before anything is paid out", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "IOU"), b = l.addPlayer("Bob", 2000, "CASH");
  const e = l.cashOut(a, 2500, "CASH");
  assert.equal(e.repaid, 2000); assert.equal(e.payout, 500);
  assert.equal(l.player(a).iou, 0);
  l.cashOut(b, 1500, "CASH");
  assert.ok(Object.values(check(C, l)).every(Boolean));
});

test("a short stack only repays part of the IOU", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "IOU"); l.addPlayer("Bob", 2000, "CASH");
  const e = l.cashOut(a, 500, "CASH");
  assert.equal(e.repaid, 500); assert.equal(e.payout, 0);
  assert.equal(l.player(a).iou, 1500);
});

test("ledger rejects bad input", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH");
  assert.throws(() => l.addPlayer("ann", 2000, "CASH"), /already a player/);
  assert.throws(() => l.addPlayer("", 2000, "CASH"), /Enter a name/);
  assert.throws(() => l.addPlayer("Cy", 2003, "CASH"), /multiple/);
  assert.throws(() => l.addPlayer("Cy", 0, "CASH"), /more than/);
  assert.throws(() => l.addPlayer("Cy", 2000, "VENMO"), /cash or an IOU/);
  assert.throws(() => l.addPlayer("Cy", C.CFG.maxBuy + 5, "CASH"), /limit/);
  assert.throws(() => l.cashOut(a, 2000, "BITCOIN"), C.LedgerError);
  assert.throws(() => l.cashOut(a, 2500, "CASH"), /more than/);   // more than is on the table
  assert.equal(l.events.length, 2);
});

test("the last player must cash out exactly what's on the table unless forced", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH");
  assert.throws(() => l.cashOut(a, 1500, "CASH"), /last player/);
  l.cashOut(a, 1500, "CASH", true);
  assert.equal(l.chipsInPlay, 500);
});

test("buy-in chip counts must add up", () => {
  const { l } = fresh();
  assert.throws(() => l.addPlayer("Ann", 2000, "CASH", null, [0, 0, 0, 0, 1]), /don't add up/);
  const a = l.addPlayer("Ann", 2000, "CASH", null, [0, 0, 0, 2, 1]);
  same(l.events[1].counts, [0, 0, 0, 2, 1]);
  same(l.events[1].denoms, [5, 25, 100, 500, 1000]);
  l.cashOut(a, 0, "CASH", true, [0, 0, 20, 0, 0]);
  assert.equal(l.chipsOut, 2000);
});

test("undo removes a new player together with their first buy-in", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"); l.addPlayer("Bob", 2000, "CASH");
  l.buyIn(a, 500, "CASH");
  assert.match(l.describeLast(), /Ann's \$5.00 buy-in/);
  l.undo(); assert.equal(l.totalIn, 4000);
  assert.match(l.describeLast(), /adding Bob/);
  const removed = l.undo();
  same(removed.map(e => e.t), ["add", "buy"]);
  assert.equal(l.players().length, 1);
  assert.equal(l.voided.length, 3);
  assert.throws(() => new (loadCore().Ledger)().undo(), /Nothing to undo/);
});

test("undo of a late arrival also removes their seat", () => {
  const { l } = fresh();
  l.addPlayer("Ann", 2000, "CASH"); l.addPlayer("Bob", 2000, "CASH"); l.startSession();
  l.addPlayer("Cy", 2000, "CASH");
  assert.equal(l.seating().length, 3);
  same(l.undo().map(e => e.t), ["add", "buy", "seat"]);
  assert.equal(l.seating().length, 2);
});

test("concluded sessions are locked until reopened", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH");
  assert.throws(() => new (loadCore().Ledger)().conclude(), /Nothing to end/);
  l.cashOut(a, 2000, "CASH"); l.conclude();
  assert.ok(l.isConcluded);
  assert.throws(() => l.addPlayer("Bob", 2000, "CASH"), /concluded/);
  l.reopen();
  assert.ok(!l.isConcluded);
  l.addPlayer("Bob", 2000, "CASH");
});

test("Start Session seats the dealer at the bottom and everyone in a unique seat", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const { C, l } = fresh(seed);
    const n = 2 + (seed % 9);
    for (let i = 0; i < n; i++) l.addPlayer(`P${i}`, 2000, "CASH");
    const dealer = l.startSession();
    const t = l.table();
    assert.equal(t.length, C.TABLE_SEATS);
    assert.equal(t[C.DEALER_SEAT], dealer);
    assert.equal(l.buttonSeat, C.DEALER_SEAT);
    assert.equal(new Set(t.filter(x => x != null)).size, n);
    const pos = l.positions();
    assert.equal(Object.keys(pos).length, n);
    assert.ok(Object.values(pos)[0] != null);
  }
  const { l } = fresh();
  l.addPlayer("Ann", 2000, "CASH");
  assert.throws(() => l.startSession(), /at least 2/);
});

test("positions for two and three players", () => {
  const { C, l } = fresh();
  l.addPlayer("Ann", 2000, "CASH"); l.addPlayer("Bob", 2000, "CASH"); l.startSession();
  same(Object.values(l.positions()).sort(), ["BB", "BTN/SB"]);
  assert.equal(l.positions()[C.DEALER_SEAT], "BTN/SB");
  l.addPlayer("Cy", 2000, "CASH");
  same(Object.values(l.positions()).sort(), ["BB", "BTN", "SB"]);
});

test("moving and swapping seats keeps the dealer button with the dealer", () => {
  const { C, l } = fresh(3);
  const ids = ["Ann", "Bob", "Cy", "Dee"].map(n => l.addPlayer(n, 2000, "CASH"));
  const dealer = l.startSession();
  const t = l.table(), open = t.findIndex(x => x == null);
  assert.ok(l.movePlayer(dealer, open));
  assert.equal(l.seatOf(dealer), open);
  assert.equal(l.buttonSeat, open);
  const other = ids.find(id => id !== dealer), otherSeat = l.seatOf(other);
  l.movePlayer(dealer, otherSeat);                 // swap
  assert.equal(l.seatOf(dealer), otherSeat);
  assert.equal(l.seatOf(other), open);
  assert.equal(l.table()[l.buttonSeat], dealer);
  assert.equal(l.movePlayer(dealer, otherSeat), false);
  assert.throws(() => l.movePlayer(dealer, C.TABLE_SEATS), /doesn't exist/);
});

test("Move Button passes clockwise to the next occupied seat", () => {
  const { C, l } = fresh(5);
  for (const n of ["Ann", "Bob", "Cy"]) l.addPlayer(n, 2000, "CASH");
  l.startSession();
  const seen = [];
  for (let i = 0; i < 3; i++) seen.push(l.moveButton());
  assert.equal(new Set(seen).size, 3);
  assert.equal(seen[2], C.DEALER_SEAT);
});

test("a cashed-out player leaves the table and buying back in takes a seat", () => {
  const { l } = fresh(7);
  const a = l.addPlayer("Ann", 2000, "CASH"); l.addPlayer("Bob", 2000, "CASH"); l.addPlayer("Cy", 2000, "CASH");
  l.startSession();
  l.cashOut(a, 1000, "CASH");
  assert.equal(l.seatOf(a), -1);
  l.buyIn(a, 2000, "CASH");
  assert.ok(l.seatOf(a) >= 0);
  assert.equal(l.player(a).inNow, 2000);
});

test("the table holds 10", () => {
  const { l } = fresh();
  for (let i = 0; i < 10; i++) l.addPlayer(`P${i}`, 2000, "CASH");
  assert.throws(() => l.addPlayer("P10", 2000, "CASH"), /seats 10/);
  l.startSession();
  assert.throws(() => l.addPlayer("P10", 2000, "CASH"), /table is full/);
});

test("Cash Everyone Out is all or nothing", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "IOU");
  assert.throws(() => l.cashOutAll([{ pid: a, chips: 2000 }]), /every player/);
  assert.throws(() => l.cashOutAll([{ pid: a, chips: 2000 }, { pid: b, chips: 1000 }]), /short/);
  assert.throws(() => l.cashOutAll([{ pid: a, chips: 2000 }, { pid: b, chips: 2003 }], true), /multiple/);
  assert.equal(l.events.length, 4);
  l.cashOutAll([{ pid: a, chips: 3000 }, { pid: b, chips: 1000 }]);
  assert.ok(l.isConcluded);
  assert.equal(l.player(a).due, 3000);
  assert.equal(l.player(b).iou, 1000);
});

test("Settle Up: the bank pays winners from its cash, IOU holders pay winners directly", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 3000, "IOU"), c = l.addPlayer("Cy", 1000, "CASH");
  l.cashOutAll([{ pid: a, chips: 4500 }, { pid: b, chips: 500 }, { pid: c, chips: 1000 }]);
  const plan = C.Report.settleUp(l);
  // bank holds $30 cash: pays Ann $30 (biggest payout first) ... then Bob's $25 IOU pays Ann $15 and Cy $10
  same(plan.map(t => [t.from, t.to, t.cents, t.kind]), [
    ["The bank", "Ann", 3000, "bank"], ["Bob", "Ann", 1500, "iou"], ["Bob", "Cy", 1000, "iou"]]);
  l.pay(null, a, 3000, "CASH"); l.pay(b, a, 1500, "VENMO"); l.pay(b, c, 1000, "CASH");
  same(C.Report.settleUp(l), []);
  assert.ok(Object.values(check(C, l)).every(Boolean));
  assert.match(C.Report.shareText(l), /Everyone is settled/);
});

test("Settle Up: bank covers rounding and leftover IOUs are owed to the bank", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 1000, "IOU"), b = l.addPlayer("Bob", 1000, "IOU");
  l.cashOutAll([{ pid: a, chips: 1550 }, { pid: b, chips: 450 }]);
  const plan = C.Report.settleUp(l);
  // Ann: 1000 repaid... no: Ann repays her own IOU, payout round(550) = 600. Bob: 450 repays, owes 550.
  assert.equal(l.player(a).due, 600);
  assert.equal(l.player(b).iou, 550);
  same(plan.map(t => [t.from, t.to, t.cents, t.kind]), [["Bob", "Ann", 550, "iou"], ["The bank", "Ann", 50, "cover"]]);
});

test("an IOU taken while a Settle Up payout is waiting is netted", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"); l.addPlayer("Bob", 2000, "CASH");
  l.cashOut(a, 3000, "PLAN");
  assert.equal(l.player(a).due, 3000);
  l.buyIn(a, 1000, "IOU");
  const p = l.player(a);
  assert.equal(p.offset, 1000); assert.equal(p.iou, 0); assert.equal(p.due, 2000);
});

test("IOU payments to the bank", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "IOU");
  assert.throws(() => l.settle(a, 500, "VENMO"), /cash only/);
  assert.throws(() => l.settle(a, 2500, "CASH"), /only owes/);
  l.settle(a, 500, "CASH");
  assert.equal(l.player(a).iou, 1500);
  assert.equal(l.cash, 500);
});

test("Curtis Game rounds and winners", () => {
  const { C, l } = fresh(11);
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
  assert.throws(() => l.setCurtisWinners([a]), /Spin/);
  const i = l.spinCurtis();
  assert.equal(l.curtisGame, C.CURTIS_GAMES[i]);
  l.setCurtisWinners([a, b]);
  l.spinCurtis(true); l.setCurtisWinners([b]);
  const r = l.curtisRounds;
  assert.equal(r.length, 2);
  same([...r[0].winners], [a, b]); same([...r[1].winners], [b]);
  l.spinCurtis();                                  // Spin Again replaces round 2 and clears its winners
  assert.equal(l.curtisRounds.length, 2);
  same([...l.curtisRounds[1].winners], []);
  assert.throws(() => l.setCurtisWinners([a, a]), /once/);
});

test("Ledger.valid accepts real logs and rejects damaged ones", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "IOU"), b = l.addPlayer("Bob", 2000, "CASH");
  l.startSession(); l.spinCurtis(); l.cashOutAll([{ pid: a, chips: 1000 }, { pid: b, chips: 3000 }]);
  const ev = JSON.parse(JSON.stringify(l.events));
  assert.ok(C.Ledger.valid(ev, []));
  const bad = f => { const x = JSON.parse(JSON.stringify(ev)); f(x); return C.Ledger.valid(x, []); };
  assert.equal(bad(x => (x[1].id = x[0].id)), false, "duplicate ids");
  assert.equal(bad(x => x.find(e => e.t === "out").payout++), false, "payout not rounded the app's way");
  assert.equal(bad(x => (x.find(e => e.t === "buy").cents = -5)), false, "negative buy-in");
  assert.equal(bad(x => (x[0].t = "hack")), false, "unknown event");
  assert.equal(bad(x => x.reverse()), false, "out of order");
  assert.equal(bad(x => x.push({ t: "settle", id: 999, time: 1, pid: a, cents: 5000, method: "CASH" })), false, "pays back more than owed");
});

test("older saves still load: seats stored as an order, counts without chip values", () => {
  const { C } = fresh();
  const ev = [
    { t: "add", id: 1, time: 1, pid: 1, name: "Ann" }, { t: "buy", id: 2, time: 1, pid: 1, cents: 2000, method: "CASH", counts: [0, 0, 0, 2, 1] },
    { t: "add", id: 3, time: 2, pid: 2, name: "Bob" }, { t: "buy", id: 4, time: 2, pid: 2, cents: 2000, method: "VENMO" },
    { t: "start", id: 5, time: 3, order: [2, 1], dealer: 2 },
    { t: "out", id: 6, time: 4, pid: 1, chips: 1630, repaid: 0, payout: 1600, method: "CASH", counts: [1, 1, 1, 1, 1] },
    { t: "out", id: 7, time: 5, pid: 2, chips: 2370, repaid: 0, payout: 2400, method: "VENMO", counts: null },
    { t: "end", id: 8, time: 6 },
  ];
  assert.ok(C.Ledger.valid(ev, []));
  const l = new C.Ledger(ev, []);
  assert.equal(l.seating().length, 0, "everyone has cashed out");
  assert.ok(Object.values(check(C, l)).every(Boolean));
  assert.equal(l.firstDealer, 2);
});

test("Report.standings ranks ties together and names winners only at the end", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH"), c = l.addPlayer("Cy", 2000, "CASH");
  l.cashOut(a, 3000, "CASH");
  let st = C.Report.standings(l);
  assert.equal(st.winners.length, 0); assert.equal(st.pending.length, 2);
  l.cashOut(b, 3000, "CASH"); l.cashOut(c, 0, "CASH");
  st = C.Report.standings(l);
  same(st.ranked.map(p => [p.name, p.rank, p.tied]), [["Ann", 1, true], ["Bob", 1, true], ["Cy", 3, false]]);
  same(st.winners.map(p => p.name), ["Ann", "Bob"]);
  same(st.losers.map(p => p.name), ["Cy"]);
  assert.match(C.Report.text(l), /POKER SESSION REPORT/);
});

test("Stats.compute counts concluded roster sessions only", () => {
  const { C } = fresh();
  const mk = (id, ann, bob, end = true) => {
    const l = new C.Ledger([], [], clock(id * 1e7));
    const a = l.addPlayer("Ann", 2000, "CASH", 1), b = l.addPlayer("Bob", 2000, "CASH", 2), g = l.addPlayer("Guest", 2000, "CASH");
    l.cashOut(a, ann, "CASH", true); l.cashOut(b, bob, "CASH", true); l.cashOut(g, 6000 - ann - bob, "CASH", true);
    if (end) l.conclude();
    return { id, events: l.events, voided: l.voided };
  };
  const roster = [{ id: 1, name: "Ann" }, { id: 2, name: "Bob" }, { id: 3, name: "Never" }];
  const history = [mk(3, 1000, 4000, false), mk(2, 3000, 2000), mk(1, 4000, 1000)];
  const s = C.Stats.compute(roster, history);
  assert.equal(s.sessions, 2);
  const ann = s.rows.find(r => r.rid === 1), bob = s.rows.find(r => r.rid === 2), never = s.rows.find(r => r.rid === 3);
  assert.equal(ann.total, 3000); assert.equal(ann.played, 2); assert.equal(ann.rank, 1);
  same(ann.streak, { kind: "W", n: 2 });
  assert.equal(bob.total, -1000); assert.equal(never.played, 0); assert.equal(never.rank, null);
});

test("Roster validation", () => {
  const { C } = fresh();
  const ann = { name: "Ann", nick: "The Rock", motto: "All in", hand: "A♠ K♥" };
  const list = C.Roster.add([], ann);
  same(list.map(r => [r.id, r.name, r.nick]), [[1, "Ann", "The Rock"]]);
  assert.throws(() => C.Roster.add(list, { ...ann, name: " ann " }), /already a player/);
  assert.throws(() => C.Roster.add(list, { ...ann, name: "Bob", motto: "" }), /motto/);
  assert.equal(C.Roster.add(list, { ...ann, name: "Bob" }, [7])[1].id, 8, "ids are never reused");
  same(C.Roster.parseHand("A♠ K♥"), [{ r: "A", s: "♠" }, { r: "K", s: "♥" }]);
  assert.equal(C.Roster.parseHand("A♠ A♠"), null);
  assert.equal(C.Roster.photo({ photo: "data:image/jpeg;base64,AAAA" }), "data:image/jpeg;base64,AAAA");
  assert.equal(C.Roster.photo({ photo: "javascript:alert(1)" }), null);
});

test("exact 50¢ payouts alternate up, down, up, and Undo puts the tracker back", () => {
  const { l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH"), c = l.addPlayer("Cy", 2000, "CASH");
  assert.equal(l.nextHalf, "up");
  const q = l.quote(a, 2550); assert.equal(q.half, "up"); assert.equal(q.payout, 2600);
  assert.equal(l.quote(a, 2540).half, null, "only an exact 50¢ uses the tracker");
  const e1 = l.cashOut(a, 2550, "CASH"); assert.equal(e1.half, "up"); assert.equal(e1.payout, 2600);
  assert.equal(l.nextHalf, "down");
  const e2 = l.cashOut(b, 1450, "CASH"); assert.equal(e2.half, "down"); assert.equal(e2.payout, 1400);
  assert.equal(l.roundingNet, 0, "one up and one down even out");
  l.undo(); assert.equal(l.nextHalf, "down", "Undo restores the tracker");
  l.cashOut(b, 1450, "CASH"); assert.equal(l.nextHalf, "up");
  const e3 = l.cashOut(c, 2000, "CASH"); assert.equal(e3.half, undefined, "no 50¢, nothing recorded");
});

test("the 50¢ tracker carries across sessions in the bank", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
  l.cashOut(a, 2550, "CASH"); l.cashOut(b, 1450, "CASH"); l.conclude();
  const l2 = new C.Ledger([], [], () => 1);
  const x = l2.addPlayer("X", 2050, "CASH");
  l2.cashOut(x, 2050, "CASH", true);     // first session nets 0, so this one rounds up
  const past = [l.events, l2.events];
  C.Rounding.outside = () => past.reduce((s, ev) => s + C.Rounding.halfNet(ev), 0);
  const l3 = new C.Ledger([], [], () => 1), y = l3.addPlayer("Y", 1050, "CASH");
  assert.equal(l3.nextHalf, "down", "the bank is 50¢ ahead after the last session");
  assert.equal(l3.cashOut(y, 1050, "CASH").payout, 1000);
  // cashOutAll's dry run and the real run agree
  const l4 = new C.Ledger([], [], () => 1), p = l4.addPlayer("P", 1050, "CASH"), r = l4.addPlayer("R", 1050, "CASH");
  past.push(l3.events);
  const out = l4.cashOutAll([{ pid: p, chips: 1050 }, { pid: r, chips: 1050 }]);
  assert.deepEqual(out.map(e => e.half), ["up", "down"]);
});

test("50¢ direction in the log is checked; older logs with no direction still load", () => {
  const { C, l } = fresh();
  const a = l.addPlayer("Ann", 2000, "CASH"), b = l.addPlayer("Bob", 2000, "CASH");
  l.cashOut(a, 2550, "CASH"); l.cashOut(b, 1450, "CASH");
  const ev = JSON.parse(JSON.stringify(l.events));
  assert.ok(C.Ledger.valid(ev, []));
  const bad = f => { const x = JSON.parse(JSON.stringify(ev)); f(x); return C.Ledger.valid(x, []); };
  assert.equal(bad(x => (x.find(e => e.half === "down").half = "up")), false, "direction doesn't match payout");
  assert.equal(bad(x => (x.find(e => e.half === "up").half = "sideways")), false, "unknown direction");
  assert.equal(bad(x => { const e = x.find(e => e.half === "up"); e.chips = 2540; e.payout = 2500; }), false, "direction on a payout that isn't 50¢");
  // A save from before the tracker: 50¢ rounded up with no direction recorded
  const old = JSON.parse(JSON.stringify(ev)); old.forEach(e => { if (e.t === "out") { delete e.half; e.payout = C.Money.round(e.chips - e.repaid); } });
  assert.ok(C.Ledger.valid(old, []));
  const o = new C.Ledger(old, []);
  assert.equal(C.Rounding.halfNet(old), 0, "older cash-outs don't count");
  assert.equal(o.nextHalf, "up", "older data starts at up");
});
