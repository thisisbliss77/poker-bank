// Browser test: a whole poker night on a phone, checked against the core's own books.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { setup, btn, stored, ROSTER, loadCore } = require("./harness");

let h;
test.before(async () => { h = await setup(); });
test.after(async () => { await h.close(); });

async function addPlayer(page, name, { amount, iou } = {}) {
  await btn(page, "+ Add Player").click();
  await btn(page, name).click();
  if (amount) await btn(page, amount).click();
  if (iou) await btn(page, "IOU").click();
  await page.locator("#f-ok").click();
}

test("a full night: buy-ins, IOU, Start Session, cash-out, Cash Everyone Out, Settle Up", async () => {
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER } });
  await btn(page, "Create New Session").click();
  await addPlayer(page, "Ann");
  await addPlayer(page, "Bob", { iou: true });
  await addPlayer(page, "Cy", { amount: "$50" });
  await btn(page, "Start Session").click();
  await page.getByText(/deals first!/).waitFor();
  await btn(page, "Let's Play").click();
  assert.equal(await page.locator(".pt-seat").count(), 3);
  assert.equal(await page.locator(".pt-seat i", { hasText: /^BTN/ }).count(), 1, "one dealer button");

  // Cy leaves early: $35.40 in chips, paid $35 by transfer
  await page.locator("article.seat", { hasText: "Cy" }).getByRole("button", { name: "Cash Out" }).click();
  await btn(page, "Type Total").click();
  await page.locator("#f-chips").fill("35.40");
  await btn(page, "Transfer").click();
  await page.locator("#co-ok").click();
  await page.getByText("paid $35.00 Transfer").waitFor();

  // End of the night
  await btn(page, "End Session").click();
  await btn(page, "Yes, Spin the Wheel").click();
  await btn(page, "Cash Everyone Out").click({ timeout: 15000 });
  await page.locator(".choice", { hasText: "Ann" }).first().click();            // Ann won the Curtis Game
  const count = async (pid, slot, n) => page.locator(`#eg-cnt-${pid}-${slot}`).fill(String(n));
  await count(1, 4, 4); await count(1, 2, 4); await count(1, 1, 2); await count(1, 0, 2);   // Ann $44.60
  await count(2, 4, 1);                                                                   // Bob $10.00
  await page.locator("#eg-ok").click();

  const s = await stored(page, "pokerbank.session.v1") || (await stored(page, "pokerbank.history.v1"))[0];
  const C = loadCore(), l = new C.Ledger(s.events, s.voided || []);
  assert.ok(l.isConcluded);
  assert.ok(C.Report.checks(l).every(c => c.ok), "the stored night reconciles");
  const by = n => l.players().find(p => p.name === n);
  assert.equal(by("Ann").due, 4500); assert.equal(by("Bob").iou, 1000); assert.equal(by("Cy").paid, 3500);
  assert.deepEqual(JSON.parse(JSON.stringify(l.curtisRounds[0].winners)), [by("Ann").id]);
  const plan = JSON.parse(JSON.stringify(C.Report.settleUp(l).map(t => `${t.from}>${t.to}:${t.cents}`)));
  assert.deepEqual(plan, ["The bank>Ann:3500", "Bob>Ann:1000"]);
  for (const t of ["$35.00", "$10.00"]) assert.ok(await page.getByText(t).first().isVisible(), `Settle Up shows ${t}`);
  assert.deepEqual(page.errors, []);
});

test("the Undo pop-up takes back the last change and then goes away", async () => {
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER } });
  await btn(page, "Create New Session").click();
  await addPlayer(page, "Ann");
  await addPlayer(page, "Bob");
  const pop = page.locator(".toast-undo");
  await pop.waitFor({ state: "visible" });
  await pop.click();
  let s = await stored(page, "pokerbank.session.v1");
  assert.deepEqual(s.events.filter(e => e.t === "add").map(e => e.name), ["Ann"], "Bob was undone without a confirmation");
  await addPlayer(page, "Cy");
  await pop.waitFor({ state: "visible" });
  await pop.waitFor({ state: "hidden", timeout: 10000 });                        // gone after about 6 seconds
  s = await stored(page, "pokerbank.session.v1");
  assert.equal(s.events.filter(e => e.t === "add").length, 2);
  assert.deepEqual(page.errors, []);
});

test("Save & Exit keeps the session, and it survives a reload", async () => {
  const page = await h.page({ seed: { "pokerbank.roster.v1": ROSTER } });
  await btn(page, "Create New Session").click();
  await addPlayer(page, "Ann");
  await addPlayer(page, "Bob", { amount: "$10" });
  await btn(page, "Save & Exit").click();
  await page.reload();
  const s = await stored(page, "pokerbank.session.v1");
  assert.equal(s.events.filter(e => e.t === "buy").reduce((a, e) => a + e.cents, 0), 3000);
  await page.getByText(/Ann|Bob|Resume|Continue/).first().waitFor();
  assert.deepEqual(page.errors, []);
});
