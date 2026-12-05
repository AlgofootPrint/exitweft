import test from "node:test";
import assert from "node:assert/strict";
import { fetchBook, fetchPositions } from "../src/api.js";

const address = "11111111111111111111111111111111";
function responses() {
  const now = Date.now();
  return {
    book: {
      success: true,
      data: {
        s: "SOL",
        t: now,
        l: [[{ p: "99", a: "10" }], [{ p: "101", a: "10" }]],
      },
    },
    info: {
      success: true,
      data: [
        {
          symbol: "SOL",
          tick_size: "0.01",
          lot_size: "0.01",
          min_order_size: "10",
          max_order_size: "1000000",
          min_tick: "0",
          max_tick: "1000000",
          max_leverage: 20,
          instrument_type: "perpetual",
        },
      ],
    },
    prices: {
      success: true,
      data: [
        {
          symbol: "SOL",
          mark: "100",
          oracle: "100",
          next_funding: "0.0000125",
          timestamp: now,
        },
      ],
    },
    account: { success: true, data: { taker_fee: "0.00038" } },
    positions: {
      success: true,
      data: [
        {
          symbol: "SOL",
          side: "ask",
          amount: "12",
          entry_price: "100",
          margin: "300",
          funding: "2",
          liquidation_price: "121.95122",
          isolated: true,
        },
      ],
    },
  };
}
async function mocked(data, action, fail = null) {
  const original = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url, options) => {
    const key = url.includes("/info/prices")
      ? "prices"
      : url.includes("/book?")
        ? "book"
        : url.endsWith("/info")
          ? "info"
          : url.includes("/account?")
            ? "account"
            : "positions";
    calls.push({ key, options });
    return {
      ok: fail !== key,
      status: fail === key ? 503 : 200,
      json: async () => data[key],
    };
  };
  try {
    await action(calls);
  } finally {
    globalThis.fetch = original;
  }
}
test("atomic market refresh validates book, mark, specs and actual account fee", async () => {
  await mocked(responses(), async (calls) => {
    const b = await fetchBook("SOL", undefined, address);
    assert.equal(b.venue.feeBps, 3.8);
    assert.equal(b.venue.feeSource, "account");
    assert.equal(b.venue.mark, 100);
    assert.equal(calls.length, 4);
    assert.ok(
      calls.every(
        (c) =>
          c.options.credentials === "omit" &&
          c.options.referrerPolicy === "no-referrer",
      ),
    );
  });
});
test("manual live refresh labels published standard fee instead of claiming account tier", async () => {
  await mocked(responses(), async (calls) => {
    const b = await fetchBook("SOL");
    assert.equal(b.venue.feeSource, "standard");
    assert.equal(b.venue.feeBps, 4);
    assert.equal(calls.length, 3);
  });
});
test("missing metadata or account fees cannot produce a partly upgraded snapshot", async () => {
  for (const endpoint of ["book", "prices", "info", "account"])
    await mocked(
      responses(),
      async () => {
        await assert.rejects(fetchBook("SOL", undefined, address), /503/);
      },
      endpoint,
    );
  const stale = responses();
  stale.prices.data[0].timestamp -= 31000;
  await mocked(stale, async () => {
    await assert.rejects(fetchBook("SOL"), /older|seconds/);
  });
});
test("public position import includes the actual fee and reported liquidation reference", async () => {
  await mocked(responses(), async () => {
    const p = (await fetchPositions(address))[0];
    assert.equal(p.accountFeeBps, 3.8);
    assert.equal(p.liquidationPrice, 121.95122);
    assert.equal(p.side, "short");
    assert.equal(p.funding, 2);
    assert.ok(p.capturedAt > 0);
  });
});
