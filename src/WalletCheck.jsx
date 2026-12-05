import React, { useEffect, useRef, useState } from "react";
import { fetchWalletReadiness } from "./solana.js";

const usd = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);
const sol = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(n);
const FEE_FLOOR_SOL = 0.005;

// Onchain (Solana RPC) check of whether a wallet could add collateral instead of
// exiting into a thin book, and pay the transaction fees to do it.
export function WalletCheck({ address: importedAddress, topUp, trimLabel }) {
  const [address, setAddress] = useState(importedAddress || "");
  const [state, setState] = useState({ status: "idle" });
  const requestRef = useRef(0);

  async function check(target = address) {
    const id = ++requestRef.current;
    setState({ status: "loading" });
    try {
      const data = await fetchWalletReadiness(target.trim());
      if (id === requestRef.current) setState({ status: "ready", data });
    } catch (error) {
      if (id === requestRef.current) setState({ status: "error", message: error.message });
    }
  }

  useEffect(() => {
    if (importedAddress) {
      setAddress(importedAddress);
      check(importedAddress);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importedAddress]);

  const d = state.data;
  const covers = d && topUp > 0 ? d.usdc + 1e-9 >= topUp : null;
  const feeOk = d ? d.sol >= FEE_FLOOR_SOL : null;

  return (
    <section id="wallet-check" className="jump-target wallet-check mt-4 rounded-xl border border-line bg-sunken p-4" aria-labelledby="wallet-check-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="wallet-check-title" className="text-sm font-semibold">
          Add collateral instead of exiting?
        </h3>
        <span className="font-mono text-[11px] text-faint">Onchain · Solana RPC · read-only</span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        When the book is thin, topping up margin can beat selling into it. This reads a wallet&rsquo;s
        USDC and SOL directly from Solana mainnet to see whether that is possible.
      </p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">Solana wallet address to check onchain</span>
          <input
            className="wallet-address control font-mono text-[13px]"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Public Solana address"
            autoComplete="off"
            spellCheck="false"
            required
          />
        </label>
        <button
          className="button inline-flex h-10 items-center rounded-lg border border-line-strong bg-raised px-3.5 text-sm font-medium text-fg hover:bg-[#1a1e23] disabled:opacity-45"
          disabled={state.status === "loading"}
        >
          {state.status === "loading" ? "Reading chain…" : "Check onchain"}
        </button>
      </form>

      {state.status === "error" && (
        <p role="alert" className="mt-3 text-xs text-[#ffc4bc]">
          {state.message}
        </p>
      )}

      {d && (
        <div className="wallet-result mt-3 grid gap-2" aria-live="polite">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line">
            <div className="bg-panel p-3">
              <div className="text-xs text-faint">USDC in wallet</div>
              <div className="mt-0.5 font-mono text-sm">{usd(d.usdc)}</div>
            </div>
            <div className="bg-panel p-3">
              <div className="text-xs text-faint">SOL for fees</div>
              <div className={`mt-0.5 font-mono text-sm ${feeOk ? "" : "text-amber"}`}>{sol(d.sol)} SOL</div>
            </div>
          </div>
          <p className="text-sm">
            {topUp > 0 ? (
              covers ? (
                <span className="text-signal">
                  Covers the {usd(topUp)} extra collateral for {trimLabel}.
                </span>
              ) : (
                <span className="text-amber">
                  {usd(topUp - d.usdc)} short of the {usd(topUp)} extra collateral for {trimLabel}.
                </span>
              )
            ) : (
              <span className="text-muted">
                {trimLabel} needs no extra collateral in this model; {usd(d.usdc)} USDC is available as a further buffer.
              </span>
            )}
            {!feeOk && <span className="text-amber"> Under {FEE_FLOOR_SOL} SOL may not cover transaction fees.</span>}
          </p>
          <p className="font-mono text-[11px] text-faint">
            Confirmed at slot {d.slot.toLocaleString("en-US")} · {new Date(d.checkedAt).toLocaleTimeString()} ·
            wallet balances only, not the Pacifica account
          </p>
        </div>
      )}
      <p className="mt-2 text-[11px] text-faint">The address is sent to Solana&rsquo;s public RPC. Nothing is signed.</p>
    </section>
  );
}
