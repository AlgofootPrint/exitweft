import { canonical } from "./engine.js";

export const CAPACITY_SOCKET = "wss://ws.pacifica.fi/ws";
export const CAPACITY_WINDOW_MS = 30 * 60 * 1000;
export const CAPACITY_SAMPLE_MS = 5000;
const MAX_SAMPLES = Math.ceil(CAPACITY_WINDOW_MS / CAPACITY_SAMPLE_MS);

function positive(value, label, allowZero = false) {
  if (typeof value === "string" && !/^(?:\d+\.?\d*|\.\d+)$/.test(value))
    throw new Error(`Invalid ${label}.`);
  if (typeof value !== "number" && typeof value !== "string")
    throw new Error(`Invalid ${label}.`);
  const n = Number(value);
  if (!Number.isFinite(n) || n < (allowZero ? 0 : Number.MIN_VALUE))
    throw new Error(`Invalid ${label}.`);
  return n;
}

export function parseBookStream(message, symbol, now = Date.now()) {
  const data = message?.channel === "book" ? message.data : null;
  if (!data || data.s !== symbol || !Array.isArray(data.l) || data.l.length !== 2)
    throw new Error("Unexpected Pacifica book update.");
  const timestamp = positive(data.t, "book timestamp");
  if (timestamp > now + 5000 || now - timestamp > 30_000)
    throw new Error("Pacifica book update is stale or has an invalid clock.");
  const sides = data.l.map((items, index) => {
    if (!Array.isArray(items) || items.length === 0 || items.length > 100)
      throw new Error("Pacifica book update has invalid depth.");
    return items.map((level) => ({
      price: positive(level?.p, `level ${index} price`),
      size: positive(level?.a, `level ${index} quantity`, true),
    }));
  });
  const bids = sides[0].sort((a, b) => b.price - a.price);
  const asks = sides[1].sort((a, b) => a.price - b.price);
  if (bids[0].price >= asks[0].price)
    throw new Error("Pacifica sent a crossed or locked book update.");
  return { symbol, timestamp, nonce: data.li ?? null, bids, asks };
}

export const PHOENIX_CAPACITY_SOCKET = "wss://perp-api.phoenix.trade/v1/ws";

// Phoenix l2Book stream: full snapshots of the onchain book, timestamp in seconds.
export function parsePhoenixBookStream(message, symbol, now = Date.now()) {
  if (message?.channel !== "l2Book" || message.coin !== symbol || !Array.isArray(message.bids) || !Array.isArray(message.asks))
    throw new Error("Unexpected Phoenix book update.");
  const raw = positive(message.timestamp, "book timestamp");
  const timestamp = raw < 1e12 ? raw * 1000 : raw;
  if (timestamp > now + 5000 || now - timestamp > 30_000)
    throw new Error("Phoenix book update is stale or has an invalid clock.");
  const side = (items, name) => {
    if (items.length === 0 || items.length > 300) throw new Error("Phoenix book update has invalid depth.");
    return items.map((level) => ({
      price: positive(level?.[0], name + " price"),
      size: positive(level?.[1], name + " quantity", true),
    }));
  };
  const bids = side(message.bids, "bid").sort((a, b) => b.price - a.price);
  const asks = side(message.asks, "ask").sort((a, b) => a.price - b.price);
  if (bids[0].price >= asks[0].price) throw new Error("Phoenix sent a crossed or locked book update.");
  return { symbol, timestamp, nonce: Number.isSafeInteger(message.slot) ? message.slot : null, bids, asks };
}

export function computeExitCapacity(book, side, slippageBps, quantity) {
  if (!book || !["long", "short"].includes(side))
    throw new Error("A valid book and position side are required.");
  const slip = positive(slippageBps, "slippage allowance", true);
  const requested = positive(quantity, "planned exit quantity", true);
  const mid = (book.bids[0].price + book.asks[0].price) / 2;
  const limit = mid * (side === "long" ? 1 - slip / 10000 : 1 + slip / 10000);
  const levels = side === "long" ? book.bids : book.asks;
  const capacity = levels.reduce((sum, level) => {
    const eligible = side === "long" ? level.price >= limit : level.price <= limit;
    return sum + (eligible ? level.size : 0);
  }, 0);
  return {
    at: book.timestamp,
    mid,
    limit,
    capacity,
    requested,
    coveragePct: requested > 0 ? Math.min(100, (capacity / requested) * 100) : 100,
  };
}

export function getCapacityAlert({ active, fresh, capacity, requested, samples, now = Date.now() }) {
  if (active && !fresh) return "stale";
  if (active && capacity + 1e-9 < requested) return "below-plan";
  const baseline = samples.find((sample) => sample.at >= now - 35_000 && sample.at <= now - 25_000);
  if (active && baseline?.capacity?.capacity > 0 && capacity < baseline.capacity.capacity * 0.8)
    return "deterioration";
  if (!active && fresh && capacity + 1e-9 < requested) return "snapshot-below-plan";
  return null;
}

export function capacityHistoryKey(symbol, side, slippageBps, venue = "pacifica") {
  return `exitweft.capacity.v1.${venue === "phoenix" ? "phoenix." : ""}${symbol}.${side}.${slippageBps}`;
}

export function loadCapacityHistory(key, now = Date.now()) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((sample) => sample && Number.isFinite(sample.at) && now - sample.at <= CAPACITY_WINDOW_MS)
      .slice(-MAX_SAMPLES);
  } catch {
    return [];
  }
}

export async function createCapacityReport({ input, venue, samples, now = Date.now() }) {
  if (!samples.length) throw new Error("Start monitoring before exporting a capacity report.");
  const payload = {
    format: "exitweft/capacity-history/1",
    createdAt: now,
    input: {
      symbol: input.symbol,
      side: input.side,
      quantity: input.quantity,
      closePct: input.closePct,
      slippageBps: input.slippageBps,
    },
    venue: {
      name: "Pacifica",
      endpoint: CAPACITY_SOCKET,
      feeSource: venue?.feeSource ?? "not used for book capacity",
      observedWindowMs: CAPACITY_WINDOW_MS,
      sampleIntervalMs: CAPACITY_SAMPLE_MS,
    },
    samples: samples.map(({ at, book, capacity }) => ({ at, book, capacity })),
  };
  const bytes = new TextEncoder().encode(canonical(payload));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return {
    payload,
    sha256: Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(""),
  };
}

export async function verifyCapacityReport(report) {
  if (report?.payload?.format !== "exitweft/capacity-history/1" || !Array.isArray(report.payload.samples))
    throw new Error("Unsupported capacity report.");
  const bytes = new TextEncoder().encode(canonical(report.payload));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const actual = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  if (actual !== report.sha256) throw new Error("Capacity report integrity check failed.");
  return report.payload.samples.map((sample) => {
    const input = sample.input ?? report.payload.input;
    const computed = computeExitCapacity(
      sample.book,
      input.side,
      input.slippageBps,
      input.quantity * input.closePct / 100,
    );
    if (Math.abs(computed.capacity - sample.capacity.capacity) > Math.max(1e-9, computed.capacity * 1e-9))
      throw new Error("Capacity report does not match its captured books.");
    return computed;
  });
}
