import test from "node:test";
import assert from "node:assert/strict";
import { decodeShare, encodeShare } from "../src/share.js";

const input = {
  symbol: "FARTCOIN", side: "short", quantity: 123456, entry: 0.0512, collateral: 900,
  closePct: 40, shockPct: 7.5, removedPct: 55, slippageBps: 60,
  venuePosition: { liquidationPrice: 1 }, address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
};

test("share links round-trip the scenario and never carry an address", () => {
  const url = encodeShare({ venue: "phoenix", input, base: "https://exitweft.vercel.app/" });
  const hash = url.slice(url.indexOf("#"));
  const shared = decodeShare(hash);
  assert.equal(shared.venue, "phoenix");
  assert.equal(shared.symbol, "FARTCOIN");
  assert.deepEqual(shared.overrides, { side: "short", quantity: 123456, entry: 0.0512, collateral: 900, closePct: 40, shockPct: 7.5, removedPct: 55, slippageBps: 60 });
  assert.ok(!url.includes("9WzDX"));
  assert.ok(!Buffer.from(hash.slice(3).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString().includes("9WzDX"));
});

test("tampered or invalid share links are ignored or sanitized", () => {
  const enc = (o) => "#r=" + Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assert.equal(decodeShare("#r=@@@"), null);
  assert.equal(decodeShare(enc({ v: 2, venue: "phoenix", symbol: "SOL" })), null);
  assert.equal(decodeShare(enc({ v: 1, venue: "evil", symbol: "SOL" })), null);
  assert.equal(decodeShare(enc({ v: 1, venue: "phoenix", symbol: "../x" })), null);
  const s = decodeShare(enc({ v: 1, venue: "pacifica", symbol: "SOL", quantity: -5, closePct: 500, side: "sideways", entry: 150 }));
  assert.deepEqual(s.overrides, { entry: 150 });
  assert.equal(decodeShare(""), null);
});
