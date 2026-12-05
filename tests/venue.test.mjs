import test from "node:test";
import assert from "node:assert/strict";
import {
  createReceipt,
  defaultInput,
  isStale,
  rehearse,
  syntheticBook,
  validateBook,
  verifyReceipt,
} from "../src/engine.js";
import {
  createReceipt as receiptV1,
  rehearse as modelV1,
} from "../src/legacy-engine.js";
import {
  D,
  assertVenueFresh,
  isolatedLiquidation,
  parseAccountFee,
  parseMarketInfo,
  parsePrices,
  stepRound,
  validateVenue,
} from "../src/venue.js";

export function marketBook(overrides = {}) {
  const now = Date.now();
  return {
    symbol: "SOL",
    source: "pacifica",
    timestamp: now,
    fetchedAt: now,
    bids: [
      { price: 99, size: 10 },
      { price: 98, size: 10 },
    ],
    asks: [
      { price: 101, size: 10 },
      { price: 102, size: 10 },
    ],
    venue: {
      symbol: "SOL",
      mark: 95,
      oracle: 94,
      nextFunding: 0.001,
      priceTimestamp: now,
      fetchedAt: now,
      tickSize: 1,
      lotSize: 0.1,
      minOrderUsd: 10,
      maxOrderUsd: 1e6,
      minPrice: 0,
      maxPrice: 1e6,
      maxLeverage: 20,
      feeBps: 3.5,
      feeSource: "account",
      feeTimestamp: now,
      ...overrides,
    },
  };
}
const input = () => ({
  ...defaultInput(),
  quantity: 10,
  entry: 100,
  collateral: 300,
  shockPct: 0,
  removedPct: 0,
  closePct: 50,
  slippageBps: 200,
  riskMode: "venue",
  fundingHours: 0,
  collateralPolicy: "proportional",
});
const near = (a, b, tolerance = 1e-8) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);

