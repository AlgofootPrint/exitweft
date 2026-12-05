// Phoenix (Ellipsis Labs) perpetuals: public, read-only market data.
// Phoenix runs an onchain Solana order book; every snapshot carries the slot it
// was read at, and each market is a Solana account we can check via RPC.
import { isVenueSymbol, validateBook } from "./engine.js";
import { validateVenue } from "./venue.js";
import { SOLANA_RPCS } from "./solana.js";

export const PHOENIX_API = "https://perp-api.phoenix.trade";
export const PHOENIX_WS = "wss://perp-api.phoenix.trade/v1/ws";
const MAX_LEVELS = 300;

async function getJson(path, signal) {
  let response;
  try {
    response = await fetch(`${PHOENIX_API}${path}`, {
      signal: signal || AbortSignal.timeout(12_000),
      headers: { Accept: "application/json" },
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    throw new Error(
      error?.name === "TimeoutError"
        ? "Phoenix did not respond within 12 seconds."
        : "Phoenix could not be reached. Check your connection.",
    );
  }
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? "Phoenix rate limit. Wait a moment and retry."
        : response.status === 404
          ? "This market is not listed on Phoenix."
          : `Phoenix is unavailable (${response.status}).`,
    );
  try {
    return await response.json();
  } catch {
    throw new Error("Phoenix returned an unreadable response.");
  }
}

export async function fetchPhoenixMarkets(signal) {
  const markets = await getJson("/v1/view/exchange/markets", signal);
  if (!Array.isArray(markets)) throw new Error("Phoenix market list is unavailable.");
  return markets
    .filter((m) => m?.marketStatus === "active" && isVenueSymbol(m.symbol))
    .map((m) => m.symbol);
}

// One-shot read of the live market-stats stream (mark, oracle, funding).
export function fetchPhoenixStats(symbol, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let socket;
    const timer = setTimeout(() => {
      try {
        socket?.close();
      } catch {}
      reject(new Error("Phoenix price stream did not respond. Retry refresh."));
    }, timeoutMs);
    try {
      socket = new WebSocket(PHOENIX_WS);
    } catch {
      clearTimeout(timer);
      reject(new Error("Phoenix price stream could not be opened."));
      return;
    }
    socket.addEventListener("open", () =>
      socket.send(JSON.stringify({ type: "subscribe", subscription: { channel: "marketStatsV2", symbols: [symbol] } })),
    );
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message?.channel === "subscriptionError" || message?.channel === "error") {
        clearTimeout(timer);
        socket.close();
        reject(new Error("Phoenix rejected the price subscription."));
        return;
      }
      if (message?.channel !== "marketStatsV2") return;
      const stats = (message.stats || []).find((s) => s?.symbol === symbol);
      if (!stats) return;
      clearTimeout(timer);
      socket.close();
      resolve({ ...stats, slot: message.slot });
    });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Phoenix price stream failed."));
    });
  });
}

const num = (value, name, min, max) => {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max)
    throw new Error(`Phoenix returned an invalid ${name}.`);
  return n;
};

function decimalsOf(price) {
  const text = String(price);
  if (/e-/i.test(text)) return Number(text.split(/e-/i)[1]) || 8;
  return text.includes(".") ? text.split(".")[1].length : 0;
}

export function parsePhoenixBook(payload, symbol, now = Date.now()) {
  if (!payload || payload.symbol !== symbol || !Array.isArray(payload.bids) || !Array.isArray(payload.asks))
    throw new Error("Phoenix returned an invalid order-book response.");
  const levels = (items, name) =>
    items.slice(0, MAX_LEVELS).map((level) => {
      if (!Array.isArray(level) || level.length < 2) throw new Error(`Phoenix returned invalid ${name} levels.`);
      return { price: num(level[0], `${name} price`, 1e-9, 1e9), size: num(level[1], `${name} size`, 0, 1e13) };
    });
  const bids = levels(payload.bids, "bid");
  const asks = levels(payload.asks, "ask");
  if (!bids.length || !asks.length) throw new Error("The Phoenix book for this market is empty right now.");
  const slot = Number.isSafeInteger(payload.slot) ? payload.slot : null;
  return { symbol, source: "phoenix", timestamp: now, fetchedAt: now, slot, bids, asks };
}

