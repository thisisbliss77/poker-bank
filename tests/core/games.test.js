// Core unit tests for the hidden games (blackjack and Ultimate Texas Hold'em) and their shared bankroll records.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadCore } = require("../load-core");
const { rng, cards } = require("../helpers");

const C = loadCore();
const { Blackjack: BJ, UTH } = C;
const J = x => JSON.parse(JSON.stringify(x));
const same = (a, b, m) => assert.deepEqual(J(a), J(b), m);

/** A blackjack table whose next cards come out in the given order (deal order: each player, dealer, each player, dealer, then draws). */
function bjTable(order, stacks = [50000]) {
  const t = BJ.newTable(rng(1));
  const filler = BJ.newShoe(rng(2)).slice(0, 120).map(c => ({ ...c, r: "2" }));   // never reached; keeps the shoe above the cut card
  t.shoe = [...filler, ...cards(order).reverse()];
  stacks.forEach((s, i) => BJ.sit(t, i + 1, s));
  return t;
}
const play = (t, ...moves) => { for (const m of moves) BJ.act(t, m); while (BJ.dealerStep(t)); return t; };

test("blackjack hand values", () => {
  same(BJ.value(cards("A♠ K♥")), { total: 21, soft: true, bust: false, bj: true });
  same(BJ.value(cards("A♠ A♥ 9♦")), { total: 21, soft: true, bust: false, bj: false });
  same(BJ.value(cards("K♠ Q♥ 5♦")), { total: 25, soft: false, bust: true, bj: false });
  assert.equal(BJ.value(cards("A♠ K♥"), false).bj, false);
  assert.equal(BJ.newShoe(rng(3)).length, 312);
});

test("blackjack pays 3:2", () => {
  const t = bjTable("A♠ 9♥ K♣ 7♦");
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4));
  assert.equal(t.phase, "done", "nothing left to play: the dealer doesn't draw");
  assert.equal(t.seats[0].hands[0].result, "blackjack");
  assert.equal(t.seats[0].net, 1500);
});

test("dealer stands on soft 17", () => {
  const t = bjTable("10♠ 6♥ 8♣ A♦");
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4));
  play(t, "stand");
  assert.equal(t.dealer.length, 2);
  assert.equal(t.seats[0].hands[0].result, "win");
  assert.equal(t.seats[0].net, 1000);
});

test("double down, push and bust", () => {
  let t = bjTable("6♠ 9♥ 5♣ 8♦ K♠ 10♦");          // 11 vs 9: double, gets K = 21; dealer 17 + ... draws 10 = 27 bust
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4));
  assert.equal(BJ.hint(t), "double");
  play(t, "double");
  assert.equal(t.seats[0].hands[0].bet, 2000);
  assert.equal(t.seats[0].net, 2000);
  t = bjTable("10♠ 10♥ 8♣ 8♦");
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4)); play(t, "stand");
  assert.equal(t.seats[0].hands[0].result, "push"); assert.equal(t.seats[0].net, 0);
  t = bjTable("10♠ 10♥ 6♣ 8♦ 9♠");
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4)); play(t, "hit");
  assert.equal(t.seats[0].hands[0].result, "bust"); assert.equal(t.seats[0].net, -1000);
  assert.equal(t.dealer.length, 2, "the dealer doesn't draw when everyone has busted");
});

test("split, and split aces get one card each", () => {
  let t = bjTable("8♠ 10♥ 8♣ 7♦ 3♠ 10♦ 10♣");      // 8,8 vs 10: split; hands 8+3 and 8+10
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4));
  assert.equal(BJ.hint(t), "split");
  BJ.act(t, "split");
  assert.equal(t.seats[0].hands.length, 2);
  assert.equal(t.seats[0].stack, 48000);
  play(t, "hit", "stand");                          // 8+3+10 = 21, then stand on 18
  same(t.seats[0].hands.map(h => h.result), ["win", "win"]);
  assert.equal(t.seats[0].net, 2000);
  t = bjTable("A♠ 9♥ A♣ 7♦ K♠ 5♦");
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4)); BJ.act(t, "split");
  assert.ok(t.seats[0].hands.every(h => h.done && h.cards.length === 2));
  while (BJ.dealerStep(t));
  same(t.seats[0].hands.map(h => h.result), ["win", "lose"], "A+K after a split is 21, not blackjack");
  assert.equal(t.seats[0].net, 0);
});

