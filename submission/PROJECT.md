# Exitweft

Tagline: Rehearse your perp exit before liquidity leaves.

Live: https://exitweft.vercel.app · Source: https://github.com/AlgofootPrint/exitweft

## The problem and who has it

On Solana perp venues, the price on screen is not the price you get when you exit size. Most listed markets are long-tail books (memecoins, tokenized stocks, FX, commodities), where a handful of visible levels decide how much of a position can actually close. A trader usually discovers this only while exiting, during a sell-off, when the book has thinned.

Exitweft is for **traders holding isolated perp positions on Pacifica or Phoenix**, two Solana order-book venues. It answers three questions before they need the answer:

1. **How much of my exit fills** within my slippage limit if price moves against me and part of the book disappears?
2. **What is the largest single order that fully fills**, and how many orders would a full close need?
3. **How far can price move before my margin breaks**, and does my wallet hold enough USDC to add collateral instead of selling into a thin book?

Measured on live public data on 5 Dec 2026, for hypothetical positions (not user positions):
- A **$50k FARTCOIN long** filled about 44% within 80 bps under a −6% move with 65% of visible depth removed. The largest fully-filling single order was 21% of the position (about 5 orders).
- A **50,000 SOL long** was above Pacifica's $1M per-order maximum. One $970k slice filled 7.6%; the largest fully-filling order was 4% (about 25 orders).

## What it does, end to end

- **Two Solana venues, about 195 markets.** Pacifica (80 perps, live data; SOL/BTC/ETH also have labeled offline fixtures) and **Phoenix** (115 perps), whose order book runs **onchain on Solana**. Switch venue in one click.
- **Import a public isolated position by Solana address** (no wallet connection), or enter one.
- **Stress price and liquidity together.** The rehearsal walks the remaining visible bid/ask levels and reports the fill, average price, unfilled size, slippage and fees.
- **Largest single order that fully fills,** found by searching the same engine against the published order-size rules. A one-click "Rehearse this slice" applies it. Closes above the venue's per-order maximum say how many orders they need.
- **Breaking point:** the adverse move, and approximate price, at which the model margin breaks for this position.
- **Exit guard (live):** an opt-in Pacifica book WebSocket monitor. It records local history and alerts when visible capacity falls below the planned close, deteriorates quickly, or price comes within 2% of the breaking point. Optional browser notifications work while the tab is in the background.
- **Onchain collateral check (Solana RPC, read-only):** derives the wallet’s USDC associated token account locally and reads it, with SOL, directly from Solana mainnet (verified mint and owner), at a confirmed slot. It shows whether the wallet could cover the extra collateral a trim needs, and pay transaction fees.
- **Venue check:** recomputes the isolated liquidation price against the reported value, applies tick/lot rounding and published order bounds, and produces an unsigned IOC planning draft (never sent).
- **Save, export and replay:** versioned receipts with SHA-256 integrity. Replays recompute with the pinned engine version.
- **A plain-language glossary** for every term.
- **Compare venues:** the same position rehearsed on Pacifica's and Phoenix's live books side by side, with the better fit marked.
- **Shareable rehearsal links** that reopen a venue, market and scenario on live data. The scenario sits in the URL fragment, which is never sent to a server, and no address is included.
- **Chrome side-panel extension** that follows your Phoenix or Pacifica tab and opens a live rehearsal for that market. It reads only the tab address and signs nothing. Downloadable from the site; Chrome Web Store listing pending.
- **A sticky jump bar** goes straight to the verdict, stress controls, order book, largest slice, Exit guard, collateral check and venue check.

Nothing is signed or submitted. Fixtures, controlled test responses and live public data are labelled distinctly.

## Why it belongs on Solana

- **Phoenix's order book is onchain.** Exitweft rehearses exits against Phoenix's live book, and every snapshot carries the Solana slot it was read at. The app reads the market account straight from Solana: its owner must be the Phoenix Perpetuals program, pinned in the code, and Exitweft decodes the account header (market, lot size, tick size, taker and maker fee) and checks it against the rules the rehearsal uses. So the fee and lot rules in every Phoenix rehearsal are confirmed from chain state, not just from Phoenix's API. Phoenix publishes no layout; we mapped it and checked it against all 115 live markets, which also surfaced and fixed a bug on 100-token-lot markets (kBONK, PUMP). The book levels themselves still come from Phoenix's slot-stamped API, because the book also draws on a separate spline account whose layout Phoenix does not publish.
- **Pacifica** matches orders off-chain and settles deposits and withdrawals through an audited Solana program. Its books, rules and positions come from Pacifica's public API; positions are looked up by Solana address.
- **The chain itself, through Solana RPC**, to verify the wallet's actual USDC and SOL at a confirmed slot. That decides whether adding collateral onchain is a real alternative to exiting into a thin book, and whether the wallet can pay the fees to do it.

For Pacifica, books and matching remain venue-reported data and are labelled as such; Exitweft does not claim to verify off-chain matching on chain. No custom program, executed trade, user adoption or profitability is claimed. Main track only; no PREDICT pm-AMM bounty claim.

## Built during the hackathon

The project was started during the event (first commit 4 Dec 2026). Everything is new work:

- the interface and identity, including the 5 Dec redesign (verdict-first layout, woven "weft" gauge, glossary);
- the rehearsal model and venue adapters for Pacifica (all 80 perps) and Phoenix (all 115 perps, onchain order book, slot-stamped data and onchain market-account verification);
- the venue baseline check and decimal order constraints;
- the largest fully-filling slice, the per-order-maximum guidance and the breaking point;
- the Exit guard (live capacity, history, reports, breaking-point and dip alerts, notifications);
- the onchain Solana collateral check;
- the venue comparison, shareable links and the Chrome side-panel extension;
- replay compatibility, tests (unit, browser, venue, live and accessibility) and documentation.

Third-party components, including an MIT-licensed WebGL background by johnmamanao (21st.dev), are acknowledged in THIRD_PARTY.md.

## Evidence and honest limits

- **Tests:** unit, browser, venue, live Pacifica/WebSocket and accessibility suites pass. Live tests use real public requests; fixture and controlled tests are labelled.
- **Model limits:** only visible top-of-book levels are seen (10 per side in current snapshots); there is no replenishment, hidden liquidity, cross-margin or liquidation-engine simulation. Results are a rehearsal, not an execution guarantee.
- **User validation: none yet.** No trader sessions have been completed at the time of writing; usability was checked internally, which is not user evidence. Any trader feedback will be added here only as it is collected, with consent and anonymized.

Before submitting: the live app and public repository URLs are above; add a current demo video URL if available, complete registration/team eligibility and review the current demo. Deadline December 8, 2026 at 16:00 Eastern / 21:00 UTC / 22:00 Lagos, per the [official event](https://hackathons.solana.com/hackathons/perps-and-prediction-markets). This is prepared copy, not a submission receipt.
