import test from "node:test";
import assert from "node:assert/strict";
import { computeExitCapacity, createCapacityReport, getCapacityAlert, parseBookStream, verifyCapacityReport } from "../src/capacity.js";

const now = Date.now();
const update = (overrides = {}) => ({
  channel: "book",
  data: {
    s: "SOL",
    t: now,
    li: 42,
    l: [
      [{ p: "99", a: "2" }, { p: "98", a: "4" }],
      [{ p: "101", a: "3" }, { p: "102", a: "6" }],
    ],
    ...overrides,
  },
});

test("Pacifica book stream parser validates symbol, freshness, levels and spread", () => {
  const book = parseBookStream(update(), "SOL", now);
  assert.equal(book.bids[0].price, 99);
  assert.equal(book.asks[0].price, 101);
  assert.equal(book.nonce, 42);
  assert.throws(() => parseBookStream(update(), "BTC", now), /unexpected/i);
  assert.throws(() => parseBookStream(update({ t: now - 31_000 }), "SOL", now), /stale/i);
  assert.throws(() => parseBookStream(update({ l: [[{ p: "103", a: "1" }], [{ p: "103", a: "2" }]] }), "SOL", now), /crossed/i);
  assert.throws(() => parseBookStream(update({ l: [[{ p: "99", a: "Infinity" }], [{ p: "101", a: "1" }]] }), "SOL", now), /invalid/i);
});

test("capacity measures only executable side inside the user's slippage boundary", () => {
  const book = parseBookStream(update(), "SOL", now);
  assert.equal(computeExitCapacity(book, "long", 200, 5).capacity, 6);
  assert.equal(computeExitCapacity(book, "short", 150, 5).capacity, 3);
  assert.equal(computeExitCapacity(book, "long", 0, 5).capacity, 0);
  assert.equal(computeExitCapacity(book, "long", 200, 10).coveragePct, 60);
  assert.throws(() => computeExitCapacity(book, "long", -1, 5), /invalid/i);
});

test("live capacity alerts distinguish stale, uncovered and deteriorating books", () => {
  const now = Date.now();
  const baseline = { at: now - 30_000, capacity: { capacity: 100 } };
  assert.equal(getCapacityAlert({ active: true, fresh: false, capacity: 10, requested: 20, samples: [baseline], now }), "stale");
  assert.equal(getCapacityAlert({ active: true, fresh: true, capacity: 10, requested: 20, samples: [], now }), "below-plan");
  assert.equal(getCapacityAlert({ active: true, fresh: true, capacity: 79, requested: 20, samples: [baseline], now }), "deterioration");
  assert.equal(getCapacityAlert({ active: false, fresh: true, capacity: 10, requested: 20, samples: [], now }), "snapshot-below-plan");
  assert.equal(getCapacityAlert({ active: true, fresh: true, capacity: 100, requested: 20, samples: [baseline], now }), null);
});

test("captured capacity report recomputes from books and rejects tampering", async () => {
  const book = parseBookStream(update(), "SOL", now);
  const input = { symbol: "SOL", side: "long", quantity: 10, closePct: 50, slippageBps: 200 };
  const capacity = computeExitCapacity(book, input.side, input.slippageBps, 5);
  const report = await createCapacityReport({ input, venue: { feeSource: "account" }, samples: [{ at: now, book, input, capacity }], now });
  const replayed = await verifyCapacityReport(report);
  assert.equal(replayed[0].capacity, 6);
  report.payload.samples[0].book.bids[0].size = 60;
  await assert.rejects(verifyCapacityReport(report), /integrity/i);
});
