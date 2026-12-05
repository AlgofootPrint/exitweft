import React, { useRef, useState } from "react";
import { fetchBook } from "./api.js";
import { fetchPhoenixBook } from "./phoenix.js";
import { rehearse } from "./engine.js";
import { breakingPoint, largestFullSlice } from "./analysis.js";
import { computeExitCapacity } from "./capacity.js";

const VENUES = [
  { id: "pacifica", name: "Pacifica", note: "off-chain matching", load: (s) => fetchBook(s) },
  { id: "phoenix", name: "Phoenix", note: "onchain order book", load: (s) => fetchPhoenixBook(s) },
];
const usd = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    ...(n !== 0 && Math.abs(n) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: n >= 1000 ? 0 : 2 }),
  }).format(n);
const amount = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

// The same position, scenario and limit, rehearsed against each venue's live
// book with that venue's own fee and maintenance rules.
function analyse(input, book) {
  const v = book.venue;
  const venueInput = {
    ...input,
    riskMode: "venue",
    feeBps: v.feeBps,
    maintenancePct: ((v.maintenanceFactor ?? 0.5) * 100) / v.maxLeverage,
    collateralPolicy: input.collateralPolicy ?? "proportional",
    venuePosition: null,
  };
  const r = rehearse(venueInput, book);
  const capacity = computeExitCapacity(book, input.side, input.slippageBps, Math.max(r.exit.requested, 1e-9));
  return {
    coverage: r.exit.coveragePct,
    complete: r.exit.complete,
    average: r.exit.average,
    cost: r.exit.slippageCost + r.fees,
    status: r.status,
    slice: largestFullSlice(venueInput, book),
    breakPct: breakingPoint(venueInput, book)?.pct ?? null,
    depthUsd: capacity.capacity * capacity.mid,
    levels: input.side === "long" ? book.bids.length : book.asks.length,
    slot: book.slot ?? null,
    mark: v.mark,
    feeBps: v.feeBps,
  };
}

export function CompareVenues({ input, onUseVenue }) {
  const [state, setState] = useState({ status: "idle" });
  const runRef = useRef(0);
  const signature = JSON.stringify([input.symbol, input.side, input.quantity, input.entry, input.collateral, input.closePct, input.shockPct, input.removedPct, input.slippageBps]);

  async function run() {
    const id = ++runRef.current;
    setState({ status: "loading" });
    const settled = await Promise.allSettled(VENUES.map((venue) => venue.load(input.symbol)));
    if (id !== runRef.current) return;
    const rows = VENUES.map((venue, i) => {
      const s = settled[i];
      if (s.status !== "fulfilled")
        return {
          venue,
          error: /not listed|Unsupported perpetual|unavailable \(404\)|invalid order-book/i.test(s.reason?.message ?? "")
            ? `${input.symbol} isn't listed on ${venue.name}.`
            : s.reason?.message ?? "Could not load this venue.",
        };
      try {
        return { venue, ...analyse(input, s.value) };
      } catch (error) {
        return { venue, error: error.message };
      }
    });
    const ok = rows.filter((r) => !r.error);
    const best =
      ok.length > 1
        ? [...ok].sort((a, b) => b.coverage - a.coverage || a.cost - b.cost)[0].venue.id
        : null;
    setState({ status: "ready", rows, best, signature, at: Date.now() });
  }

  const stale = state.status === "ready" && state.signature !== signature;
  return (
    <section className="compare-venues grid gap-4" aria-labelledby="compare-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="compare-title" className="text-base font-semibold">Where does this exit fit better?</h2>
          <p className="mt-1 max-w-xl text-[13px] text-muted">
            Your position, stress scenario and {input.slippageBps} bps limit, rehearsed on both Solana venues&rsquo; live
            books with each venue&rsquo;s own fees and maintenance rules.
          </p>
        </div>
        <button
          className="compare-run inline-flex h-9 items-center rounded-lg bg-signal px-3.5 text-sm font-medium text-signal-ink disabled:opacity-45"
          onClick={run}
          disabled={state.status === "loading"}
        >
          {state.status === "loading" ? "Loading both venues…" : state.status === "ready" ? "Compare again" : `Compare ${input.symbol} on both venues`}
        </button>
      </div>

      {stale && (
        <p className="text-xs text-amber" role="status">
          Your inputs changed since this comparison. Compare again to update it.
        </p>
      )}

      {state.status === "ready" && (
        <div className="compare-grid grid gap-3 md:grid-cols-2" aria-live="polite">
          {state.rows.map((row) => (
            <article
              key={row.venue.id}
              className={`compare-card rounded-xl border p-4 ${
                state.best === row.venue.id ? "border-signal/40 bg-signal-soft" : "border-line bg-sunken"
              }`}
            >
              <header className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  {row.venue.name} <span className="font-normal text-faint">· {row.venue.note}</span>
                </h3>
                {state.best === row.venue.id && (
                  <span className="rounded-md bg-signal/15 px-1.5 py-0.5 text-[11px] font-medium text-signal">Fits better</span>
                )}
              </header>
              {row.error ? (
                <p className="mt-3 text-sm text-muted">{row.error}</p>
              ) : (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                  <div>
                    <dt className="text-xs text-faint">Exit coverage</dt>
                    <dd className={`mt-0.5 font-mono text-lg tabular ${row.complete ? "text-signal" : row.coverage > 0 ? "text-amber" : "text-danger"}`}>
                      {row.coverage.toFixed(1)}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-faint">Exit cost</dt>
                    <dd className="mt-0.5 font-mono text-lg tabular">{usd(row.cost)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-faint">Largest clean order</dt>
                    <dd className="mt-0.5 font-mono text-sm tabular">
                      {row.slice ? `${row.slice.pct}% · ${amount(row.slice.quantity)} ${input.symbol}` : "None"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-faint">Breaking point</dt>
                    <dd className="mt-0.5 font-mono text-sm tabular">
                      {row.breakPct === null ? "Beyond 50%" : row.breakPct === 0 ? "Already breached" : `${input.side === "long" ? "−" : "+"}${row.breakPct}%`}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-faint">Depth within limit</dt>
                    <dd className="mt-0.5 font-mono text-sm tabular">{usd(row.depthUsd)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-faint">Average fill</dt>
                    <dd className="mt-0.5 font-mono text-sm tabular">{row.average === null ? "No fill" : usd(row.average)}</dd>
                  </div>
                  <div className="col-span-2 font-mono text-[11px] text-faint">
                    {row.levels} levels · taker {row.feeBps.toFixed(1)} bps{row.slot ? ` · Solana slot ${row.slot.toLocaleString("en-US")}` : ""}
                  </div>
                </dl>
              )}
              {!row.error && onUseVenue && (
                <button className="mt-3 text-xs text-signal underline-offset-4 hover:underline" onClick={() => onUseVenue(row.venue.id)}>
                  Rehearse on {row.venue.name}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      {state.status === "ready" && (
        <p className="text-xs text-faint">
          Live snapshots, {new Date(state.at).toLocaleTimeString()}. Both use your entry and collateral; books move, and
          visible depth is not guaranteed fill. &ldquo;Fits better&rdquo; = higher coverage, then lower cost.
        </p>
      )}
      {state.status === "idle" && (
        <p className="rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted">
          Loads {input.symbol} from Pacifica and Phoenix at the same moment and compares them for this exact position.
        </p>
      )}
    </section>
  );
}
