import {
  parsePacificaBook,
  parseIsolatedPositions,
  validatePublicAddress,
} from "./engine.js";

async function getJson(path, signal) {
  const response = await fetch(`https://api.pacifica.fi/api/v1/${path}`, {
    signal: signal || AbortSignal.timeout(12_000),
    headers: { Accept: "application/json" },
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? "Pacifica rate limit. Wait a moment and retry."
        : `Pacifica is unavailable (${response.status}).`,
    );
  return response.json();
}

export async function fetchBook(symbol, signal) {
  return parsePacificaBook(
    await getJson(`book?symbol=${encodeURIComponent(symbol)}`, signal),
    symbol,
  );
}

export async function fetchPositions(address) {
  validatePublicAddress(address);
  return parseIsolatedPositions(
    await getJson(`positions?account=${encodeURIComponent(address)}`),
  );
}