test("insurance pays 2:1 when the dealer has blackjack", () => {
  const t = bjTable("10♠ A♥ 9♣ K♦");
  BJ.setBet(t, 0, 1000); BJ.deal(t, rng(4));
  assert.equal(t.phase, "insurance");
  BJ.insurance(t, true);
  assert.equal(t.phase, "done");
  assert.equal(t.seats[0].net, -1000 - 500 + 1500);
});

test("21+3 and the progressive jackpot", () => {
  assert.equal(BJ.threeCard(cards("7♠ 7♠ 7♠")).hand, "suited-trips");
  assert.equal(BJ.threeCard(cards("Q♥ K♥ A♥")).hand, "straight-flush");
  assert.equal(BJ.threeCard(cards("K♥ A♠ 2♥")), null, "K-A-2 isn't a straight");
  assert.equal(BJ.threeCard(cards("A♥ 2♠ 3♥")).hand, "straight");
  assert.equal(BJ.progressive(cards("7♦ 7♦ 7♦")).pct, 100);
  assert.equal(BJ.progressive(cards("7♦ 7♣ K♦")).amount, 2500);
  const pot = BJ.cleanPot(null);
  assert.equal(pot.amount, BJ.PROG_SEED);
  const t = bjTable("7♠ 7♠ 7♠ K♦");
  BJ.setBet(t, 0, 1000); BJ.setSide(t, 0, "tt", 500); BJ.setSide(t, 0, "prog", 100);
  BJ.deal(t, rng(4), pot);
  const s = t.seats[0];
  assert.equal(s.sides.tt.hand, "suited-trips"); assert.equal(s.sides.tt.paid, 500 * 101);
  assert.equal(s.sides.prog.hand, "jackpot"); assert.equal(s.sides.prog.paid, BJ.PROG_SEED + 50);
  assert.equal(pot.amount, BJ.PROG_SEED); assert.equal(pot.resets, 1);
  assert.throws(() => BJ.setSide(bjTable(""), 0, "tt", 50), /\$1 to \$25/);
  same(BJ.mergePot({ amount: 99999, resets: 0 }, { amount: 10000, resets: 1 }), { amount: 10000, resets: 1, updated: 0 });
});

test("blackjack betting rules", () => {
  const t = bjTable("", [700]);
  assert.throws(() => BJ.setBet(t, 0, 703), /\$5/);
  assert.throws(() => BJ.setBet(t, 0, 1000), /Not enough/);
  assert.throws(() => BJ.deal(t, rng(1)), /Place a bet/);
  assert.throws(() => BJ.rebuy(t, 0), /still have chips/);
  for (let i = 2; i <= 7; i++) BJ.sit(t, i, 1000);
  assert.throws(() => BJ.sit(t, 8, 1000), /full/);
});

