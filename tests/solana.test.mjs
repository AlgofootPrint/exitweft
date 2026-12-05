import test from "node:test";
import assert from "node:assert/strict";
import { base58Decode, base58Encode, parseWalletReadiness, USDC_MINT, usdcTokenAccount } from "../src/solana.js";

const OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const usdcAccount = (amount, owner = OWNER, mint = USDC_MINT) => ({
  context: { slot: 101 },
  value: { data: { parsed: { info: { mint, owner, tokenAmount: { amount, decimals: 6 } } } } },
});

test("USDC associated token account derivation matches the mainnet account", () => {
  // Verified against mainnet getAccountInfo: owner OWNER, mint USDC.
  assert.equal(usdcTokenAccount(OWNER), "FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B");
  const bytes = base58Decode(OWNER);
  assert.equal(bytes.length, 32);
  assert.equal(base58Encode(bytes), OWNER);
});

test("onchain wallet readiness reads SOL and the wallet's USDC account", () => {
  const r = parseWalletReadiness({ context: { slot: 100 }, value: 2_500_000_000 }, usdcAccount("1500250"), OWNER);
  assert.equal(r.sol, 2.5);
  assert.equal(r.usdc, 1.50025);
  assert.equal(r.slot, 101);
  const none = parseWalletReadiness({ context: { slot: 5 }, value: 0 }, { context: { slot: 5 }, value: null }, OWNER);
  assert.equal(none.usdc, 0);
});

test("whale-sized lamport balances above 2^53 are accepted", () => {
  const r = parseWalletReadiness({ context: { slot: 1 }, value: 9_300_003_432_458_004 }, { context: { slot: 1 }, value: null }, OWNER);
  assert.ok(r.sol > 9_300_000);
});

test("malformed or mismatched RPC payloads fail closed", () => {
  const ok = { context: { slot: 1 }, value: 5 };
  assert.throws(() => parseWalletReadiness({ context: { slot: 1 }, value: -1 }, { value: null }, OWNER));
  assert.throws(() => parseWalletReadiness({ value: 5 }, { value: null }, OWNER));
  assert.throws(() => parseWalletReadiness(ok, null, OWNER));
  assert.throws(() => parseWalletReadiness(ok, usdcAccount("10", "SomeoneElse1111111111111111111111"), OWNER), /not this wallet/);
  assert.throws(() => parseWalletReadiness(ok, usdcAccount("10", OWNER, "OtherMint"), OWNER), /not this wallet/);
  assert.throws(() => parseWalletReadiness(ok, usdcAccount("1e9"), OWNER));
});
