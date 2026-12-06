# Exitweft

**Rehearse the exit.** A read-only stress desk for isolated perpetual positions on Pacifica, a Solana trading venue.

**Try it live: [exitweft.vercel.app](https://exitweft.vercel.app)** · Source: [github.com/AlgofootPrint/exitweft](https://github.com/AlgofootPrint/exitweft). Read-only: no wallet connection, nothing is signed.

A price does not show how much of an exit fits in the book. Exitweft shocks price and visible depth, applies order-size constraints, and compares remaining exposure and collateral scenarios. An imported position also gets a baseline check against the liquidation price reported by the venue.

![Exitweft rehearsal on the labeled synthetic fixture: 77% stressed exit coverage, verdict and order-book walk.](submission/screenshots/liquidity-proof.png)

## Run

Requires Node.js 22.12+ or 24+ and npm. No API key, wallet signature or funded account is needed.

```sh
npm ci
npm run dev
```

Open Vite's printed local URL. Build and preview:

```sh
npm test
npm run build
npm run preview
```

## Try the product

- The default synthetic SOL fixture requests a 600 SOL reduction. At 0% depth removal it fits; at 65%, 462 SOL fills and 138 SOL of that request remains unfilled. These are illustrative fixture values, not live prices or trades.
- Choose a **Venue**: **Pacifica** or **Phoenix**. Phoenix runs its order book onchain on Solana; each Phoenix snapshot shows its Solana slot, and the app reads the market account directly from Solana: the owner must be the Phoenix program (pinned in the code), and the decoded header's market, lot size and taker fee must match the rules the rehearsal uses.
- Pick **any perpetual on that venue** from the Market list (loaded live from Pacifica; SOL, BTC and ETH also have offline fixtures). Long-tail books such as memecoins and tokenized stocks are where exit depth matters most.
- Choose **Import public position**, read a public Solana address and select an isolated position in any market. Cross-margin positions are excluded.
- Open **Inspect venue check** for the captured reported liquidation price, recomputed formula, live mark and actual public-account taker fee. Matching is a numerical capture-time check, not source authentication or a forecast. Use **Reload imported position** to reread position data; a market refresh alone preserves the position inputs.
- Adjust price, depth and reduction. Live calculations use the mark for risk, the midpoint for execution, published maintenance and decimal tick/lot rounding. Small rounding remainders stay exposed rather than becoming fictional fills.
- Under **Trim options**, read the **largest single order that fully fills** within your limit and the published order rules, and how many orders a full close needs; **Rehearse this slice** applies it. Closes above the venue's per-order maximum say so explicitly.
- Read the **breaking point** under the verdict: the adverse move (and approximate price) at which the model margin breaks.
- Use **Add collateral instead of exiting?** to read a wallet's USDC and SOL directly from Solana mainnet (public RPC, confirmed slot, read-only) and see whether it covers the extra collateral a trim needs.
- Click **Play depth pull** to see the signature interaction: the live book is not altered; a clearly labeled hypothetical removes liquidity in stages and updates the modeled fill and residual. Reduced-motion settings are respected.
- In **Exit guard**, opt in to **Watch live** for a Pacifica order-book stream. It also warns when the live price comes within 2% of your breaking point, and **Notify me** sends browser notifications while the tab is in the background. Exit capacity inside the selected slippage boundary is sampled locally every five seconds for up to 30 minutes. The page flags stale data, capacity below the planned close and a 20% deterioration against a recent sample. Exported reports carry captured books and can be integrity-checked and recomputed. Monitoring only runs while this page is open; a digest is not venue authentication and visible depth does not guarantee execution.
- Inspect future funding and the two explicit equity-allocation scenarios. Post-close collateral release is not verified by the public baseline check. Select retained or proportional net-equity allocation and compare the effect.
- Inspect the published order bounds. A copyable unsigned IOC draft contains planning fields only, with no account, signature or submission request. It is hypothetical intent, including any partial-fill outcome; other venue rules can still prevent acceptance or execution.
- Save locally or export JSON, then import it to verify integrity and recompute. Version 2 receipts include the venue data and assumptions. Version 1 receipts retain their pinned original model and remain historical replays.

## Browser extension (Chrome side panel)

Exitweft also runs as a Chrome side panel beside Phoenix or Pacifica. It follows your tab: open a market such as `phoenix.trade/markets/SOL` and the panel opens a live rehearsal for that venue and market. It reads only the tab's address, never page content, and it signs nothing.

Install (developer mode, until it is listed in the Chrome Web Store):
1. Download [exitweft-extension.zip](https://exitweft.vercel.app/exitweft-extension.zip) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.
4. Pin Exitweft, then click its icon on a Phoenix or Pacifica market page.

Build it yourself with `npm run build:extension` (outputs `extension-build/` and `public/exitweft-extension.zip`). `npm run test:extension` loads it in Chromium and checks the panel, the onchain verification and tab following.

## Data and model

Market refresh validates the public book, market specifications and mark/funding prices together. Imported accounts also supply their actual taker fee. A missing required response cannot become a partially upgraded snapshot. Live data expires after 30 seconds for new reports/drafts, and book/mark timestamps must be within 5 seconds. Requests omit credentials and bypass browser cache.

Risk uses Pacifica's documented maintenance ratio derived from market maximum leverage. Settled funding is already reflected in imported isolated margin and is not deducted again. Future funding uses a user-selected whole number of hourly payments with the current next-hour estimate and stressed mark held constant; it is a scenario, not a funding forecast.

Visible liquidity receives a uniform haircut with no replenishment. Hypothetical prices round conservatively to ticks; quantities round down to lots. USD bounds are checked conservatively using both mark and limit notional. A reduce-only minimum-size exception has not been verified, so subminimum intents do not assume fills. A pre- or post-exit model maintenance breach overrides a partial-fill label and blocks draft copying.

The tool does not reproduce the complete venue risk engine, simulate liquidation execution, model cross-margin, account for latency or certify fills. It makes no profitability or account-safety claim. A receipt authenticates neither the venue nor the author; its hash only detects changes relative to that digest.

See [model specification](docs/MODEL.md), [architecture](docs/ARCHITECTURE.md), [demo](submission/DEMO.md) and [submission draft](submission/PROJECT.md).

Primary data documentation: [market specifications](https://docs.pacifica.fi/api-documentation/api/rest-api/markets/get-market-info), [prices](https://docs.pacifica.fi/api-documentation/api/rest-api/markets/get-prices), [account fees](https://docs.pacifica.fi/api-documentation/api/rest-api/account/get-account-info), [positions](https://docs.pacifica.fi/api-documentation/api/rest-api/account/get-positions), [isolated liquidation](https://docs.pacifica.fi/trading-on-pacifica/liquidations).

## Verify

```sh
npm test
npm run build
npx playwright install chromium
npm run dev
# In another terminal:
npm run test:browser
npm run test:venue-browser
npm run test:capacity-browser
npm run test:accessibility
npm run test:live
npm run check:release
```

`test:capacity-browser` intentionally connects to Pacifica's public REST and WebSocket endpoints; it is an integration check and needs network access. Other browser checks use controlled responses for edge cases.

Browser workflows use disclosed controlled responses for failure and edge cases. The live test makes actual unmodified public requests and reports failures honestly. Evidence defaults to ignored `test-results/`; override `EVIDENCE_DIR` as needed. Compatible existing browsers can be used through loopback `CDP_URL` on restricted hosts.

No backend, custody, transaction signing, tracking or runtime secrets. Market data comes from Pacifica's and Phoenix's public APIs; account queries go to Pacifica; the optional onchain collateral check sends the address you enter to a public Solana RPC (solana-rpc.publicnode.com, with api.mainnet-beta.solana.com as fallback). Account addresses are not included in rehearsal exports; position inputs and snapshots are, so inspect files before sharing. Up to 8 rehearsals remain in browser-local storage until deleted.

This is a new hackathon application. Original code and identity were built for this project; licensed dependencies and fonts are acknowledged in [THIRD_PARTY.md](THIRD_PARTY.md). No user traction, custom onchain deployment, executed trade or verified profitability is claimed.