test("blackjack chips are conserved over 3,000 random hands", () => {
  const r = rng(42), t = BJ.newTable(r), pot = BJ.cleanPot(null);
  for (let i = 1; i <= 5; i++) BJ.sit(t, i, 100000);
  for (let h = 0; h < 3000; h++) {
    if (t.phase === "done") BJ.newRound(t);
    t.seats.forEach((s, i) => { if (s.stack < 2600) s.stack += 50000; BJ.setBet(t, i, 500 * (1 + Math.floor(r() * 4))); BJ.setSide(t, i, "tt", r() < 0.3 ? 100 : 0); BJ.setSide(t, i, "prog", r() < 0.3 ? 100 : 0); });
    const before = t.seats.map(s => s.stack);
    BJ.deal(t, r, pot);
    while (t.phase === "insurance") BJ.insurance(t, r() < 0.2);
    let guard = 0;
    while (t.phase === "play" && guard++ < 50) { const book = BJ.hint(t); BJ.act(t, r() < 0.8 ? book : BJ.options(t)[Math.floor(r() * BJ.options(t).length)]); }
    while (BJ.dealerStep(t));
    assert.equal(t.phase, "done");
    t.seats.forEach((s, i) => {
      assert.equal(s.net, s.stack - before[i]);
      const parts = BJ.breakdown(t, s).reduce((a, x) => a + x.amount, 0);
      assert.equal(parts, s.net, `hand ${h}: breakdown adds up to the net`);
    });
  }
});

test("hold'em hand ranking", () => {
  const b = s => UTH.best(cards(s));
  assert.equal(b("A♠ K♠ Q♠ J♠ 10♠ 2♦ 3♣").name, "Royal Flush");
  assert.equal(b("A♠ 2♦ 3♣ 4♥ 5♠ 9♦ K♣").name, "Straight");
  assert.ok(b("2♦ 3♣ 4♥ 5♠ 6♠ 9♦ K♣").score > b("A♠ 2♦ 3♣ 4♥ 5♠ 9♦ K♣").score, "the wheel is the lowest straight");
  assert.equal(b("K♠ K♦ K♣ 4♥ 4♠ 9♦ 2♣").name, "Full House");
  assert.ok(b("A♠ A♦ 9♣ 4♥ 3♠ 8♦ 2♣").score > b("K♠ K♦ Q♣ J♥ 3♠ 8♦ 2♣").score);
  assert.equal(UTH.describe(b("K♠ K♦ 9♣ 4♥ 3♠ 8♦ 2♣").score), "Pair of Kings");
  assert.equal(UTH.pocket(cards("A♠ A♦"), cards("A♣ A♥")), "aa-aa");
  assert.equal(UTH.pocket(cards("A♠ K♠")), "aks");
  assert.equal(UTH.pocket(cards("7♠ 2♦")), null);
});

/** A dealt hold'em hand with chosen cards (the board isn't shown yet, so it can be swapped in). */
function uthHand(hole, dealer, board, bets = { ante: 1000 }) {
  const t = UTH.newTable(); UTH.sit(t, 1, 100000);
  for (const [k, v] of Object.entries(bets)) UTH.setBet(t, 0, k, v);
  UTH.deal(t, rng(9));
  t.seats[0].hole = cards(hole); t.dealer = cards(dealer); t.board = cards(board).map(c => ({ ...c, n: 0 }));
  return t;
}

test("hold'em: raise 4x and win with a flush (Blind pays 3:2)", () => {
  const t = uthHand("A♠ K♠", "Q♦ Q♣", "2♠ 7♠ 9♠ 3♦ 4♣");
  UTH.act(t, "bet4");
  assert.equal(t.phase, "done");
  const s = t.seats[0];
  assert.equal(s.res.outcome, "win");
  assert.equal(s.net, 1000 + 1500 + 4000);
  assert.equal(UTH.breakdown(t, s).reduce((a, x) => a + x.amount, 0), s.net);
});

test("hold'em: dealer doesn't qualify, so the Ante pushes", () => {
  const t = uthHand("A♠ K♦", "Q♦ 8♣", "2♠ 7♥ 9♠ 3♦ 4♣");
  UTH.act(t, "check"); UTH.act(t, "check"); UTH.act(t, "bet1");
  assert.equal(t.seats[0].res.outcome, "win");
  assert.equal(t.dealerHand.qual, false);
  assert.equal(t.seats[0].net, 0 + 0 + 1000);
});

