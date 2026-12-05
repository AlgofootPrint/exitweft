import {
  parsePacificaBook,
  parseIsolatedPositions,
  validatePublicAddress,
  isVenueSymbol,
} from "./engine.js";
import {
  parseMarketInfo,
  parsePrices,
  parseAccountFee,
  assertVenueFresh,
} from "./venue.js";

async function getJson(path, signal) {
  let response;
  try {
    response = await fetch(`https://api.pacifica.fi/api/v1/${path}`, {
    signal: signal || AbortSignal.timeout(12_000),
    headers: { Accept: "application/json" },
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    });
  } catch (error) {
    throw new Error(
      error?.name === "TimeoutError"
        ? "Pacifica did not respond within 12 seconds."
        : error?.name === "AbortError"
          ? "The Pacifica request was cancelled."
          : "Pacifica could not be reached. Check your connection.",
    );
  }
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? "Pacifica rate limit. Wait a moment and retry."
        : `Pacifica is unavailable (${response.status}).`,
    );
  try {
    return await response.json();
  } catch (error) {
    throw new Error(
      error?.name === "TimeoutError"
        ? "Pacifica did not respond within 12 seconds."
        : error?.name === "AbortError"
          ? "The Pacifica request was cancelled."
          : "Pacifica returned an unreadable response.",
    );
  }
}

// Live list of Pacifica perpetual markets (public, no account needed).
export async function fetchMarkets(signal) {
  const raw = await getJson("info", signal);
  if (!raw?.success || !Array.isArray(raw.data))
    throw new Error("Pacifica market list is unavailable.");
  return raw.data
    .filter((m) => m?.instrument_type === "perpetual" && isVenueSymbol(m.symbol))
    .map((m) => m.symbol);
}

export async function fetchBook(symbol, signal, account) {
  if (account) validatePublicAddress(account);
  const [rawBook, rawInfo, rawPrices, rawFee] = await Promise.all([
    getJson(`book?symbol=${encodeURIComponent(symbol)}`, signal),
    getJson("info", signal),
    getJson("info/prices", signal),
    account
      ? getJson(`account?account=${encodeURIComponent(account)}`, signal)
      : Promise.resolve(null),
  ]);
  const now = Date.now();
  const book = parsePacificaBook(rawBook, symbol, now);
  book.venue = {
    symbol,
    ...parseMarketInfo(rawInfo, symbol),
    ...parsePrices(rawPrices, symbol),
    fetchedAt: now,
    ...(rawFee
      ? parseAccountFee(rawFee, now)
      : { feeBps: 4, feeSource: "standard", feeTimestamp: now }),
  };
  assertVenueFresh(book, now);
  return book;
}

export async function fetchPositions(address) {
  validatePublicAddress(address);
  const [positions, fee] = await Promise.all([
    getJson(`positions?account=${encodeURIComponent(address)}`),
    getJson(`account?account=${encodeURIComponent(address)}`),
  ]);
  const profile = parseAccountFee(fee);
  return parseIsolatedPositions(positions).map((p) => ({
    ...p,
    accountFeeBps: profile.feeBps,
  }));
}
