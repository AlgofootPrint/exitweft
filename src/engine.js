import {
  rehearse as rehearseV1,
  validateInput as validateInputV1,
  validateBook as validateBookV1,
} from "./legacy-engine.js";
import {
  validateVenue,
  venueIsStale,
  rehearseVenue,
  finiteDecimal,
} from "./venue.js";
export const ENGINE_VERSION = "exitweft/2.0";
// Markets with a labeled synthetic fixture. Live data supports any Pacifica perp.
export const MARKETS = ["SOL", "BTC", "ETH"];
// Live venues with public books. Phoenix books are onchain (Solana) order books.
export const LIVE_SOURCES = ["pacifica", "phoenix"];
export const VENUE_NAMES = { pacifica: "Pacifica", phoenix: "Phoenix", synthetic: "Synthetic fixture" };
export const isVenueSymbol = (symbol) =>
  typeof symbol === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,15}$/.test(symbol);
export const MAX_AGE_MS = 30_000;

function number(value, name, min, max) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(
      `${name} must be a finite number between ${min} and ${max}.`,
    );
  }
  return value;
}

function decimal(value, name) {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^-?\d+(\.\d+)?$/.test(value))
  ) {
    throw new Error(`Invalid ${name} decimal field.`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed))
    throw new Error(`Invalid ${name} decimal field.`);
  return parsed;
}

export function validatePublicAddress(address) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  if (
    typeof address !== "string" ||
    !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
  )
    throw new Error("Enter a valid Solana public address.");
  let value = 0n;
  for (const char of address)
    value = value * 58n + BigInt(alphabet.indexOf(char));
  let bytes = 0;
  for (; value > 0n; value >>= 8n) bytes++;
  const leading = address.match(/^1*/)[0].length;
  if (bytes + leading !== 32)
    throw new Error("Solana public addresses must decode to 32 bytes.");
  return address;
}

export function validateInput(input) {
  if (!input || typeof input !== "object")
    throw new Error("Position and scenario are required.");
  if (!isVenueSymbol(input.symbol))
    throw new Error("Choose a valid Pacifica market.");
  if (!["long", "short"].includes(input.side))
    throw new Error("Position side must be long or short.");
  if (
    input.riskMode !== "venue" &&
    typeof input.targetPct === "number" &&
    typeof input.maintenancePct === "number" &&
    input.targetPct <= input.maintenancePct
  ) {
    throw new Error(
      "Target equity ratio must be above the maintenance assumption.",
    );
  }
  const riskMode = input.riskMode ?? "scenario";
  if (!["scenario", "venue", "custom"].includes(riskMode))
    throw new Error("Unknown risk parameter mode.");
  const collateralPolicy = input.collateralPolicy ?? "retain";
  if (!["retain", "proportional"].includes(collateralPolicy))
    throw new Error("Unknown collateral scenario.");
  if (!Number.isInteger(input.fundingHours ?? 0))
    throw new Error(
      "Funding horizon must be a whole number of hourly payments.",
    );
  let venuePosition = null;
  if (input.venuePosition != null) {
    const p = input.venuePosition;
    if (!isVenueSymbol(p.symbol) || !["long", "short"].includes(p.side))
      throw new Error("Invalid position reference.");
    venuePosition = {
      symbol: p.symbol,
      side: p.side,
      quantity: number(p.quantity, "Reference size", 0.000001, 1e8),
      entry: number(p.entry, "Reference entry", 0.000001, 1e7),
      collateral: number(p.collateral, "Reference margin", 0, 1e10),
      liquidationPrice:
        p.liquidationPrice === null
          ? null
          : number(
              p.liquidationPrice,
              "Reported liquidation price",
              -1e10,
              1e10,
            ),
      fundingPaid: number(p.fundingPaid, "Settled funding", -1e10, 1e10),
      capturedAt: number(p.capturedAt, "Position capture time", 1, 1e14),
    };
  }
  return {
    symbol: input.symbol,
    side: input.side,
    quantity: number(input.quantity, "Position size", 0.000001, 1e8),
    entry: number(input.entry, "Entry price", 0.000001, 1e7),
    collateral: number(input.collateral, "Isolated collateral", 0, 1e10),
    shockPct: number(input.shockPct, "Adverse price move", 0, 50),
    removedPct: number(input.removedPct, "Liquidity removed", 0, 100),
    closePct: number(input.closePct, "Reduction", 1, 100),
    slippageBps: number(input.slippageBps, "Slippage limit", 0, 1000),
    feeBps: number(input.feeBps, "Taker fee", 0, 100),
    maintenancePct: number(
      input.maintenancePct,
      "Maintenance assumption",
      0.1,
      50,
    ),
    targetPct: number(input.targetPct, "Target equity ratio", 1, 100),
    riskMode,
    collateralPolicy,
    fundingHours: number(input.fundingHours ?? 0, "Funding horizon", 0, 24),
    venuePosition,
  };
}

