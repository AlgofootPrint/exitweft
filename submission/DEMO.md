# Demo walkthrough

[Watch the 90-second captioned walkthrough](walkthrough.webm). It shows the actual browser application at 1440 × 1080, including unmodified public API responses. It has captions and no audio. Live values are a dated capture and will change.

> **Note:** the video was recorded before the 5 December 2026 redesign. Every action below still exists; only the layout changed:
> - Position inputs and the **Stress scenario** sliders (with **Depth pull**) are in the left column.
> - The verdict, depth chart and metrics are in the main column.
> - Reduction comparisons, live capacity and the Pacifica baseline are under the **Trim options**, **Live capacity** and **Venue check** tabs.
> - On first **Refresh live**, an untouched sample position is re-centered on the live mark (8× leverage).

| Time   | Action                                        | What it demonstrates                                                                                                                                                                  |
| ------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–8s   | Show the default synthetic SOL rehearsal      | A 600 SOL requested exit has 462 SOL of modeled fills: 77% coverage.                                                                                                                  |
| 8–17s  | Set removed liquidity to 0%                   | The same requested exit fits in the original visible depth.                                                                                                                           |
| 17–26s | Remove 65% of liquidity again                 | Coverage returns to 77%; unfilled exposure remains. These are synthetic values, not trades.                                                                                           |
| 26–39s | Import a third-party public isolated position | Read a real supported Pacifica position without connecting a wallet or signing. The example is not a team-controlled account or evidence of a customer.                               |
| 39–49s | Inspect its baseline                          | Compare the captured liquidation reference with the documented formula; inspect mark, market maintenance and account fee. A match checks the captured baseline, not future execution. |
| 49–60s | Set 2 future hourly payments                  | Constant-rate funding and alternative net-equity allocation remain explicitly labeled scenarios.                                                                                      |
| 60–68s | Inspect order constraints                     | Decimal lot/tick rounding and conservative published bounds inform an unsigned draft. No order is sent.                                                                               |
| 68–78s | Reload the position, save and replay          | Save the full inputs and snapshot, then recompute with the pinned version 2 engine.                                                                                                   |
| 78–86s | Import a changed payload                      | The stored hash fails. Integrity is not source authentication.                                                                                                                        |
| 86–90s | Return to the synthetic fixture               | Rehearse the exit. Keep your judgment.                                                                                                                                                |

To reproduce locally, run the app and follow the actions above. Public isolated positions can close or change; if none is available, use the clearly labeled fixture and describe the live limitation. Never represent controlled test responses as actual live data.

The video and source are local submission materials. Add a verified accessible repository, demo or video URL to the submission form before submitting. No public upload or submission is implied by this file.

## Current walkthrough (live build, about 3 minutes)

Use this when recording a new video. Values come from live public data and will differ.

| Step | Action | What it demonstrates |
| --- | --- | --- |
| 1 | Open the app on the labeled SOL fixture | Verdict-first layout: coverage, verdict, breaking point; the jump bar for every feature |
| 2 | **Depth pull** | Hypothetical liquidity pull animates the book walk, coverage and breaking point together |
| 3 | Market → a long-tail perp (e.g. FARTCOIN) | Any of Pacifica's 80 perps loads live; a ~$50k sample at the live mark shows the thin-book problem |
| 4 | Jump bar → **Largest slice** → **Rehearse this slice** | The biggest single order that fully fills and how many orders a full close needs |
| 5 | Jump bar → **Exit guard** → **Watch live** (optionally **Notify me**) | Live book capacity, dip and breaking-point alerts |
| 6 | Jump bar → **Collateral check**, paste a public address → **Check onchain** | Wallet USDC and SOL read from Solana mainnet at a confirmed slot; whether topping up beats exiting |
| 7 | **Import public position** with a public address | Real isolated position, then **Venue check**: reported vs recomputed liquidation, order rules, unsigned IOC draft |
| 8 | **Save rehearsal**, **Export JSON**, **Import rehearsal** | Integrity-checked replay with the pinned engine |
| 9 | Venue switch → **Phoenix** (SOL) | Phoenix's onchain Solana book loads with its slot; the market account is read on Solana, owner pinned to the Phoenix program, and its decoded lot size and taker fee match the rehearsal |
| 10 | Jump bar → **Compare venues** → **Compare on both venues** | The same position and stress on Pacifica and Phoenix live at the same moment, with each venue's own fees and maintenance; "Fits better" is marked |
| 11 | **Share link** → open it in a new tab | The scenario travels in the URL fragment (never sent to a server, no address); it reopens on live data |
| 12 | Footer → **Chrome extension** (side panel on a Pacifica or Phoenix trade page) | The side panel opens on the market of the page you are trading |
| 13 | **Glossary** | Plain-language terms |

Say plainly in the video: read-only, nothing signed; visible top-of-book only; results are a rehearsal, not an execution guarantee.
