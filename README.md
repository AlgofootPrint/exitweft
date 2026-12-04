# Exitweft

**Rehearse the exit.** A read-only stress desk for isolated perpetual positions on Pacifica, a Solana trading venue.

A liquidation-price estimate does not tell you how much of your exit fits in the order book. Exitweft moves price against a position, removes visible liquidity, walks the remaining levels, and shows what remains exposed. Compare reductions and keep a replayable record of the inputs.

![Synthetic exit rehearsal showing the original and retained order-book depth, with 77% coverage of the requested exit.](submission/screenshots/liquidity-proof.png)

Watch the local [90-second captioned walkthrough](submission/walkthrough.webm).

## Run

Requires Node.js 22.12+ or 24+ and npm. No API key, wallet or funded account is required.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For a production build:

```sh
npm test
npm run build
npm run preview
```

## Try the proof

1. Open the default **synthetic SOL fixture**: 1,200 SOL long, $148.32 entry, $22,248 allocated collateral, 50% reduction and a 6% adverse price move.
2. Set **Liquidity removed** to **0%**. The requested 600 SOL exit fits in the visible book.
3. Set it to **65%**. Only **462 SOL** fills: **77% coverage**, with **138 SOL** of the requested exit unfilled and **738 SOL** of the original position remaining.
4. Compare 50%, 75% and full-close requests. They encounter the same depth ceiling. Adding collateral changes equity, but cannot create liquidity.
5. Save or export a rehearsal, then import it to verify the hash and recompute. Change a field in the JSON without recomputing the hash to see rejection.

These are deterministic fixture results, not current market prices or executed trades.

## What works

- SOL, BTC and ETH long/short scenarios, with explicit position and risk assumptions.
- Real public Pacifica order-book snapshots; stale data cannot create new reports after 30 seconds.
- Read public supported **isolated** positions by a validated Solana address. Cross-margin and unsupported markets are excluded. Imported collateral needs review; funding is not separately applied.
- Partial fills constrained by visible levels and slippage limit; fees charged only on filled notional.
- Reduction comparisons based on actual modeled fills, residual exposure and an assumed equity-ratio target.
- Up to eight browser-local rehearsals, JSON export, SHA-256 integrity verification and versioned replay.
- Responsive mobile view, keyboard controls, native dialogs and reduced-motion support.

The live button uses Pacifica’s [documented public order-book API](https://pacifica.gitbook.io/docs/api-documentation/api/rest-api/markets/get-orderbook). Position import uses the [public positions endpoint](https://pacifica.gitbook.io/docs/api-documentation/api/rest-api/account/get-positions). Venue availability, CORS and rate limits can affect refresh. Failures retain the previous clearly labeled snapshot.

## Model boundaries

This is a **scenario model**, not Pacifica’s liquidation engine or an execution guarantee. The reference price is the visible book midpoint, not an oracle. It assumes one linear perpetual, initial USD collateral, a uniform depth haircut, proportional price shift, fixed maintenance assumption, no replenishment and no market reaction. It omits cross-margin, funding accrual, liquidation fees, latency, tick/lot restrictions and risk tiers. If equity breaches the model maintenance threshold before the exit, an orderly exit cannot be assumed.

A receipt proves that its payload matches its hash. It does **not** authenticate the venue, establish when an author actually obtained the data, or prove the scenario is likely. Anyone can author a new payload and hash. Historical replay is labeled and cannot become a new quote without refreshing data.

## Tests

```sh
npm test
npm run build
npx playwright install chromium
npm run dev
# In a second terminal:
npm run test:browser
node tests/live.mjs
```

Browser tests use controlled network responses for error/schema/empty states. `tests/live.mjs` makes an actual, unmodified venue request and reports failure honestly. Browser evidence defaults to ignored `test-results/`; override `EVIDENCE_DIR` if needed. Restricted Windows hosts can launch Chromium as a local helper and set `CDP_URL` to its loopback debugging endpoint. No browser installation is needed when a compatible cached browser already exists.

## Architecture and privacy

React + Vite; pure deterministic calculation in `src/engine.js`; public-data adapter in `src/api.js`. No backend, custody, transaction signing, tracking or secrets. Only a manually entered public address is sent to Pacifica during import. Rehearsals stay in local storage until exported; exported JSON includes position inputs and depth, so review it before sharing.

See [MODEL.md](docs/MODEL.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [demo script](submission/DEMO.md) and [submission draft](submission/PROJECT.md).

Built as a new hackathon project. No pre-existing application was extended. React, Vite, Playwright and audit tooling are third-party open-source components; original app source and SVG identity are created for this project. Font licenses and dependency acknowledgments are in [THIRD_PARTY.md](THIRD_PARTY.md). No user traction, production execution, onchain program deployment or verified profitability is claimed.