export function validateBook(book) {
  if (!book || !isVenueSymbol(book.symbol))
    throw new Error("Invalid order-book market.");
  if (book.source === "synthetic" && !MARKETS.includes(book.symbol))
    throw new Error("Synthetic fixtures exist only for SOL, BTC and ETH.");
  if (book.source !== "synthetic" && !LIVE_SOURCES.includes(book.source))
    throw new Error("Unknown data source.");
  if (book.venue != null && book.source === "synthetic")
    throw new Error("Venue rules require a live venue snapshot.");
  if (
    book.venue != null &&
    Math.abs(book.timestamp - book.venue.priceTimestamp) > 5000
  )
    throw new Error("Book and mark snapshots are more than 5 seconds apart.");
  const parseLevels = (levels, name) => {
    if (!Array.isArray(levels) || levels.length > 300)
      throw new Error(`Invalid ${name} levels.`);
    return levels.map((level) => ({
      price: number(level?.price, `${name} price`, 0.000001, 1e7),
      size: number(level?.size, `${name} size`, 0, 1e10),
    }));
  };
  const bids = parseLevels(book.bids, "Bid").sort((a, b) => b.price - a.price);
  const asks = parseLevels(book.asks, "Ask").sort((a, b) => a.price - b.price);
  if (!bids.length || !asks.length)
    throw new Error("Both sides of the book are required.");
  if (bids[0].price >= asks[0].price)
    throw new Error("Crossed or locked book; refresh the snapshot.");
  return {
    symbol: book.symbol,
    source: book.source,
    timestamp: number(book.timestamp, "Venue timestamp", 1, 1e14),
    fetchedAt: number(book.fetchedAt, "Fetch timestamp", 1, 1e14),
    ...(Number.isSafeInteger(book.slot) && book.slot > 0 ? { slot: book.slot } : {}),
    bids,
    asks,
    ...(book.venue != null
      ? { venue: validateVenue(book.venue, book.symbol) }
      : {}),
  };
}

export function parsePacificaBook(payload, symbol, now = Date.now()) {
  if (
    !payload?.success ||
    payload.data?.s !== symbol ||
    !Array.isArray(payload.data.l)
  ) {
    throw new Error("Pacifica returned an invalid order-book response.");
  }
  const levels = (items) =>
    items?.map((item) => ({
      price: decimal(item.p, "price"),
      size: decimal(item.a, "size"),
    }));
  const book = validateBook({
    symbol,
    source: "pacifica",
    timestamp: decimal(payload.data.t, "timestamp"),
    fetchedAt: now,
    bids: levels(payload.data.l[0]),
    asks: levels(payload.data.l[1]),
  });
  if (book.timestamp > now + 5000)
    throw new Error(
      "Venue timestamp is ahead of this device. Check your clock.",
    );
  if (now - book.timestamp > MAX_AGE_MS)
    throw new Error("Venue snapshot is older than 30 seconds. Retry refresh.");
  return book;
}

export function isStale(book, now = Date.now()) {
  return (
    LIVE_SOURCES.includes(book.source) &&
    (now - book.timestamp > MAX_AGE_MS ||
      book.timestamp > now + 5000 ||
      (book.venue ? venueIsStale(book.venue, now) : false))
  );
}

export function defaultInput(symbol = "SOL", mid) {
  const price = mid || { SOL: 148.32, BTC: 96000, ETH: 3400 }[symbol];
  if (!(price > 0))
    throw new Error("A live mark is required to start a sample in this market.");
  // Fixture markets keep their documented sample; others start near $50k notional.
  const quantity =
    !mid && { SOL: 1200, BTC: 2, ETH: 50 }[symbol]
      ? { SOL: 1200, BTC: 2, ETH: 50 }[symbol]
      : { SOL: 1200, BTC: 2, ETH: 50 }[symbol] ?? Number((50000 / price).toPrecision(3));
  return {
    symbol,
    side: "long",
    quantity,
    entry: price,
    collateral: (quantity * price) / 8,
    shockPct: 6,
    removedPct: 65,
    closePct: 50,
    slippageBps: 80,
    feeBps: 4,
    maintenancePct: 2.5,
    targetPct: 12,
    riskMode: "scenario",
    fundingHours: 0,
    collateralPolicy: "retain",
    venuePosition: null,
  };
}

