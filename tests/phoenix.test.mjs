import test from "node:test";
import assert from "node:assert/strict";
import { checkPhoenixMarketAccount, decodePhoenixMarketHeader, parsePhoenixBook, parsePhoenixVenue, PHOENIX_PROGRAM_ID } from "../src/phoenix.js";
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

// First 112 bytes of the Phoenix SOL market account (71Si24E4…SsC2), captured
// from Solana mainnet at slot 478103608.
const SOL_HEADER_HEX =
  "410128f1a60e56bc0102000000000000dec48b020000000038487f1c00000000" +
  "0000000000000000534f4c000000000000000000000000006400000000000000" +
  "747d21050000000032487f1c0000000034c025000000000038487f1c00000000" +
  "5e0100003200000077ac185d05000000";
const solHeader = () => Uint8Array.from(SOL_HEADER_HEX.match(/../g), (h) => parseInt(h, 16));
const rpcResult = (bytes, owner = PHOENIX_PROGRAM_ID) => ({
  context: { slot: 478103610 },
  value: { owner, data: [Buffer.from(bytes).toString("base64"), "base64"] },
});
const solVenue = { symbol: "SOL", lotSize: 0.01, feeBps: 3.5, marketPubkey: "71Si24E4uc3oCaPbPZTozC1ptSNNqygjjebxSmErSsC2" };

test("decodes the Phoenix market account header from real mainnet bytes", () => {
  const h = decodePhoenixMarketHeader(solHeader());
  assert.deepEqual(h, { baseLotsDecimals: 2, lastUpdateSlot: 478103608, symbol: "SOL", tickSize: 100, takerFeePpm: 350, makerFeePpm: 50 });
});

test("onchain check passes only under the pinned program with matching rules", () => {
  const good = checkPhoenixMarketAccount(rpcResult(solHeader()), solVenue);
  assert.equal(good.ok, true);
  assert.equal(good.slot, 478103610);
  const impostor = checkPhoenixMarketAccount(rpcResult(solHeader(), "11111111111111111111111111111111"), solVenue);
  assert.equal(impostor.ok, false);
  assert.equal(impostor.reason, "owner");
  const wrongFee = checkPhoenixMarketAccount(rpcResult(solHeader()), { ...solVenue, feeBps: 5 });
  assert.deepEqual([wrongFee.ok, wrongFee.reason, wrongFee.checks.takerFee], [false, "fields", false]);
  const wrongMarket = checkPhoenixMarketAccount(rpcResult(solHeader()), { ...solVenue, symbol: "BTC" });
  assert.equal(wrongMarket.checks.symbol, false);
  const bytes = solHeader();
  bytes[0] ^= 0xff;
  assert.equal(checkPhoenixMarketAccount(rpcResult(bytes), solVenue).reason, "layout");
  assert.equal(checkPhoenixMarketAccount(rpcResult(solHeader().subarray(0, 40)), solVenue).reason, "layout");
});

test("negative lot decimals (100-token lots on kBONK, PUMP) decode as signed and load", () => {
  const bytes = solHeader();
  bytes[9] = 0xfe;
  assert.equal(decodePhoenixMarketHeader(bytes).baseLotsDecimals, -2);
  assert.equal(checkPhoenixMarketAccount(rpcResult(bytes), { ...solVenue, lotSize: 100 }).ok, true);
});
