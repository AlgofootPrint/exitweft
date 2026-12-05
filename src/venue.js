import Decimal from "decimal.js";

// Decimal arithmetic keeps order quantities and limits on the published grid.
export const D = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});
const isSymbol = (symbol) =>
  typeof symbol === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,15}$/.test(symbol);
export const SNAPSHOT_MAX_AGE = 30_000;

export function finiteDecimal(value, name, min = -1e12, max = 1e12) {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^-?\d+(\.\d+)?$/.test(value))
  )
    throw new Error(`Invalid ${name}.`);
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max)
    throw new Error(`Invalid ${name}.`);
  return parsed;
}

export function stepRound(value, step, up = false) {
  const amount = new D(value),
    increment = new D(step);
  if (
    !amount.isFinite() ||
    !increment.isFinite() ||
    increment.lte(0) ||
    amount.lt(0)
  )
    throw new Error("Invalid grid rounding inputs.");
  return amount
    .div(increment)
    .toDecimalPlaces(0, up ? D.ROUND_CEIL : D.ROUND_FLOOR)
    .mul(increment)
    .toNumber();
}

function timestamp(value, name) {
  return finiteDecimal(value, name, 1, 1e14);
}
export function validateVenue(venue, symbol) {
  if (!venue || venue.symbol !== symbol || !isSymbol(symbol))
    throw new Error("Venue metadata does not match this market.");
  if (!["standard", "account"].includes(venue.feeSource))
    throw new Error("Unknown fee source.");
  const checked = {
    symbol,
    mark: finiteDecimal(venue.mark, "venue mark", 0.000001, 1e7),
    oracle: finiteDecimal(venue.oracle, "venue oracle", 0.000001, 1e7),
    nextFunding: finiteDecimal(
      venue.nextFunding,
      "next-hour funding",
      -0.04,
      0.04,
    ),
    priceTimestamp: timestamp(venue.priceTimestamp, "price timestamp"),
    fetchedAt: timestamp(venue.fetchedAt, "venue fetch time"),
    tickSize: finiteDecimal(venue.tickSize, "tick size", 1e-8, 1e7),
    lotSize: finiteDecimal(venue.lotSize, "lot size", 1e-8, 1e8),
    minOrderUsd: finiteDecimal(
      venue.minOrderUsd,
      "minimum order notional",
      0,
      1e10,
    ),
    maxOrderUsd: finiteDecimal(
      venue.maxOrderUsd,
      "maximum order notional",
      0.000001,
      1e10,
    ),
    minPrice: finiteDecimal(venue.minPrice, "minimum order price", 0, 1e7),
    maxPrice: finiteDecimal(
      venue.maxPrice,
      "maximum order price",
      0.000001,
      1e10,
    ),
    maxLeverage: finiteDecimal(
      venue.maxLeverage,
      "market maximum leverage",
      1,
      1000,
    ),
    feeBps: finiteDecimal(venue.feeBps, "taker fee", 0, 100),
    feeSource: venue.feeSource,
    feeTimestamp: timestamp(venue.feeTimestamp, "fee snapshot time"),
    // Maintenance as a share of initial margin (Pacifica and Phoenix publish 0.5).
    maintenanceFactor:
      venue.maintenanceFactor == null
        ? 0.5
        : finiteDecimal(venue.maintenanceFactor, "maintenance factor", 0.05, 1),
    // Optional provenance (Phoenix): venue name, Solana slots, market account.
    venueName: ["pacifica", "phoenix"].includes(venue.venueName) ? venue.venueName : "pacifica",
    ...(Number.isSafeInteger(venue.slot) && venue.slot > 0 ? { slot: venue.slot } : {}),
    ...(Number.isSafeInteger(venue.markSlot) && venue.markSlot > 0 ? { markSlot: venue.markSlot } : {}),
    ...(typeof venue.marketPubkey === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(venue.marketPubkey)
      ? { marketPubkey: venue.marketPubkey }
      : {}),
    ...(Number.isSafeInteger(venue.leverageTierCount) && venue.leverageTierCount >= 0
      ? { leverageTierCount: venue.leverageTierCount }
      : {}),
  };
  if (
    !Number.isInteger(checked.maxLeverage) ||
    checked.maxOrderUsd < checked.minOrderUsd ||
    checked.maxPrice <= checked.minPrice
  )
    throw new Error("Inconsistent market specifications.");
  return checked;
}

