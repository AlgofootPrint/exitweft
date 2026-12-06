// Shareable rehearsal links. The scenario lives in the URL fragment (#r=...),
// which browsers never send to a server. No wallet address is ever included.
import { isVenueSymbol, LIVE_SOURCES } from "./engine.js";

const FIELDS = {
  side: (v) => (v === "long" || v === "short" ? v : undefined),
  quantity: (v) => bounded(v, 1e-9, 1e13),
  entry: (v) => bounded(v, 1e-9, 1e9),
  collateral: (v) => bounded(v, 0, 1e13),
  closePct: (v) => bounded(v, 1, 100),
  shockPct: (v) => bounded(v, 0, 50),
  removedPct: (v) => bounded(v, 0, 100),
  slippageBps: (v) => bounded(v, 0, 1000),
};
function bounded(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}
const toBase64Url = (text) =>
  btoa(unescape(encodeURIComponent(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (text) =>
  decodeURIComponent(escape(atob(text.replace(/-/g, "+").replace(/_/g, "/"))));

export function encodeShare({ venue, input, base }) {
  const payload = { v: 1, venue, symbol: input.symbol };
  for (const key of Object.keys(FIELDS)) {
    const value = FIELDS[key](input[key]);
    if (value !== undefined) payload[key] = value;
  }
  return `${base}#r=${toBase64Url(JSON.stringify(payload))}`;
}

// Returns { venue, symbol, overrides } or null. Unknown or invalid fields are dropped.
export function decodeShare(hash) {
  const match = /^#r=([A-Za-z0-9_-]{4,2000})$/.exec(hash || "");
  if (!match) return null;
  let payload;
  try {
    payload = JSON.parse(fromBase64Url(match[1]));
  } catch {
    return null;
  }
  if (!payload || payload.v !== 1 || !LIVE_SOURCES.includes(payload.venue) || !isVenueSymbol(payload.symbol)) return null;
  const overrides = {};
  for (const [key, check] of Object.entries(FIELDS)) {
    const value = check(payload[key]);
    if (value !== undefined) overrides[key] = value;
  }
  return { venue: payload.venue, symbol: payload.symbol, overrides };
}
