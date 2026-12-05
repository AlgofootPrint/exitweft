// Shared position analyses built on the same rehearsal engine.
import { rehearse } from "./engine.js";

// Largest whole-percent reduction that fully fills inside the price limit and
// passes the published order checks, found by binary search on the same engine.
export function largestFullSlice(input, book, version) {
  const fills = (closePct) => {
    try {
      const r = rehearse({ ...input, closePct }, book, version);
      return r.exit.complete && r.status !== "unorderable" ? r : null;
    } catch {
      return null;
    }
  };
  if (!fills(1)) return null;
  let lo = 1,
    hi = 100;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fills(mid)) lo = mid;
    else hi = mid - 1;
  }
  const r = fills(lo);
  return { pct: lo, quantity: r.exit.requested, slices: Math.ceil(100 / lo) };
}

// Smallest adverse price move (0–50%) at which the model margin breaks for
// this position and liquidity scenario, found by binary search.
export function breakingPoint(input, book, version) {
  const breaks = (shockPct) => {
    try {
      return rehearse({ ...input, shockPct }, book, version).status === "breached";
    } catch {
      return false;
    }
  };
  if (breaks(0)) return { pct: 0 };
  if (!breaks(50)) return null;
  let lo = 0,
    hi = 50;
  while (hi - lo > 0.05) {
    const mid = (lo + hi) / 2;
    if (breaks(mid)) hi = mid;
    else lo = mid;
  }
  return { pct: Math.round(hi * 10) / 10 };
}

// Maintenance ratio (%) from venue rules: share of initial margin / max leverage.
const venueMaintenancePct = (v) => ((v.maintenanceFactor ?? 0.5) * 100) / v.maxLeverage;
const fetchVenueBook = (exchange, symbol, account) =>
  exchange === "phoenix" ? fetchPhoenixBook(symbol) : fetchBook(symbol, undefined, account);