export function parseMarketInfo(payload, symbol) {
  if (!payload?.success || !Array.isArray(payload.data))
    throw new Error("Pacifica market specifications are unavailable.");
  const market = payload.data.find((p) => p.symbol === symbol);
  if (
    !market ||
    (market.instrument_type && market.instrument_type !== "perpetual")
  )
    throw new Error("Unsupported perpetual market specification.");
  return {
    tickSize: finiteDecimal(market.tick_size, "tick size", 1e-8, 1e7),
    lotSize: finiteDecimal(market.lot_size, "lot size", 1e-8, 1e8),
    maxLeverage: finiteDecimal(
      market.max_leverage,
      "maximum leverage",
      1,
      1000,
    ),
    minOrderUsd: finiteDecimal(
      market.min_order_size,
      "minimum USD notional",
      0,
      1e10,
    ),
    maxOrderUsd: finiteDecimal(
      market.max_order_size,
      "maximum USD notional",
      0.000001,
      1e10,
    ),
    minPrice: finiteDecimal(market.min_tick, "minimum price", 0, 1e7),
    maxPrice: finiteDecimal(market.max_tick, "maximum price", 0.000001, 1e10),
  };
}

export function parsePrices(payload, symbol) {
  if (!payload?.success || !Array.isArray(payload.data))
    throw new Error("Pacifica mark prices are unavailable.");
  const price = payload.data.find((p) => p.symbol === symbol);
  if (!price) throw new Error("No mark price for this market.");
  return {
    mark: finiteDecimal(price.mark, "mark price", 0.000001, 1e7),
    oracle: finiteDecimal(price.oracle, "oracle price", 0.000001, 1e7),
    nextFunding: finiteDecimal(price.next_funding, "funding rate", -0.04, 0.04),
    priceTimestamp: timestamp(price.timestamp, "mark timestamp"),
  };
}

export function parseAccountFee(payload, now = Date.now()) {
  if (!payload?.success || !payload.data || Array.isArray(payload.data))
    throw new Error("Pacifica account fee metadata is unavailable.");
  return {
    feeBps: new D(
      finiteDecimal(payload.data.taker_fee, "account taker fee", 0, 0.01),
    )
      .mul(10000)
      .toNumber(),
    feeSource: "account",
    feeTimestamp: now,
  };
}

export function venueIsStale(venue, now = Date.now()) {
  return [venue.priceTimestamp, venue.fetchedAt, venue.feeTimestamp].some(
    (t) => now - t > SNAPSHOT_MAX_AGE || t > now + 5000,
  );
}

export function assertVenueFresh(book, now = Date.now()) {
  const venue = validateVenue(book.venue, book.symbol);
  if (
    venueIsStale(venue, now) ||
    now - book.timestamp > SNAPSHOT_MAX_AGE ||
    book.timestamp > now + 5000
  )
    throw new Error(
      "Venue snapshot is older than 30 seconds or has an invalid clock. Refresh all market data.",
    );
  if (Math.abs(book.timestamp - venue.priceTimestamp) > 5000)
    throw new Error(
      "Book and mark snapshots are more than 5 seconds apart. Retry refresh.",
    );
  return venue;
}

export function isolatedLiquidation(input, maintenancePct) {
  const side = input.side === "long" ? 1 : -1;
  return new D(input.entry)
    .minus(new D(side).mul(input.collateral).div(input.quantity))
    .div(new D(1).minus(new D(side).mul(maintenancePct).div(100)))
    .toNumber();
}

export function reconcilePosition(input, venue) {
  const reference = input.venuePosition;
  const derived = isolatedLiquidation(
    input,
    input.riskMode === "custom"
      ? input.maintenancePct
      : ((venue.maintenanceFactor ?? 0.5) * 100) / venue.maxLeverage,
  );
  if (!reference || reference.liquidationPrice === null)
    return { status: "unavailable", derived, reported: null, difference: null };
  const matches = ["symbol", "side", "quantity", "entry", "collateral"].every(
    (key) => input[key] === reference[key],
  );
  if (!matches || input.riskMode === "custom")
    return {
      status: "modified",
      derived,
      reported: reference.liquidationPrice,
      difference: null,
    };
  const difference = Math.abs(derived - reference.liquidationPrice);
  const tolerance = Math.max(
    0.000001,
    Math.abs(reference.liquidationPrice) * 1e-8,
  );
  return {
    status: difference <= tolerance ? "matched" : "mismatch",
    derived,
    reported: reference.liquidationPrice,
    difference,
    tolerance,
  };
}

