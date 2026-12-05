import React, { useEffect } from "react";
import { ChevronDown, Copy, RefreshCw } from "lucide-react";

const number = (value, decimals = 6) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: decimals }).format(
    value,
  );
const usd = (value, decimals = 2) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    ...(value !== 0 && Math.abs(value) < 1
      ? { maximumSignificantDigits: 4 }
      : { maximumFractionDigits: decimals }),
  }).format(value);
const issueText = {
  "below-lot": "The requested reduction rounds below one quantity increment.",
  "below-minimum":
    "Below the published minimum notional. A reduce-only exemption has not been verified; no fill is assumed.",
  "above-maximum":
    "Above the published per-order notional maximum. Smaller individual orders need their own rehearsal.",
  "price-range": "The rounded limit is outside the published price range.",
};

export function VenueSummary({ result, onInspect, venueName = "Pacifica" }) {
  const v = result?.venue;
  if (!v) return null;
  return (
    <div className="venue-summary mx-5 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-sunken px-3 py-2 text-xs">
      <strong className="font-medium text-signal">
        {v.customRates ? "Custom risk rates" : `${venueName} risk rates`}
      </strong>
      <span className="font-mono text-muted">
        Mark {usd(v.mark, 4)} · Maintenance {number(v.maintenancePct, 3)}% ·
        Taker {number(v.feeBps, 3)} bps
      </span>
      <a
        href="#venue-check"
        className="ml-auto text-muted underline-offset-4 hover:text-fg hover:underline"
        onClick={(e) => {
          e.preventDefault();
          onInspect?.();
          const details = document.getElementById("venue-details");
          if (details) details.open = true;
        }}
      >
        Inspect venue check
      </a>
    </div>
  );
}