test("hold'em: folding loses Ante and Blind; Trips still pays", () => {
  const t = uthHand("5♠ 5♦", "A♦ A♣", "5♣ K♥ 9♠ 3♦ 2♣", { ante: 1000, trips: 500 });
  UTH.act(t, "check"); UTH.act(t, "check"); UTH.act(t, "fold");
  const s = t.seats[0];
  assert.equal(s.res.outcome, "fold");
  assert.equal(s.net, -2000 + 500 * 3);
});

test("hold'em betting rules", () => {
  const t = UTH.newTable(); UTH.sit(t, 1, 2000);
  assert.throws(() => UTH.setBet(t, 0, "trips", 100), /Ante first/);
  assert.throws(() => UTH.setBet(t, 0, "ante", 700), /\$5.00 to \$100.00/);
  assert.throws(() => UTH.setBet(t, 0, "ante", 1000), /Not enough/);   // Ante + Blind + 1x Play
  UTH.setBet(t, 0, "ante", 500);
  UTH.deal(t, rng(1));
  same(UTH.options(t), ["check"], "can't afford 3x or 4x with $5 left after Ante and Blind");
});

test("hold'em chips are conserved over 3,000 random hands", () => {
  const r = rng(7), t = UTH.newTable();
  for (let i = 1; i <= 6; i++) UTH.sit(t, i, 100000);
  for (let h = 0; h < 3000; h++) {
    if (t.phase === "done") UTH.newRound(t);
    t.seats.forEach((s, i) => { if (s.stack < 20000) s.stack += 50000; UTH.setBet(t, i, "ante", 500 * (1 + Math.floor(r() * 4))); UTH.setBet(t, i, "trips", r() < 0.4 ? 100 : 0); UTH.setBet(t, i, "pocket", r() < 0.4 ? 100 : 0); });
    const before = t.seats.map(s => s.stack);
    UTH.deal(t, r);
    let guard = 0;
    while (UTH.PLAYING.includes(t.phase) && guard++ < 30) { const o = UTH.options(t); UTH.act(t, r() < 0.8 ? UTH.hint(t) : o[Math.floor(r() * o.length)]); }
    assert.equal(t.phase, "done");
    t.seats.forEach((s, i) => {
      assert.equal(s.net, s.stack - before[i]);
      assert.equal(UTH.breakdown(t, s).reduce((a, x) => a + x.amount, 0), s.net, `hand ${h}`);
    });
  }
});

test("hold'em hints follow the simple strategy", () => {
  assert.equal(UTH.preRaise(cards("A♠ 2♦")), true);
  assert.equal(UTH.preRaise(cards("2♠ 2♦")), false);
  assert.equal(UTH.preRaise(cards("3♠ 3♦")), true);
  assert.equal(UTH.preRaise(cards("7♠ 2♦")), false);
});

test("bankroll records: cleaning, legacy blackjack records and boards", () => {
  const recs = BJ.cleanRecords({
    1: { stack: 60000, bought: 50000, updated: 5, bj: { hands: 10, net: 10000 }, uth: { hands: 3, net: -500 } },
    2: { stack: 20000, bought: 10000, hands: 4 },                    // older blackjack-only record
    3: { stack: -1, bought: 50000 }, x: { stack: 1, bought: 50000 }, 4: { stack: 100, bought: 500 },
  });
  same(Object.keys(recs), ["1", "2"]);
  assert.equal(recs[2].bj.net, 10000);
  assert.equal(recs[2].bj.hands, 4);
  const roster = [{ id: 1, name: "Ann" }, { id: 2, name: "Bob" }];
  same(BJ.standings(recs, roster, "bj").map(r => r.name), ["Ann", "Bob"]);
  same(BJ.standings(recs, roster, "uth").map(r => r.name), ["Ann"]);
  same(BJ.bankrolls(recs, roster).map(r => [r.name, r.stack]), [["Ann", 60000], ["Bob", 20000]]);
  same(BJ.cleanRecords(recs, new Set([2])), { 2: recs[2] });
});
