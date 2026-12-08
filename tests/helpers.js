"use strict";
/** Deterministic random numbers (mulberry32) so failures can be replayed from a seed. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A clock that ticks one minute per call. */
function clock(start = Date.UTC(2026, 11, 5, 1, 0)) { let t = start; return () => (t += 60000); }
/** "A♠" -> { r: "A", s: "♠" } */
const card = s => ({ r: s.slice(0, -1), s: s.slice(-1) });
const cards = str => str.trim().split(/\s+/).map(card);
module.exports = { rng, clock, card, cards };