export function syntheticBook(symbol = "SOL") {
  const mid = { SOL: 148.32, BTC: 96000, ETH: 3400 }[symbol];
  const sizeScale = { SOL: 1, BTC: 0.002, ETH: 0.04 }[symbol];
  const sizes = [120, 160, 95, 185, 140, 100, 170, 125, 135, 90];
  const levels = (side) =>
    sizes.map((size, i) => ({
      price: mid * (1 + side * (0.0001 + i * 0.00035)),
      size: size * sizeScale,
    }));
  return {
    symbol,
    source: "synthetic",
    timestamp: 1796342400000,
    fetchedAt: 1796342400000,
    bids: levels(-1),
    asks: levels(1),
  };
}

export function walkBook(levels, requested, reference, side, slippageBps) {
  let filled = 0,
    proceeds = 0;
  const fills = [];
  const limit =
    reference * (1 + ((side === "long" ? -1 : 1) * slippageBps) / 10000);
  for (const level of levels) {
    if (
      side === "long"
        ? level.price < limit - 1e-10
        : level.price > limit + 1e-10
    )
      break;
    const size = Math.min(level.size, Math.max(0, requested - filled));
    if (size > 0) {
      filled += size;
      proceeds += size * level.price;
      fills.push({ ...level, filled: size });
    }
    if (filled >= requested * (1 - 1e-12)) break;
  }
  const unfilled = Math.max(0, requested - filled);
  const average = filled ? proceeds / filled : null;
  const totalVisible = levels.reduce((sum, l) => sum + l.size, 0);
  const excludedByLimit = levels.some(
    (l) =>
      l.size > 0 &&
      (side === "long" ? l.price < limit - 1e-10 : l.price > limit + 1e-10),
  );
  return {
    requested,
    filled,
    unfilled,
    complete: unfilled <= requested * 1e-9,
    average,
    proceeds,
    fills,
    limit,
    reason:
      unfilled <= requested * 1e-9
        ? "complete"
        : totalVisible === 0
          ? "no-liquidity"
          : excludedByLimit && totalVisible < requested
            ? "depth-and-limit"
            : excludedByLimit
              ? "price-limit"
              : "visible-depth",
    coveragePct: Math.min(100, (filled / requested) * 100),
    slippageCost:
      average === null
        ? 0
        : Math.max(
            0,
            (side === "long" ? reference - average : average - reference) *
              filled,
          ),
  };
}

export function rehearse(rawInput, rawBook, version = ENGINE_VERSION) {
  if (version === "exitweft/1.0") return rehearseV1(rawInput, rawBook);
  if (version !== ENGINE_VERSION)
    throw new Error("Unsupported rehearsal engine version.");
  const input = validateInput(rawInput),
    book = validateBook(rawBook);
  if (input.symbol !== book.symbol)
    throw new Error("Position and order-book markets do not match.");
  if (book.venue) return rehearseVenue(input, book);
  if (input.riskMode === "venue" || input.fundingHours > 0)
    throw new Error(
      "Refresh complete venue data before using venue rules or projected funding.",
    );
  const sign = input.side === "long" ? 1 : -1;
  const mid = (book.bids[0].price + book.asks[0].price) / 2;
  const factor = 1 - (sign * input.shockPct) / 100;
  const stressMark = mid * factor;
  const levels = (input.side === "long" ? book.bids : book.asks).map((l) => ({
    price: l.price * factor,
    size: l.size * (1 - input.removedPct / 100),
  }));
  const requested = (input.quantity * input.closePct) / 100;
  const exit = walkBook(
    levels,
    requested,
    stressMark,
    input.side,
    input.slippageBps,
  );
  const originalLevels = (input.side === "long" ? book.bids : book.asks).map(
    (l) => ({ price: l.price * factor, size: l.size }),
  );
  const capacityWithinLimit = originalLevels.reduce(
    (sum, l) =>
      sum +
      ((
        input.side === "long"
          ? l.price >= exit.limit - 1e-10
          : l.price <= exit.limit + 1e-10
      )
        ? l.size
        : 0),
    0,
  );
  const liquidityCliffPct =
    capacityWithinLimit >= requested
      ? (1 - requested / capacityWithinLimit) * 100
      : null;
  const equityBefore =
    input.collateral + sign * input.quantity * (stressMark - input.entry);
  const fees = (exit.proceeds * input.feeBps) / 10000;
  const equityAfter = equityBefore - exit.slippageCost - fees;
  const remaining = Math.max(0, input.quantity - exit.filled);
  const remainingNotional = remaining * stressMark;
  const maintenance = (remainingNotional * input.maintenancePct) / 100;
  const initialMaintenance =
    (input.quantity * stressMark * input.maintenancePct) / 100;
  const breachedBefore = equityBefore <= initialMaintenance;
  const buffer = equityAfter - maintenance;
  const equityRatio =
    remaining > input.quantity * 1e-12
      ? (equityAfter / remainingNotional) * 100
      : null;
  const topUp = Math.max(
    0,
    (remainingNotional * input.targetPct) / 100 - equityAfter,
  );
  return {
    mid,
    stressMark,
    levels,
    exit,
    capacityWithinLimit,
    liquidityCliffPct,
    equityBefore,
    equityAfter,
    fees,
    remaining,
    remainingNotional,
    maintenance,
    initialMaintenance,
    breachedBefore,
    buffer,
    equityRatio,
    topUp,
    status:
      breachedBefore || equityAfter < 0 || (remaining > 0 && buffer <= 0)
        ? "breached"
        : !exit.complete
          ? "partial"
          : "fillable",
  };
}