export function VenuePanel({
  venueName = "Pacifica",
  expanded,
  setExpanded,
  result,
  input,
  onChange,
  copyDraft,
  draftDisabled,
  reloadPosition,
  canReloadPosition,
  reloadingPosition,
  editAssumptions,
}) {
  const v = result?.venue;
  const needsInspection =
    !!v && (v.reconciliation.status === "mismatch" || v.orderIssues.length > 0);
  useEffect(() => {
    if (needsInspection) setExpanded(true);
  }, [needsInspection, setExpanded]);
  if (!v) return null;
  const check = v.reconciliation;
  const matchLabel = {
    matched: "Captured baseline matches",
    mismatch: "Liquidation formula differs",
    unavailable: input.venuePosition
      ? "No venue liquidation reference"
      : "Manual inputs · nothing to compare",
    modified: "Position or rates edited",
  }[check.status];
  return (
    <section
      id="venue-check"
      className="venue-panel"
      aria-label={`${venueName} venue baseline and order checks`}
    >
      <div className="section-heading flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{venueName} baseline & assumptions</h2>
        <span
          className={`reconcile-badge ${check.status} inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
            check.status === "matched"
              ? "border-signal/25 bg-signal-soft text-signal"
              : check.status === "mismatch"
                ? "border-danger/25 bg-danger-soft text-danger"
                : "border-line-strong bg-white/[0.03] text-muted"
          }`}
        >
          {matchLabel}
        </span>
      </div>
      <p className="venue-context mt-3 grid gap-1 text-[13px] leading-relaxed text-muted">
        {input.venuePosition ? (
          <span>
            Position captured{" "}
            {new Intl.DateTimeFormat(undefined, {
              dateStyle: "medium",
              timeStyle: "medium",
            }).format(input.venuePosition.capturedAt)}
            . Market refresh does not reload it.
          </span>
        ) : (
          <span>Manual position inputs; no captured venue position.</span>
        )}
        <span>
          {input.fundingHours ?? 0} future hourly payments at a constant rate.{" "}
          {input.collateralPolicy === "proportional"
            ? "Proportional equity release"
            : "Retained equity"}{" "}
          is an unverified allocation scenario.
        </span>
      </p>
      <details
        id="venue-details"
        className="venue-disclosure mt-4 overflow-hidden rounded-xl border border-line bg-sunken"
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]">
          <span className="baseline-preview flex flex-wrap gap-x-6 gap-y-1 text-xs text-faint">
            <span>
              Reported liquidation{" "}
              <strong className="ml-1 font-mono font-medium text-fg">
                {check.reported === null
                  ? "Unavailable"
                  : usd(check.reported, 6)}
              </strong>
            </span>
            <span>
              {v.customRates ? "Custom scenario" : "Recomputed"}{" "}
              <strong className="ml-1 font-mono font-medium text-fg">
                {check.derived <= 0
                  ? "No positive threshold"
                  : usd(check.derived, 6)}
              </strong>
            </span>
          </span>
          <span className="venue-disclosure-label inline-flex items-center gap-1.5 text-xs font-medium text-muted">
            <span className="when-closed">Inspect baseline & scenarios</span>
            <span className="when-open">Hide baseline & scenarios</span>
            <ChevronDown className="chevron size-4 transition-transform" aria-hidden="true" />
          </span>
        </summary>
        <div className="venue-detail-content grid gap-4 border-t border-line p-4 text-[13px] leading-relaxed text-muted">
          <div className="venue-baseline-grid grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line xl:grid-cols-4">
            <div>
              <span>Liquidation reported at import</span>
              <strong>
                {check.reported === null
                  ? "Not available"
                  : usd(check.reported, 6)}
              </strong>
            </div>
            <div>
              <span>
                {v.customRates
                  ? "Custom liquidation scenario"
                  : "Recomputed liquidation"}
              </span>
              <strong>
                {check.derived <= 0
                  ? "No positive threshold"
                  : usd(check.derived, 6)}
              </strong>
            </div>
            <div>
              <span>Current modeled equity</span>
              <strong>{usd(v.currentEquity)}</strong>
            </div>
            <div>
              <span>Fee source</span>
              <strong>
                {v.customRates
                  ? "Custom assumption"
                  : v.feeSource === "account"
                    ? "Public account tier"
                    : "Published standard tier"}
              </strong>
            </div>
          </div>
          <p className="venue-explainer">
            {check.status === "matched" ? (
              <>
                The documented isolated formula reproduces the reported price
                within {usd(check.tolerance, 6)}. This checks the baseline, not
                a future fill.
              </>
            ) : check.status === "mismatch" ? (
              <>
                The formula differs by {usd(check.difference, 6)}. Treat this as
                unresolved; order-draft copying is blocked.
              </>
            ) : check.status === "modified" ? (
              "Your edited inputs no longer represent the imported position. The venue reference remains visible for comparison."
            ) : (
              "Import a supported isolated position to compare the formula against the venue’s reported liquidation price."
            )}
          </p>
          {input.venuePosition && (
            <>
              <p className="venue-explainer">
                Position captured{" "}
                {new Date(input.venuePosition.capturedAt).toLocaleString()}.
                Reported cumulative funding:{" "}
                {usd(input.venuePosition.fundingPaid)}. Settled funding is
                already reflected in imported isolated margin and is not
                deducted again. Refreshing market data alone does not reload the
                position.
              </p>
              {canReloadPosition && (
                <button
                  className="button reload-position inline-flex h-8 w-fit items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 text-[13px] font-medium text-fg hover:bg-[#1a1e23] disabled:opacity-45"
                  onClick={reloadPosition}
                  disabled={reloadingPosition}
                >
                  {reloadingPosition
                    ? "Reloading…"
                    : "Reload imported position"}
                </button>
              )}
            </>
          )}
          <div className="venue-scenario-controls grid gap-4 sm:grid-cols-2">
            <div className="funding-summary grid gap-1 rounded-lg border border-line bg-panel p-3">
              <span>Funding horizon</span>
              <strong data-testid="funding-periods" className="font-mono font-medium text-fg">
                {input.fundingHours ?? 0} hourly payments
              </strong>
              <button className="text-button w-fit text-xs text-signal hover:underline" onClick={editAssumptions}>
                Edit funding horizon
              </button>
            </div>
            <label className="field grid gap-1.5" htmlFor="collateral-policy">
              <span>Collateral scenario after reduction</span>
              <select
                id="collateral-policy"
                className="control"
                value={input.collateralPolicy ?? "retain"}
                onChange={(e) => onChange("collateralPolicy", e.target.value)}
              >
                <option value="proportional">
                  Release proportional equity
                </option>
                <option value="retain">Retain all equity</option>
              </select>
            </label>
          </div>
          <div className="venue-sensitivity grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
            <div>
              <span>
                Projected funding {v.projectedFunding < 0 ? "credit" : "cost"}
              </span>
              <strong>{usd(Math.abs(v.projectedFunding))}</strong>
              <small>
                {number(v.nextFunding * 100, 6)}%/hour held constant for{" "}
                {input.fundingHours ?? 0} hourly payments
              </small>
            </div>
            <div>
              <span>Headroom if equity is released</span>
              <strong>{usd(v.proportionalHeadroom)}</strong>
              <small>Proportional allocation scenario</small>
            </div>
            <div>
              <span>Headroom if equity is retained</span>
              <strong>{usd(v.retainedHeadroom)}</strong>
              <small>All equity remains allocated</small>
            </div>
          </div>
          <p className="venue-explainer">
            Future funding is a constant-rate scenario. Post-close collateral
            release is not verified by this baseline check; the two allocation
            scenarios expose its effect. No venue execution or remaining-equity
            guarantee is made.
          </p>
          <details className="order-details grid gap-3 rounded-lg border border-line bg-panel" open={v.orderIssues.length > 0}>
            <summary className="flex items-center justify-between px-3 py-2.5 text-[13px] font-medium text-fg">Inspect order size and price constraints<ChevronDown className="chevron size-4 text-muted transition-transform" aria-hidden="true" /></summary>
            <div className="order-grid mx-3 mt-1 grid grid-cols-2 gap-3 md:grid-cols-3">
              <span>
                Requested reduction
                <strong>
                  {number(result.exit.intent, 8)} {input.symbol}
                </strong>
              </span>
              <span>
                Lot-sized order
                <strong>
                  {number(result.exit.requested, 8)} {input.symbol}
                </strong>
              </span>
              <span>
                Rounding remainder
                <strong>
                  {number(result.exit.sizeDust, 8)} {input.symbol}
                </strong>
              </span>
              <span>
                Rounded limit<strong>{usd(result.exit.limit, 6)}</strong>
              </span>
              <span>
                Tick / quantity step
                <strong>
                  {number(v.tickSize, 8)} / {number(v.lotSize, 8)}
                </strong>
              </span>
              <span>
                Published USD bounds
                <strong>
                  {usd(v.minOrderUsd, 0)} – {usd(v.maxOrderUsd, 0)}
                </strong>
              </span>
            </div>
            {v.orderIssues.length > 0 ? (
              <ul className="order-issues mx-3 mt-3 list-disc space-y-1 pl-5 text-amber">
                {v.orderIssues.map((issue) => (
                  <li key={issue}>{issueText[issue]}</li>
                ))}
              </ul>
            ) : (
              <p className="venue-explainer">
                The quantity and limit fit the published grid and conservative
                USD checks at both mark and limit price. This is a local rule
                check; no order was submitted or accepted.
              </p>
            )}
            <button
              className="button mx-3 mt-3 inline-flex h-8 w-fit items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 text-[13px] font-medium text-fg hover:bg-[#1a1e23] disabled:opacity-45"
              onClick={copyDraft}
              disabled={draftDisabled || !v.draft}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              Copy unsigned IOC draft
            </button>
            <p className="draft-note mx-3 mb-3 mt-2 text-xs text-faint">
              Hypothetical intent only, including any partial-fill scenario. IOC
              may cancel the unfilled remainder. No account, signature or
              submission request is included. The venue may impose other checks
              or market delays.
            </p>
          </details>
        </div>
      </details>
    </section>
  );
}