export function parsePhoenixVenue(market, stats, book, now = Date.now()) {
  if (!market || market.symbol !== book.symbol) throw new Error("Phoenix market specification is unavailable.");
  if (market.marketStatus !== "active") throw new Error("This Phoenix market is not active.");
  const tier = Array.isArray(market.leverageTiers) ? market.leverageTiers[0] : null;
  const maxLeverage = Math.floor(num(tier?.maxLeverage, "maximum leverage", 1, 1000));
  const lotDecimals = num(market.baseLotsDecimals, "lot decimals", 0, 12);
  // Phoenix publishes its tick in quote lots; the book's price precision is the
  // displayed grid, used here as a conservative tick.
  const priceDecimals = Math.max(...[...book.bids, ...book.asks].slice(0, 40).map((l) => decimalsOf(l.price)));
  const maintenanceBps = num(market.riskFactors?.maintenanceBps ?? 5000, "maintenance factor", 500, 10000);
  const statsMs = num(stats.timestamp, "price timestamp", 1, 1e14);
  const priceTimestamp = statsMs < 1e12 ? statsMs * 1000 : statsMs;
  const venue = {
    symbol: book.symbol,
    mark: num(stats.markPrice, "mark price", 1e-9, 1e9),
    oracle: num(stats.oraclePrice ?? stats.markPrice, "oracle price", 1e-9, 1e9),
    // currentFundingRate is a percent per 1-hour interval (annualized ≈ x 8760).
    nextFunding: Math.max(-0.04, Math.min(0.04, num(stats.currentFundingRate ?? 0, "funding rate", -100, 100) / 100)),
    priceTimestamp: Math.min(priceTimestamp, now),
    fetchedAt: now,
    tickSize: 10 ** -Math.min(priceDecimals, 8),
    lotSize: 10 ** -lotDecimals,
    // Phoenix publishes no per-order USD bounds; leverage tiers limit position size instead.
    minOrderUsd: 0,
    maxOrderUsd: 1e10,
    minPrice: 0,
    maxPrice: 1e10,
    maxLeverage,
    feeBps: num(market.takerFee, "taker fee", 0, 0.01) * 10000,
    feeSource: "standard",
    feeTimestamp: now,
    maintenanceFactor: maintenanceBps / 10000,
    venueName: "phoenix",
    slot: book.slot,
    markSlot: Number.isSafeInteger(stats.markPriceSlot) ? stats.markPriceSlot : null,
    marketPubkey: typeof market.marketPubkey === "string" ? market.marketPubkey : null,
    leverageTierCount: Array.isArray(market.leverageTiers) ? market.leverageTiers.length : 0,
  };
  validateVenue(venue, book.symbol);
  return venue;
}

export async function fetchPhoenixBook(symbol, signal) {
  if (!isVenueSymbol(symbol)) throw new Error("Choose a valid Phoenix market.");
  const enc = encodeURIComponent(symbol);
  const [rawBook, market, stats] = await Promise.all([
    getJson(`/v1/view/orderbook/${enc}`, signal),
    getJson(`/v1/view/exchange/market/${enc}`, signal),
    fetchPhoenixStats(symbol),
  ]);
  const now = Date.now();
  const book = parsePhoenixBook(rawBook, symbol, now);
  book.venue = parsePhoenixVenue(market, stats, book, now);
  return validateBook(book);
}

// Onchain consistency check: the market account exists on Solana and is owned by
// the same program as Phoenix's global config account (read via public RPC).
export async function verifyPhoenixMarketOnchain(marketPubkey, signal) {
  const exchange = await getJson("/v1/view/exchange", signal);
  const globalConfig = exchange?.keys?.globalConfig;
  if (typeof marketPubkey !== "string" || typeof globalConfig !== "string")
    throw new Error("Phoenix account keys are unavailable.");
  const read = async (pubkey) => {
    for (const endpoint of SOLANA_RPCS) {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getAccountInfo",
            params: [pubkey, { encoding: "base64", dataSlice: { offset: 0, length: 0 }, commitment: "confirmed" }],
          }),
          signal: signal || AbortSignal.timeout(12_000),
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (!response.ok) continue;
        const body = await response.json();
        if (body?.result) return body.result;
      } catch {}
    }
    throw new Error("Solana RPC could not be reached.");
  };
  const [marketAccount, configAccount] = await Promise.all([read(marketPubkey), read(globalConfig)]);
  const owner = marketAccount?.value?.owner;
  const ok = !!owner && owner === configAccount?.value?.owner;
  return {
    ok,
    owner: owner ?? null,
    slot: marketAccount?.context?.slot ?? null,
    space: marketAccount?.value?.space ?? null,
  };
}
