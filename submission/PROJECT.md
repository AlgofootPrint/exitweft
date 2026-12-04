# Exitweft

Tagline: Rehearse your perp exit before the liquidity leaves.

## Submission description

Exitweft is a read-only exit rehearsal for isolated perp traders on Solana. A liquidation-price display does not show whether the order book can absorb your exit during a shock. Exitweft combines an adverse price move with a loss of visible liquidity, walks actual bid or ask levels within a user-set limit, and shows partial fills, remaining exposure and modeled equity headroom.

The demo has one concrete proof: a synthetic 600 SOL reduction fills completely against the original book, but only 462 SOL fills after 65% of visible liquidity is removed. Larger exit requests still hit the same depth ceiling. Users can compare reductions, save a browser-local rehearsal, export its full input/book payload and verify a deterministic replay. Tampered receipts fail integrity checks.

Real Pacifica public book snapshots and supported isolated positions can be read without a wallet signature. Live data expires after 30 seconds for new reports. Solana is the target trading ecosystem: this helps traders reason about exits on a Solana perp venue. The math is portable; the product does not claim a custom onchain program or execution guarantee.

Built during the hackathon: original application, depth/risk model, API adapters, freshness and integrity checks, responsive interface, visual identity, tests and documentation. Third-party components are React, Vite, Playwright, audit/development tools and OFL fonts. This is a new project, with no prior app features submitted as new work.

Current limitations: single-market isolated model, uniform depth haircut, midpoint reference, no funding/cross-margin/tiered liquidation rules, no real orders, no claimed users or trading volume. This submission targets the main track; it does not claim the PREDICT pm-AMM bounty.

## Submission fields to complete

- Public GitHub, live demo or video URL: add a verified accessible link after authorized publication.
- Builder identity, registration and team invitation: complete in the official account.
- Verify one submission per team and event eligibility.
- Deadline: December 8, 2026 at 16:00 Eastern (21:00 UTC, 22:00 Lagos), from the [official event page](https://hackathons.solana.com/hackathons/perps-and-prediction-markets).

This file is prepared copy. Registration and project submission have not been performed.