export function compareReductions(input, book, version = ENGINE_VERSION) {
  return [25, 50, 75, 100].map((closePct) => ({
    closePct,
    result: rehearse({ ...input, closePct }, book, version),
  }));
}

export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(",")}}`;
}

async function digest(value) {
  const hash = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical(value)),
  );
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function createReceipt(
  input,
  book,
  now = Date.now(),
  historical = false,
) {
  const checkedBook = validateBook(book),
    checkedInput = validateInput(input);
  if (!historical && isStale(checkedBook, now))
    throw new Error(
      "Refresh the stale snapshot before saving a new rehearsal.",
    );
  rehearse(checkedInput, checkedBook);
  const payload = {
    engine: ENGINE_VERSION,
    createdAt: now,
    input: checkedInput,
    book: checkedBook,
  };
  return { payload, sha256: await digest(payload) };
}

export async function verifyReceipt(receipt) {
  if (
    !receipt ||
    ![ENGINE_VERSION, "exitweft/1.0"].includes(receipt.payload?.engine)
  )
    throw new Error("Unsupported rehearsal engine version.");
  if (
    typeof receipt.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(receipt.sha256)
  )
    throw new Error("Invalid receipt hash.");
  if (canonical(receipt).length > 100_000)
    throw new Error("Receipt is too large.");
  if ((await digest(receipt.payload)) !== receipt.sha256)
    throw new Error("Integrity mismatch. This rehearsal was changed.");
  const { payload } = receipt;
  number(payload.createdAt, "Receipt time", 1, 1e14);
  const legacy = payload.engine === "exitweft/1.0";
  const input = legacy
      ? validateInputV1(payload.input)
      : validateInput(payload.input),
    book = legacy ? validateBookV1(payload.book) : validateBook(payload.book);
  const result = legacy ? rehearseV1(input, book) : rehearse(input, book);
  return {
    input: legacy ? validateInput(input) : input,
    book,
    result,
    sha256: receipt.sha256,
    engine: payload.engine,
  };
}

export function parseIsolatedPositions(payload) {
  if (!payload?.success || !Array.isArray(payload.data))
    throw new Error("Invalid position response.");
  return payload.data
    .filter((p) => p.isolated === true && isVenueSymbol(p.symbol))
    .map((p) => {
      if (!["bid", "ask"].includes(p.side))
        throw new Error("Unsupported position side.");
      const funding = decimal(p.funding, "funding");
      if (!Number.isFinite(funding) || Math.abs(funding) > 1e10)
        throw new Error("Invalid accrued funding.");
      return {
        symbol: p.symbol,
        side: p.side === "bid" ? "long" : "short",
        quantity: number(
          decimal(p.amount, "position size"),
          "Imported size",
          0.000001,
          1e8,
        ),
        entry: number(
          decimal(p.entry_price, "entry price"),
          "Imported entry",
          0.000001,
          1e7,
        ),
        collateral: number(
          decimal(p.margin, "allocated margin"),
          "Imported margin",
          0,
          1e10,
        ),
        funding,
        liquidationPrice:
          p.liquidation_price == null
            ? null
            : finiteDecimal(
                p.liquidation_price,
                "reported liquidation price",
                -1e10,
                1e10,
              ),
        capturedAt: Date.now(),
      };
    });
}
