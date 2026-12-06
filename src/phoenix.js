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
  const lotDecimals = num(market.baseLotsDecimals, "lot decimals", -6, 12);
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

// Phoenix Perpetuals program on Solana mainnet. Pinned here, never taken from
// Phoenix's API, so the owner check is independent of the data source.
export const PHOENIX_PROGRAM_ID = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
const MARKET_DISCRIMINATOR = "410128f1a60e56bc";
export const MARKET_HEADER_BYTES = 112;

// Decodes the fixed header of a Phoenix Perpetuals market account. Offsets were
// mapped against the published market specs of BTC, ETH, SOL, HYPE, ENA,
// FARTCOIN, TSM and WTIOIL (see docs/MODEL.md); the discriminator guards them.
export function decodePhoenixMarketHeader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < MARKET_HEADER_BYTES)
    throw new Error("Phoenix market account header is too short.");
  const hex = Array.from(bytes.subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== MARKET_DISCRIMINATOR) throw new Error("Account is not a Phoenix Perpetuals market.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u64 = (o) => Number(view.getBigUint64(o, true));
  let symbol = "";
  for (let i = 40; i < 56 && bytes[i]; i++) symbol += String.fromCharCode(bytes[i]);
  return {
    baseLotsDecimals: view.getInt8(9),
    lastUpdateSlot: u64(24),
    symbol,
    tickSize: u64(56),
    takerFeePpm: view.getUint32(96, true),
    makerFeePpm: view.getUint32(100, true),
  };
}

const base64Bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

// Reads the market account from Solana, requires the pinned Phoenix program as
// its owner, decodes the header and checks it against the venue rules this
// rehearsal uses (market, lot size and taker fee).
export async function verifyPhoenixMarketOnchain(venue, signal) {
  const marketPubkey = venue?.marketPubkey;
  if (typeof marketPubkey !== "string") throw new Error("Phoenix market account is unavailable.");
  let result = null;
  for (const endpoint of SOLANA_RPCS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getAccountInfo",
          params: [
            marketPubkey,
            { encoding: "base64", dataSlice: { offset: 0, length: MARKET_HEADER_BYTES }, commitment: "confirmed" },
          ],
        }),
        signal: signal || AbortSignal.timeout(12_000),
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) continue;
      const body = await response.json();
      if (body?.result) {
        result = body.result;
        break;
      }
    } catch {}
  }
  if (!result) throw new Error("Solana RPC could not be reached.");
  return checkPhoenixMarketAccount(result, venue);
}

// Pure check over an RPC getAccountInfo result (testable without the network).
export function checkPhoenixMarketAccount(result, venue) {
  const account = result?.value;
  const slot = result?.context?.slot ?? null;
  const owner = account?.owner ?? null;
  if (owner !== PHOENIX_PROGRAM_ID)
    return { ok: false, reason: "owner", owner, slot, programId: PHOENIX_PROGRAM_ID };
  let header;
  try {
    header = decodePhoenixMarketHeader(base64Bytes(account.data?.[0] ?? ""));
  } catch (error) {
    return { ok: false, reason: "layout", owner, slot, error: error.message };
  }
  const lotDecimals = Math.round(-Math.log10(venue.lotSize));
  const checks = {
    symbol: header.symbol === venue.symbol,
    lotSize: header.baseLotsDecimals === lotDecimals,
    takerFee: Math.abs(header.takerFeePpm / 100 - venue.feeBps) < 1e-6,
  };
  const ok = checks.symbol && checks.lotSize && checks.takerFee;
  return { ok, reason: ok ? null : "fields", owner, slot, programId: PHOENIX_PROGRAM_ID, header, checks };
}