test("venue mark values risk while book midpoint constrains execution", () => {
  const r = rehearse(input(), marketBook());
  assert.equal(r.mid, 100);
  assert.equal(r.stressMark, 95);
  assert.equal(r.equityBefore, 250);
  assert.equal(r.exit.average, 99);
  assert.equal(r.exit.filled, 5);
  near(r.fees, 495 * 0.00035);
  near(r.venue.executionAdjustment, 20);
  near(r.venue.totalEquityAfter, 250 + 20 - 495 * 0.00035);
});
test("effective venue maintenance and account fee replace scenario defaults", () => {
  const r = rehearse(
    { ...input(), maintenancePct: 9, feeBps: 99 },
    marketBook(),
  );
  assert.equal(r.venue.maintenancePct, 2.5);
  assert.equal(r.venue.feeBps, 3.5);
  near(r.maintenance, r.remainingNotional * 0.025);
  const custom = rehearse(
    { ...input(), riskMode: "custom", maintenancePct: 5, feeBps: 9 },
    marketBook(),
  );
  assert.equal(custom.venue.maintenancePct, 5);
  assert.equal(custom.venue.feeBps, 9);
  assert.equal(custom.venue.customRates, true);
});
test("documented maximum leverage yields one percent maintenance for 50x markets", () => {
  const r = rehearse(input(), marketBook({ maxLeverage: 50 }));
  assert.equal(r.venue.maintenancePct, 1);
});
test("isolated liquidation matches independent long and short reference values", () => {
  near(
    isolatedLiquidation({ ...input(), collateral: 200 }, 2.5),
    82.05128205128206,
  );
  near(
    isolatedLiquidation({ ...input(), side: "short", collateral: 200 }, 2.5),
    117.07317073170732,
  );
});
test("captured reference comparison detects match, edits and genuine mismatch", () => {
  const i = input();
  i.venuePosition = {
    symbol: "SOL",
    side: "long",
    quantity: 10,
    entry: 100,
    collateral: 300,
    liquidationPrice: 71.794872,
    fundingPaid: 2,
    capturedAt: Date.now(),
  };
  const matched = rehearse(i, marketBook());
  assert.equal(matched.venue.reconciliation.status, "matched");
  assert.equal(
    rehearse({ ...i, quantity: 11 }, marketBook()).venue.reconciliation.status,
    "modified",
  );
  assert.equal(
    rehearse({ ...i, riskMode: "custom" }, marketBook()).venue.reconciliation
      .status,
    "modified",
  );
  const mismatch = rehearse(
    { ...i, venuePosition: { ...i.venuePosition, liquidationPrice: 80 } },
    marketBook(),
  );
  assert.equal(mismatch.venue.reconciliation.status, "mismatch");
  assert.equal(mismatch.venue.draft, null);
});
test("reported cumulative funding is not subtracted twice from current margin", () => {
  const i = input();
  const ref = {
    symbol: "SOL",
    side: "long",
    quantity: 10,
    entry: 100,
    collateral: 300,
    liquidationPrice: 71.794872,
    fundingPaid: 1000,
    capturedAt: Date.now(),
  };
  assert.equal(
    rehearse({ ...i, venuePosition: ref }, marketBook()).equityBefore,
    250,
  );
});
test("future funding pays on long positive rates and credits short positions", () => {
  const long = rehearse({ ...input(), fundingHours: 2 }, marketBook());
  const short = rehearse(
    { ...input(), side: "short", fundingHours: 2 },
    marketBook(),
  );
  near(long.venue.projectedFunding, 1.9);
  near(short.venue.projectedFunding, -1.9);
  near(long.equityBefore, 248.1);
  near(short.equityBefore, 351.9);
  const negative = rehearse(
    { ...input(), fundingHours: 2 },
    marketBook({ nextFunding: -0.001 }),
  );
  near(negative.venue.projectedFunding, -1.9);
});
test("proportional release conserves total equity after execution and fees", () => {
  const r = rehearse(input(), marketBook());
  near(r.equityAfter + r.venue.releasedEquity, r.venue.totalEquityAfter);
  near(r.equityAfter, r.venue.totalEquityAfter / 2);
  const retained = rehearse(
    { ...input(), collateralPolicy: "retain" },
    marketBook(),
  );
  near(retained.equityAfter, r.venue.totalEquityAfter);
  assert.equal(retained.venue.releasedEquity, 0);
});
test("a healthy full close releases net equity without false insolvency", () => {
  const r = rehearse({ ...input(), closePct: 100 }, marketBook());
  assert.equal(r.remaining, 0);
  assert.equal(r.equityAfter, 0);
  assert.equal(r.maintenance, 0);
  assert.equal(r.status, "fillable");
  assert.equal(r.equityRatio, null);
  assert.equal(r.topUp, 0);
  assert.ok(r.venue.releasedEquity > 0);
  near(r.venue.releasedEquity, r.venue.totalEquityAfter);
});
test("real negative total equity is still a breach after a full close", () => {
  const b = marketBook({ mark: 100 });
  b.bids = [{ price: 95, size: 10 }];
  b.asks = [{ price: 105, size: 10 }];
  const r = rehearse(
    { ...input(), collateral: 30, closePct: 100, slippageBps: 1000 },
    b,
  );
  assert.equal(r.breachedBefore, false);
  assert.equal(r.status, "breached");
  assert.ok(r.equityAfter < 0);
  assert.equal(r.venue.draft, null);
  assert.equal(r.venue.releasedEquity, 0);
});
test("post-exit maintenance breach outranks partial coverage and blocks draft copying", () => {
  const b = marketBook({ mark: 100 });
  b.bids = [{ price: 96, size: 1 }];
  b.asks = [{ price: 104, size: 1 }];
  const r = rehearse(
    {
      ...input(),
      collateral: 26,
      collateralPolicy: "retain",
      slippageBps: 1000,
    },
    b,
  );
  assert.equal(r.breachedBefore, false);
  assert.equal(r.exit.complete, false);
  assert.ok(r.equityAfter > 0);
  assert.ok(r.buffer < 0);
  assert.equal(r.status, "breached");
  assert.equal(r.venue.draft, null);
  assert.equal(r.venue.liquidationStage, "post-exit maintenance breach");
});
test("decimal quantities and conservative buy/sell limits stay on the grid", () => {
  assert.equal(stepRound(new D("0.7").mul("0.2"), "0.01"), 0.14);
  assert.equal(stepRound("3.3333", "0.1"), 3.3);
  assert.equal(stepRound("3.3333", "0.1", true), 3.4);
  const long = rehearse({ ...input(), shockPct: 10 }, marketBook());
  const short = rehearse(
    { ...input(), side: "short", shockPct: 10 },
    marketBook(),
  );
  assert.equal(long.exit.limit, 89);
  assert.equal(short.exit.limit, 112);
  for (const r of [long, short])
    for (const fill of r.exit.fills) {
      assert.equal(new D(fill.price).mod(1).toNumber(), 0);
      assert.equal(new D(fill.filled).mod(0.1).toNumber(), 0);
    }
});
test("lot-size rounding exposes dust instead of inventing a fractional order", () => {
  const r = rehearse({ ...input(), closePct: 33.333 }, marketBook());
  near(r.exit.intent, 3.3333);
  assert.equal(r.exit.requested, 3.3);
  near(r.exit.sizeDust, 0.0333);
  assert.equal(r.exit.complete, true);
  assert.equal(r.exit.coveragePct, 100);
  assert.equal(r.remaining, 6.7);
});
test("published bounds block unverified subminimum and oversized intents", () => {
  for (const r of [
    rehearse({ ...input(), quantity: 0.1, closePct: 100 }, marketBook()),
    rehearse(input(), marketBook({ maxOrderUsd: 400 })),
    rehearse(input(), marketBook({ maxPrice: 97 })),
  ]) {
    assert.equal(r.status, "unorderable");
    assert.equal(r.exit.filled, 0);
    assert.equal(r.venue.draft, null);
    assert.ok(r.venue.orderIssues.length > 0);
  }
});
test("a below-lot reduction never divides by zero or claims complete coverage", () => {
  const r = rehearse(
    { ...input(), quantity: 0.000001, closePct: 1 },
    marketBook(),
  );
  assert.equal(r.exit.requested, 0);
  assert.equal(r.exit.complete, false);
  assert.equal(r.exit.coveragePct, 0);
  assert.ok(Number.isFinite(r.buffer));
});
test("a maintenance breach labels liquidation thresholds without assuming execution", () => {
  const r = rehearse({ ...input(), collateral: 51 }, marketBook());
  assert.equal(r.breachedBefore, true);
  assert.equal(r.status, "breached");
  assert.equal(r.venue.draft, null);
  assert.ok(
    [
      "backstop threshold",
      "market liquidation threshold",
      "insolvent",
    ].includes(r.venue.liquidationStage),
  );
});
test("discrete depth budget straddles the lot-rounded fill breakpoint", () => {
  const b = marketBook();
  const i = { ...input(), quantity: 10, closePct: 100 };
  const r = rehearse(i, b);
  assert.ok(r.liquidityCliffPct >= 0);
  const left = rehearse(
    { ...i, removedPct: Math.max(0, r.liquidityCliffPct - 0.001) },
    b,
  );
  const right = rehearse(
    { ...i, removedPct: Math.min(100, r.liquidityCliffPct + 0.001) },
    b,
  );
  assert.equal(left.exit.complete, true);
  assert.equal(right.exit.complete, false);
});
test("venue schemas fail closed for malformed fields and unsupported instruments", () => {
  const v = marketBook().venue;
  for (const value of [null, "", true, NaN, Infinity])
    assert.throws(() => validateVenue({ ...v, mark: value }, "SOL"));
  assert.throws(() => validateVenue({ ...v, maxLeverage: 20.5 }, "SOL"));
  assert.throws(() => validateVenue({ ...v, nextFunding: 0.05 }, "SOL"));
  assert.throws(() =>
    parseMarketInfo(
      { success: true, data: [{ symbol: "SOL", instrument_type: "spot" }] },
      "SOL",
    ),
  );
  assert.throws(() => parsePrices({ success: true, data: [] }, "SOL"));
  assert.throws(() =>
    parseAccountFee({ success: true, data: { taker_fee: null } }),
  );
  assert.equal(
    parseAccountFee({ success: true, data: { taker_fee: "0.00038" } }).feeBps,
    3.8,
  );
});
test("freshness covers mark and fee timestamps and rejects unsynchronized books", async () => {
  const b = marketBook();
  b.venue.priceTimestamp -= 31000;
  assert.equal(isStale(b), true);
  assert.throws(() => validateBook(b), /5 seconds/);
  await assert.rejects(createReceipt(input(), b));
  const feeStale = marketBook({ feeTimestamp: Date.now() - 31000 });
  assert.equal(isStale(feeStale), true);
  assert.throws(() => assertVenueFresh(feeStale));
  await assert.rejects(createReceipt(input(), feeStale));
  assert.throws(() => validateBook({ ...marketBook(), source: "synthetic" }));
});
test("version two receipt preserves all venue rules and funding assumptions", async () => {
  const i = { ...input(), fundingHours: 4 };
  const b = marketBook();
  const receipt = await createReceipt(i, b);
  assert.equal(receipt.payload.engine, "exitweft/2.0");
  const replay = await verifyReceipt(JSON.parse(JSON.stringify(receipt)));
  assert.deepEqual(replay.result, rehearse(i, b));
  assert.equal(replay.book.venue.feeSource, "account");
  const changed = structuredClone(receipt);
  changed.payload.book.venue.mark += 1;
  await assert.rejects(verifyReceipt(changed), /Integrity/);
});
test("old version one receipts recompute with the pinned original engine", async () => {
  const b = syntheticBook();
  const i = defaultInput();
  const receipt = await receiptV1(i, b);
  const replay = await verifyReceipt(receipt);
  assert.equal(replay.engine, "exitweft/1.0");
  assert.deepEqual(replay.result, modelV1(i, b));
});
test("a manual fixture cannot silently invent funding or verified venue rates", () => {
  assert.throws(
    () => rehearse({ ...defaultInput(), fundingHours: 1 }, syntheticBook()),
    /Refresh/,
  );
  assert.throws(
    () => rehearse({ ...defaultInput(), riskMode: "venue" }, syntheticBook()),
    /Refresh/,
  );
});
test("funding uses whole hourly payment counts and freshness returns a boolean", () => {
  assert.throws(
    () => rehearse({ ...input(), fundingHours: 0.5 }, marketBook()),
    /whole/,
  );
  const plain = {
    ...syntheticBook(),
    source: "pacifica",
    timestamp: Date.now(),
  };
  assert.equal(isStale(plain), false);
});