export function rehearseVenue(input, book) {
  const v = validateVenue(book.venue, input.symbol);
  const sign = input.side === "long" ? 1 : -1;
  const venueRates = input.riskMode !== "custom";
  const maintenancePct = venueRates
    ? (v.maintenanceFactor * 100) / v.maxLeverage
    : input.maintenancePct;
  const feeBps = venueRates ? v.feeBps : input.feeBps;
  if (input.targetPct <= maintenancePct)
    throw new Error(
      "Target equity ratio must be above the active maintenance ratio.",
    );
  const factor = new D(1).minus(new D(sign).mul(input.shockPct).div(100));
  const mid = new D(book.bids[0].price)
    .plus(book.asks[0].price)
    .div(2)
    .toNumber();
  const stressMid = new D(mid).mul(factor).toNumber();
  const stressMark = new D(v.mark).mul(factor).toNumber();
  const raw = input.side === "long" ? book.bids : book.asks;
  const originalLevels = raw.map((l) => ({
    price: stepRound(new D(l.price).mul(factor), v.tickSize, sign < 0),
    size: stepRound(l.size, v.lotSize),
  }));
  const levels = originalLevels.map((l, i) => ({
    price: l.price,
    size: stepRound(
      new D(raw[i].size).mul(new D(100).minus(input.removedPct)).div(100),
      v.lotSize,
    ),
  }));
  const intent = new D(input.quantity).mul(input.closePct).div(100);
  const requested = stepRound(intent, v.lotSize);
  const sizeDust = intent.minus(requested).toNumber();
  // Sell limits round up; buy limits round down, never widening the user's cap.
  const limit = stepRound(
    new D(stressMid).mul(
      new D(1).minus(new D(sign).mul(input.slippageBps).div(10000)),
    ),
    v.tickSize,
    sign > 0,
  );
  const orderNotional = new D(requested).mul(limit);
  const markNotional = new D(requested).mul(stressMark);
  const issues = [];
  if (requested === 0) issues.push("below-lot");
  if (D.min(orderNotional, markNotional).lt(v.minOrderUsd))
    issues.push("below-minimum");
  if (D.max(orderNotional, markNotional).gt(v.maxOrderUsd))
    issues.push("above-maximum");
  if (limit < v.minPrice || limit > v.maxPrice || limit <= 0)
    issues.push("price-range");
  let filled = new D(0),
    proceeds = new D(0);
  const fills = [];
  const within = (l) => (sign > 0 ? l.price >= limit : l.price <= limit);
  if (!issues.length)
    for (const level of levels) {
      if (!within(level)) break;
      const size = D.min(level.size, new D(requested).minus(filled));
      if (size.gt(0)) {
        filled = filled.plus(size);
        proceeds = proceeds.plus(size.mul(level.price));
        fills.push({ ...level, filled: size.toNumber() });
      }
      if (filled.eq(requested)) break;
    }
  const unfilled = new D(requested).minus(filled);
  const average = filled.gt(0) ? proceeds.div(filled).toNumber() : null;
  const capacity = levels.reduce((sum, l) => sum.plus(l.size), new D(0));
  const excluded = levels.some((l) => l.size > 0 && !within(l));
  const complete = requested > 0 && unfilled.eq(0);
  const fees = proceeds.mul(feeBps).div(10000);
  const projectedFunding = new D(input.quantity)
    .mul(stressMark)
    .mul(v.nextFunding)
    .mul(input.fundingHours)
    .mul(sign);
  const equityBefore = new D(input.collateral)
    .plus(
      new D(sign).mul(input.quantity).mul(new D(stressMark).minus(input.entry)),
    )
    .minus(projectedFunding);
  const executionAdjustment =
    average === null
      ? new D(0)
      : filled.mul(new D(average).minus(stressMark)).mul(sign);
  const remaining = new D(input.quantity).minus(filled);
  const remainingNotional = remaining.mul(stressMark);
  // Both policies are explicit scenarios; venue post-close collateral release is not assumed verified.
  const retainedEquity = equityBefore.plus(executionAdjustment).minus(fees);
  const proportionalRelease = D.max(
    0,
    retainedEquity.mul(filled).div(input.quantity),
  );
  const proportionalEquity = retainedEquity.minus(proportionalRelease);
  const equityAfter =
    input.collateralPolicy === "proportional"
      ? proportionalEquity
      : retainedEquity;
  const maintenance = remainingNotional.mul(maintenancePct).div(100);
  const initialMaintenance = new D(input.quantity)
    .mul(stressMark)
    .mul(maintenancePct)
    .div(100);
  const buffer = equityAfter.minus(maintenance);
  const breachedBefore = equityBefore.lte(initialMaintenance);
  const breachedAfter = equityAfter.lt(0) || (remaining.gt(0) && buffer.lte(0));
  const totalEligible = originalLevels
    .filter(within)
    .reduce((sum, l) => sum.plus(l.size), new D(0));
  const minimumRetainedLots = originalLevels.map((l) => ({ ...l }));
  // A discrete lot grid produces a staircase. Binary search finds the last full-fill haircut.
  let cliff = null;
  if (!issues.length && totalEligible.gte(requested)) {
    let lo = new D(0),
      hi = new D(100);
    for (let i = 0; i < 48; i++) {
      const cut = lo.plus(hi).div(2);
      const available = minimumRetainedLots.reduce(
        (sum, l, index) =>
          sum.plus(
            within(l)
              ? stepRound(
                  new D(raw[index].size).mul(new D(100).minus(cut)).div(100),
                  v.lotSize,
                )
              : 0,
          ),
        new D(0),
      );
      if (available.gte(requested)) lo = cut;
      else hi = cut;
    }
    cliff = lo.toNumber();
  }
  const reconciliation = reconcilePosition(input, v);
  return {
    mid,
    stressMid,
    stressMark,
    levels,
    exit: {
      intent: intent.toNumber(),
      requested,
      sizeDust,
      filled: filled.toNumber(),
      unfilled: unfilled.toNumber(),
      complete,
      average,
      proceeds: proceeds.toNumber(),
      fills,
      limit,
      coveragePct:
        requested > 0 ? filled.div(requested).mul(100).toNumber() : 0,
      slippageCost:
        average === null
          ? 0
          : D.max(
              0,
              new D(sign).mul(new D(stressMid).minus(average)).mul(filled),
            ).toNumber(),
      reason: issues.length
        ? "order-constraints"
        : complete
          ? "complete"
          : capacity.eq(0)
            ? "no-liquidity"
            : excluded && capacity.lt(requested)
              ? "depth-and-limit"
              : excluded
                ? "price-limit"
                : "visible-depth",
    },
    equityBefore: equityBefore.toNumber(),
    equityAfter: equityAfter.toNumber(),
    fees: fees.toNumber(),
    remaining: remaining.toNumber(),
    remainingNotional: remainingNotional.toNumber(),
    maintenance: maintenance.toNumber(),
    initialMaintenance: initialMaintenance.toNumber(),
    breachedBefore,
    buffer: buffer.toNumber(),
    equityRatio: remaining.gt(0)
      ? equityAfter.div(remainingNotional).mul(100).toNumber()
      : null,
    topUp: remaining.gt(0)
      ? D.max(
          0,
          remainingNotional.mul(input.targetPct).div(100).minus(equityAfter),
        ).toNumber()
      : 0,
    status:
      breachedBefore || breachedAfter
        ? "breached"
        : issues.length
          ? "unorderable"
          : !complete
            ? "partial"
            : "fillable",
    capacityWithinLimit: totalEligible.toNumber(),
    liquidityCliffPct: cliff,
    venue: {
      ...v,
      maintenancePct,
      feeBps,
      customRates: !venueRates,
      reconciliation,
      currentEquity: new D(input.collateral)
        .plus(
          new D(sign).mul(input.quantity).mul(new D(v.mark).minus(input.entry)),
        )
        .toNumber(),
      projectedFunding: projectedFunding.toNumber(),
      executionAdjustment: executionAdjustment.toNumber(),
      retainedHeadroom: retainedEquity.minus(maintenance).toNumber(),
      proportionalHeadroom: proportionalEquity.minus(maintenance).toNumber(),
      releasedEquity:
        input.collateralPolicy === "proportional"
          ? proportionalRelease.toNumber()
          : 0,
      totalEquityAfter: retainedEquity.toNumber(),
      orderNotional: orderNotional.toNumber(),
      orderIssues: issues,
      liquidationStage: !breachedBefore
        ? breachedAfter
          ? "post-exit maintenance breach"
          : "above maintenance"
        : equityBefore.lt(0)
          ? "insolvent"
          : equityBefore.lte(initialMaintenance.mul(2).div(3))
            ? "backstop threshold"
            : "market liquidation threshold",
      draft:
        issues.length ||
        breachedBefore ||
        breachedAfter ||
        reconciliation.status === "mismatch"
          ? null
          : {
              symbol: input.symbol,
              side: sign > 0 ? "ask" : "bid",
              amount: new D(requested).toFixed(),
              price: new D(limit).toFixed(),
              tif: "IOC",
              reduce_only: true,
            },
    },
  };
}
