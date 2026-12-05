// Read-only Solana RPC checks for a public address. No keys, no signing.
// Used to verify onchain whether a wallet could add collateral (USDC) and pay
// transaction fees (SOL) instead of exiting into a thin book.
//
// Browser-callable public RPCs block "indexed" queries (getTokenAccountsByOwner,
// getTokenAccountBalance), so the wallet's USDC associated token account (ATA)
// is derived locally and read with plain getAccountInfo.
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { validatePublicAddress } from "./engine.js";

// Tried in order. api.mainnet-beta returns 403 to requests carrying a browser
// Origin header, so it is only a fallback (it still works outside browsers).
export const SOLANA_RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
export const SOLANA_RPC = SOLANA_RPCS[0];
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const LAMPORTS_PER_SOL = 1_000_000_000;

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58Decode(text) {
  let n = 0n;
  for (const char of text) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) throw new Error("Invalid base58 character.");
    n = n * 58n + BigInt(digit);
  }
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 255n));
    n >>= 8n;
  }
  for (const char of text) {
    if (char !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}
export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) + BigInt(b);
  let text = "";
  while (n > 0n) {
    text = ALPHABET[Number(n % 58n)] + text;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    text = "1" + text;
  }
  return text;
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
function isOnCurve(bytes) {
  try {
    ed25519.Point.fromHex(toHex(bytes));
    return true;
  } catch {
    return false;
  }
}

// Standard program-derived address search (bump 255 → 0, first off-curve hash).
function findProgramAddress(seeds, programId) {
  const marker = new TextEncoder().encode("ProgramDerivedAddress");
  for (let bump = 255; bump >= 0; bump--) {
    const hash = sha256(
      Uint8Array.from([...seeds.flatMap((seed) => [...seed]), bump, ...programId, ...marker]),
    );
    if (!isOnCurve(hash)) return base58Encode(hash);
  }
  throw new Error("No program address found.");
}

export function usdcTokenAccount(owner) {
  validatePublicAddress(owner);
  return findProgramAddress(
    [base58Decode(owner), base58Decode(TOKEN_PROGRAM), base58Decode(USDC_MINT)],
    base58Decode(ATA_PROGRAM),
  );
}

async function rpcAt(endpoint, method, params, signal) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: signal || AbortSignal.timeout(12_000),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    throw new Error(
      error?.name === "TimeoutError"
        ? "Solana RPC did not respond within 12 seconds."
        : "Solana RPC could not be reached.",
    );
  }
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? "Solana public RPC rate limit. Wait a moment and retry."
        : `Solana RPC is unavailable (${response.status}).`,
    );
  const body = await response.json().catch(() => null);
  if (!body || body.error || body.result === undefined)
    throw new Error("Solana RPC returned an unreadable response.");
  return body.result;
}

async function rpc(method, params, signal) {
  let lastError;
  for (const endpoint of SOLANA_RPCS) {
    try {
      return await rpcAt(endpoint, method, params, signal);
    } catch (error) {
      lastError = error;
      if (signal?.aborted) break;
    }
  }
  throw lastError;
}

// balance: getBalance result. usdcAccount: getAccountInfo(jsonParsed) result for
// the derived USDC ATA (value null means the wallet has no USDC account).
export function parseWalletReadiness(balance, usdcAccount, owner) {
  const lamports = balance?.value;
  const slot = balance?.context?.slot;
  if (!Number.isFinite(lamports) || lamports < 0 || !Number.isSafeInteger(slot))
    throw new Error("Solana balance response is invalid.");
  if (!usdcAccount || typeof usdcAccount !== "object" || !("value" in usdcAccount))
    throw new Error("Solana token account response is invalid.");
  let usdc = 0;
  if (usdcAccount.value !== null) {
    const info = usdcAccount.value?.data?.parsed?.info;
    const amount = info?.tokenAmount;
    if (info?.mint !== USDC_MINT || (owner && info?.owner !== owner))
      throw new Error("The derived account is not this wallet's USDC account.");
    const decimals = Number(amount?.decimals);
    if (
      typeof amount?.amount !== "string" ||
      !/^\d+$/.test(amount.amount) ||
      !Number.isInteger(decimals) ||
      decimals > 12
    )
      throw new Error("Solana token account response is invalid.");
    usdc = Number(amount.amount) / 10 ** decimals;
  }
  return {
    sol: lamports / LAMPORTS_PER_SOL,
    usdc,
    slot: Math.max(slot, Number(usdcAccount?.context?.slot) || 0),
  };
}

export async function fetchWalletReadiness(address, signal) {
  validatePublicAddress(address);
  const ata = usdcTokenAccount(address);
  const [balance, usdcAccount] = await Promise.all([
    rpc("getBalance", [address, { commitment: "confirmed" }], signal),
    rpc("getAccountInfo", [ata, { encoding: "jsonParsed", commitment: "confirmed" }], signal),
  ]);
  return {
    ...parseWalletReadiness(balance, usdcAccount, address),
    address,
    usdcAccount: ata,
    checkedAt: Date.now(),
  };
}
