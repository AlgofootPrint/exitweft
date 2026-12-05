import test from "node:test";
import assert from "node:assert/strict";
import {
  canonical,
  compareReductions,
  createReceipt,
  defaultInput,
  isStale,
  MAX_AGE_MS,
  parseIsolatedPositions,
  parsePacificaBook,
  rehearse,
  syntheticBook,
  validatePublicAddress,
  verifyReceipt,
} from "../src/engine.js";

const book = syntheticBook();
const input = defaultInput();
const near = (actual, expected, epsilon = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} != ${expected}`);
test("liquidity shock reveals a partial exit instead of extrapolating missing depth", () => {
  const r = rehearse(input, book);
  near(r.exit.requested, 600);
  near(r.exit.filled, 462);
  near(r.exit.unfilled, 138);
  near(r.exit.coveragePct, 77);
  assert.equal(r.status, "partial");
  assert.equal(r.remaining, 738);
});
test("same position fills against unshocked depth", () => {
  const r = rehearse({ ...input, removedPct: 0 }, book);
  near(r.exit.coveragePct, 100);
  near(r.remaining, 600);
  assert.equal(r.status, "fillable");
});
test("depth budget finds the precise liquidity-loss breakpoint for the requested exit", () => {
  const r = rehearse(input, book);
  near(r.capacityWithinLimit, 1320);
  near(r.liquidityCliffPct, (1 - 600 / 1320) * 100);
  const full = rehearse(
    { ...input, removedPct: r.liquidityCliffPct - 0.0001 },
    book,
  );
  near(full.exit.coveragePct, 100);
  const partial = rehearse(
    { ...input, removedPct: r.liquidityCliffPct + 0.0001 },
    book,
  );
  assert.ok(partial.exit.coveragePct < 100);
  assert.equal(
    rehearse({ ...input, slippageBps: 0 }, book).liquidityCliffPct,
    null,
  );
});
test("short exits buy asks and rise under an adverse move", () => {
  const r = rehearse({ ...input, side: "short" }, book);
  near(r.stressMark, 148.32 * 1.06);
  assert.ok(r.exit.average > r.stressMark);
  near(r.equityBefore, input.collateral - input.quantity * input.entry * 0.06);
  assert.ok(r.exit.slippageCost > 0);
});
test("equity is preserved through realization, then reduced only by exit costs", () => {
  const r = rehearse(input, book);
  near(r.equityAfter, r.equityBefore - r.exit.slippageCost - r.fees);
  near(r.fees, r.exit.proceeds * 0.0004);
  near(r.maintenance, r.remaining * r.stressMark * 0.025);
});
test("all liquidity removed produces zero fees and no synthetic fill price", () => {
  const r = rehearse({ ...input, removedPct: 100 }, book);
  near(r.exit.filled, 0);
  near(r.exit.unfilled, 600);
  assert.equal(r.exit.average, null);
  near(r.fees, 0);
  near(r.equityAfter, r.equityBefore);
});
test("minimum accepted size never labels a zero fill complete", () => {
  const r = rehearse(
    { ...input, quantity: 0.000001, closePct: 1, removedPct: 100 },
    book,
  );
  assert.equal(r.exit.coveragePct, 0);
  assert.equal(r.exit.complete, false);
  assert.equal(r.exit.reason, "no-liquidity");
  assert.equal(r.status, "partial");
  assert.notEqual(r.equityRatio, null);
});
test("price limit constrains depth walk even when more levels exist", () => {
  const r = rehearse({ ...input, removedPct: 0, slippageBps: 1 }, book);
  near(r.exit.filled, 120);
  assert.equal(r.exit.fills.length, 1);
  assert.equal(r.exit.reason, "price-limit");
  const none = rehearse({ ...input, slippageBps: 0 }, book);
  near(none.exit.filled, 0);
});
test("combined depth and limit exhaustion is not mislabeled as price-only", () => {
  const r = rehearse({ ...input, removedPct: 65, slippageBps: 1 }, book);
  assert.equal(r.exit.reason, "depth-and-limit");
});
test("target ratio must exceed maintenance and public keys decode to exactly 32 bytes", () => {
  assert.throws(
    () => rehearse({ ...input, maintenancePct: 12, targetPct: 12 }, book),
    /above/,
  );
  assert.equal(
    validatePublicAddress("11111111111111111111111111111111"),
    "11111111111111111111111111111111",
  );
  assert.throws(() => validatePublicAddress("z".repeat(44)), /32 bytes/);
  assert.throws(() => validatePublicAddress("0".repeat(32)));
});
test("null, booleans and blank numeric API fields cannot become legitimate zeros", () => {
  const p = {
    symbol: "SOL",
    side: "bid",
    amount: "12",
    entry_price: "100",
    margin: "400",
    funding: "2",
    isolated: true,
  };
  for (const value of [null, "", true, " ", "NaN"])
    for (const field of ["margin", "funding", "amount"]) {
      assert.throws(() =>
        parseIsolatedPositions({
          success: true,
          data: [{ ...p, [field]: value }],
        }),
      );
    }
});
test("full close leaves no maintenance or ratio when visible liquidity is sufficient", () => {
  const r = rehearse({ ...input, removedPct: 0, closePct: 100 }, book);
  near(r.remaining, 0);
  near(r.maintenance, 0);
  assert.equal(r.equityRatio, null);
  near(r.topUp, 0);
});
test("threshold breach is flagged before any assumed exit", () => {
  const r = rehearse({ ...input, collateral: 2000, shockPct: 10 }, book);
  assert.equal(r.breachedBefore, true);
  assert.equal(r.status, "breached");
  assert.ok(r.equityBefore < 0);
});
test("comparison uses filled reductions, never intended reductions", () => {
  const rows = compareReductions(input, book);
  near(rows[1].result.remaining, rows[3].result.remaining);
  near(rows[1].result.topUp, rows[3].result.topUp);
  assert.ok(rows[0].result.remaining > rows[1].result.remaining);
});
test("new scenario reports prioritize a post-exit maintenance breach over a partial fill", () => {
  const b = {
    ...book,
    bids: [{ price: 96, size: 1 }],
    asks: [{ price: 104, size: 1 }],
  };
  const r = rehearse(
    {
      ...input,
      quantity: 10,
      entry: 100,
      collateral: 26,
      shockPct: 0,
      removedPct: 0,
      slippageBps: 1000,
    },
    b,
  );
  assert.equal(r.breachedBefore, false);
  assert.ok(r.buffer < 0);
  assert.equal(r.status, "breached");
});
test("additional collateral changes risk but not exit liquidity", () => {
  const a = rehearse(input, book),
    b = rehearse({ ...input, collateral: input.collateral + 5000 }, book);
  near(a.exit.filled, b.exit.filled);
  near(b.equityAfter - a.equityAfter, 5000);
});
test("invalid and nonfinite inputs fail before output", () => {
  for (const value of [NaN, Infinity, -1, "", null, 0])
    assert.throws(() => rehearse({ ...input, quantity: value }, book));
  assert.throws(() => rehearse({ ...input, removedPct: 101 }, book));
  assert.throws(() => rehearse({ ...input, side: "buy" }, book));
  assert.throws(() => rehearse({ ...input, symbol: "BTC" }, book));
});
test("book is normalized without mutating caller and rejects crossed/invalid levels", () => {
  const reversed = { ...book, bids: [...book.bids].reverse() };
  near(rehearse(input, reversed).exit.filled, 462);
  assert.equal(reversed.bids[0], book.bids.at(-1));
  assert.throws(() => rehearse(input, { ...book, asks: [] }));
  assert.throws(() =>
    rehearse(input, { ...book, asks: [{ price: 1, size: 100 }] }),
  );
  assert.throws(() =>
    rehearse(input, { ...book, bids: [{ price: 1, size: -1 }] }),
  );
});
test("all supported fixture markets run for long and short", () => {
  for (const symbol of ["SOL", "BTC", "ETH"])
    for (const side of ["long", "short"]) {
      const r = rehearse(
        { ...defaultInput(symbol), side },
        syntheticBook(symbol),
      );
      assert.ok(Number.isFinite(r.buffer));
      assert.ok(r.exit.coveragePct <= 100);
    }
});
test("public adapter validates market, timestamp, envelope and decimal fields", () => {
  const now = Date.now();
  const response = {
    success: true,
    data: {
      s: "SOL",
      t: now,
      l: [[{ p: "100", a: "10" }], [{ p: "101", a: "12" }]],
    },
  };
  const parsed = parsePacificaBook(response, "SOL", now);
  assert.equal(parsed.bids[0].size, 10);
  assert.throws(() => parsePacificaBook(response, "ETH", now));
  assert.throws(() =>
    parsePacificaBook({ ...response, success: false }, "SOL", now),
  );
  assert.throws(() => parsePacificaBook(response, "SOL", now + MAX_AGE_MS + 1));
  assert.throws(() => parsePacificaBook(response, "SOL", now - 6000));
  response.data.l[0][0].p = "not a price";
  assert.throws(() => parsePacificaBook(response, "SOL", now));
});
test("stale live reports fail closed, historical replay remains possible", async () => {
  const live = { ...book, source: "pacifica" };
  assert.equal(isStale(live), true);
  assert.equal(isStale(book), false);
  await assert.rejects(createReceipt(input, live), /stale/);
  const receipt = await createReceipt(input, live, Date.now(), true);
  const replay = await verifyReceipt(receipt);
  near(replay.result.exit.filled, 462);
});
test("canonical receipts replay and detect changed assumptions or depth", async () => {
  const receipt = await createReceipt(input, book);
  const verified = await verifyReceipt(receipt);
  near(verified.result.exit.coveragePct, 77);
  assert.equal(canonical({ b: 1, a: 2 }), canonical({ a: 2, b: 1 }));
  const copy = structuredClone(receipt);
  copy.payload.input.removedPct = 0;
  await assert.rejects(verifyReceipt(copy), /Integrity mismatch/);
  const other = structuredClone(receipt);
  other.payload.book.bids[0].size += 1;
  await assert.rejects(verifyReceipt(other), /Integrity mismatch/);
  await assert.rejects(
    verifyReceipt({
      ...receipt,
      payload: { ...receipt.payload, engine: "future" },
    }),
    /Unsupported/,
  );
});
test("only supported isolated positions are imported and bad fields fail closed", () => {
  const p = {
    symbol: "SOL",
    side: "bid",
    amount: "12",
    entry_price: "100",
    margin: "400",
    funding: "2",
    isolated: true,
  };
  const positions = parseIsolatedPositions({
    success: true,
    data: [p, { ...p, isolated: false }, { ...p, symbol: "DOGE" }, { ...p, symbol: "../x" }],
  });
  // Isolated positions in any Pacifica market are kept; malformed symbols are not.
  assert.equal(positions.length, 2);
  assert.deepEqual(positions.map((x) => x.symbol), [p.symbol, "DOGE"]);
  assert.equal(positions[0].side, "long");
  assert.equal(positions[0].collateral, 400);
  assert.equal(
    parseIsolatedPositions({ success: true, data: [{ ...p, side: "ask" }] })[0]
      .side,
    "short",
  );
  assert.throws(() =>
    parseIsolatedPositions({ success: true, data: [{ ...p, amount: "oops" }] }),
  );
  assert.throws(() =>
    parseIsolatedPositions({
      success: true,
      data: [{ ...p, side: "invalid" }],
    }),
  );
});
test("deterministic sweeps conserve quantity and fees across many stress combinations", () => {
  for (const side of ["long", "short"])
    for (const shockPct of [0, 3, 12, 30])
      for (const removedPct of [0, 25, 65, 100])
        for (const closePct of [1, 25, 50, 100]) {
          const r = rehearse(
            { ...input, side, shockPct, removedPct, closePct },
            book,
          );
          near(r.exit.filled + r.exit.unfilled, r.exit.requested);
          near(r.remaining + r.exit.filled, input.quantity);
          assert.ok(r.fees >= 0);
          assert.ok(r.exit.slippageCost >= 0);
          assert.ok(r.exit.filled <= r.exit.requested + 1e-9);
        }
});

test("any Pacifica market works on live data while fixtures stay labeled", async () => {
  const { isVenueSymbol, validateBook, syntheticBook: fixture } = await import("../src/engine.js");
  assert.equal(isVenueSymbol("FARTCOIN"), true);
  assert.equal(isVenueSymbol("SOL-USDC"), true);
  assert.equal(isVenueSymbol("../x"), false);
  const sample = defaultInput("DOGE", 0.2);
  assert.equal(sample.symbol, "DOGE");
  assert.equal(sample.entry, 0.2);
  assert.equal(sample.quantity, 250000);
  assert.equal(sample.collateral, (250000 * 0.2) / 8);
  assert.throws(() => defaultInput("DOGE"), /live mark/);
  assert.throws(() => validateBook({ ...fixture("SOL"), symbol: "DOGE" }), /Synthetic fixtures/);
});
