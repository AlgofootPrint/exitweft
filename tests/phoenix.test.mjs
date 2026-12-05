import test from "node:test";
import assert from "node:assert/strict";
import { parsePhoenixBook, parsePhoenixVenue } from "../src/phoenix.js";
import { parsePhoenixBookStream, capacityHistoryKey } from "../src/capacity.js";
import { createReceipt, defaultInput, rehearse, verifyReceipt, validateBook } from "../src/engine.js";

const NOW = 1_796_495_000_000;
const rawBook = {
  slot: 477_874_663,
  symbol: "SOL",
  bids: [[56.95, 19], [56.94, 164.13], [56.9, 2000]],
  asks: [[56.97, 25], [56.99, 300], [57.05, 4000]],
  mid: 56.96,
};
const market = {
  symbol: "SOL",
  marketStatus: "active",
  marketPubkey: "71Si24E4uc3oCaPbPZTozC1ptSNNqygjjebxSmErSsC2",
  baseLotsDecimals: 2,
  takerFee: 0.00035,
  leverageTiers: [{ maxLeverage: 25, maxSizeBaseLots: 32164684 }],
  riskFactors: { maintenanceBps: 5000 },
};
const stats = { symbol: "SOL", timestamp: NOW / 1000, markPrice: 56.95, oraclePrice: 56.94, currentFundingRate: 0.0012, markPriceSlot: 477_874_665 };

function phoenixBook() {
  const book = parsePhoenixBook(rawBook, "SOL", NOW);
  book.venue = parsePhoenixVenue(market, stats, book, NOW);
  return validateBook(book);
}

test("Phoenix book keeps its Solana slot and venue rules map to the engine", () => {
  const book = phoenixBook();
  assert.equal(book.source, "phoenix");
  assert.equal(book.slot, 477_874_663);
  assert.equal(book.venue.venueName, "phoenix");
  assert.equal(book.venue.maxLeverage, 25);
  assert.equal(book.venue.maintenanceFactor, 0.5);
  assert.equal(book.venue.lotSize, 0.01);
  assert.equal(book.venue.tickSize, 0.01);
  assert.ok(Math.abs(book.venue.feeBps - 3.5) < 1e-9);
  // currentFundingRate is a percent per hour.
  assert.ok(Math.abs(book.venue.nextFunding - 0.000012) < 1e-12);
  assert.equal(book.venue.marketPubkey, market.marketPubkey);
});

test("rehearsal on a Phoenix book walks its levels with Phoenix maintenance", () => {
  const book = phoenixBook();
  const input = { ...defaultInput("SOL", 56.95), quantity: 100, collateral: 1000, closePct: 100, shockPct: 0, removedPct: 0, riskMode: "venue", collateralPolicy: "proportional" };
  const r = rehearse(input, book);
  assert.equal(r.exit.complete, true);
  assert.equal(r.venue.maintenancePct, 2); // 50% of 1/25
});

test("Phoenix receipts round-trip with source and slot", async () => {
  const book = phoenixBook();
  const input = { ...defaultInput("SOL", 56.95), riskMode: "venue", collateralPolicy: "proportional" };
  const receipt = await createReceipt(input, book, NOW);
  const back = await verifyReceipt(receipt, NOW);
  assert.equal(back.book.source, "phoenix");
  assert.equal(back.book.slot, 477_874_663);
});

test("Phoenix payloads fail closed", () => {
  assert.throws(() => parsePhoenixBook({ ...rawBook, symbol: "BTC" }, "SOL", NOW));
  assert.throws(() => parsePhoenixBook({ ...rawBook, bids: [] }, "SOL", NOW));
  assert.throws(() => parsePhoenixBook({ ...rawBook, bids: [["x", 1]] }, "SOL", NOW));
  const book = parsePhoenixBook(rawBook, "SOL", NOW);
  assert.throws(() => parsePhoenixVenue({ ...market, marketStatus: "paused" }, stats, book, NOW));
  assert.throws(() => parsePhoenixVenue(market, { ...stats, markPrice: -1 }, book, NOW));
});

test("Phoenix live stream snapshots parse and use a separate local history", () => {
  const msg = { channel: "l2Book", coin: "SOL", timestamp: NOW / 1000, slot: 9, bids: [[56.9, 1], [56.8, 2]], asks: [[57, 1]] };
  const parsed = parsePhoenixBookStream(msg, "SOL", NOW);
  assert.equal(parsed.bids[0].price, 56.9);
  assert.equal(parsed.timestamp, NOW);
  assert.throws(() => parsePhoenixBookStream({ ...msg, coin: "BTC" }, "SOL", NOW));
  assert.throws(() => parsePhoenixBookStream({ ...msg, timestamp: NOW / 1000 - 120 }, "SOL", NOW));
  assert.notEqual(capacityHistoryKey("SOL", "long", 80, "phoenix"), capacityHistoryKey("SOL", "long", 80));
  assert.equal(capacityHistoryKey("SOL", "long", 80), "exitweft.capacity.v1.SOL.long.80");
});
