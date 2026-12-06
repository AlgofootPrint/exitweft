# Model specification

Current engine: `exitweft/2.0`. Version 1 replay remains pinned to its original implementation. This is a single linear perpetual with isolated USD collateral. Grid and venue arithmetic use decimal.js at 40 significant digits; serialized outputs remain ordinary JSON numbers. No settlement instruction or execution guarantee is produced.

## Reference prices and captured baseline

With a complete live snapshot, the venue mark values equity and maintenance. The independent book midpoint constrains execution. Synthetic fixtures retain their explicitly labeled midpoint-based scenario model.

For positive base size `q`, side `s` (+1 long, -1 short), entry `e`, current allocated margin `c`, market maximum leverage `L`:

```text
maintenance fraction = 1 / (2 * L)
current modeled equity = c + s * q * (mark - e)
liquidation threshold = (e - s*c/q) / (1 - s/(2*L))
```

This implements the [documented isolated formula](https://docs.pacifica.fi/trading-on-pacifica/liquidations). The imported reference comparison uses captured position fields and the venue's reported price. Allowed numerical difference is `max(0.000001, abs(reported)*1e-8)`. Edited position fields or custom risk rates stop claiming a match. A mismatch blocks draft copying. Nonpositive derived thresholds are shown as no positive threshold. Market refresh does not reread positions; explicit reload does.

Imported margin is already adjusted for settled funding. Reported cumulative funding and realized PnL are not added/subtracted a second time. The [funding documentation](https://docs.pacifica.fi/trading-on-pacifica/funding-rates) states that isolated funding changes margin; the public baseline is also checked against the reported liquidation threshold.

## Stress and execution

Let `h` be adverse price move, `d` removed-depth fraction, `r` reduction fraction:

```text
factor = 1 - s*h
stressed mark = mark * factor
stressed midpoint = book midpoint * factor
intent quantity = q*r
order quantity = floor(intent quantity / lot size) * lot size
```

Shift every visible level by the factor, round bids down and asks up to ticks, and floor the retained level quantity after its uniform haircut to lots. A sell limit rounds up and a buy limit rounds down so quantization never widens the user's slippage cap. Consume the best eligible levels first without replenishment. Coverage uses the lot-sized order denominator; rounding dust is reported separately and remains exposed.

Published USD minimum/maximum checks use both limit and stressed-mark notional conservatively. This dual valuation is a local conservative rule, not a verified copy of the venue's internal acceptance logic. A reduce-only subminimum exception is not assumed. Failing size/price bounds produces zero modeled fills and disables the draft. Orderbook reaction, queues, delay and deeper unseen liquidity remain unknown.

## Equity, fees and allocation scenarios

For `n` whole future hourly funding payments (0..24), estimated next-hour rate `u` held constant:

```text
projected funding debit = s * q * stressed mark * u * n
stressed equity = c + s*q*(stressed mark - e) - projected funding debit
fees = filled notional * active taker rate
execution adjustment = s * filled quantity * (average fill - stressed mark)
net equity after execution = stressed equity + execution adjustment - fees
remaining quantity = q - filled quantity
```

Positive funding debits reduce equity; negative debits credit it. The shocked price is held constant for the selected funding-payment scenario. Realized PnL is not counted twice. Mark-to-fill adjustment can be favorable or unfavorable; the displayed book-slippage benchmark is separate.

Post-close collateral allocation is not established by the available public baseline. Two explicit scenarios expose this uncertainty:

```text
retain: released equity = 0
proportional: released equity = max(0, net equity * filled quantity / q)
remaining allocated equity = net equity - released equity
maintenance = remaining quantity * stressed mark * active maintenance fraction
headroom = remaining allocated equity - maintenance
extra collateral to target = max(0, remaining notional * target ratio - allocated equity)
```

Released plus remaining equity conserves net equity. A healthy full close releases net equity without falsely leaving execution costs as an isolated deficit. A genuine negative total-equity outcome remains a breach. Pre- or post-exit maintenance breaches take priority over partial-fill status and disable draft copying. Liquidation execution, fees charged by a liquidation engine, cross-margin and automatic collateral routing are not simulated.

## Snapshot and replay contract

Inputs reject nonfinite/out-of-range values and malformed decimals. Public addresses must decode to 32 bytes. Complete live snapshots include validated mark/oracle/funding, leverage, tick/lot, price/USD bounds and fee provenance. Relevant timestamps expire after 30 seconds and book/mark skew above 5 seconds is rejected. API failures preserve the labeled current snapshot.

Version 2 receipt payloads contain normalized inputs and full venue snapshots, including position-reference data without the queried address. Canonical JSON sorts object keys and preserves array order; SHA-256 covers its UTF-8 bytes. Import validates digest and schema, then dispatches the pinned model version. Old version 1 reports retain their earlier assumptions/status behavior for historical reproduction and cannot be mistaken for current venue verification. Any digest can be freshly authored by anyone: integrity is not source authenticity or correctness.

## Largest fully-filling single order

For the current position, price shock, liquidity removal and slippage limit, Exitweft binary-searches whole-percent reductions (1–100%) with the same `rehearse` engine. The largest reduction whose exit fully fills and passes the published order checks is reported, with `ceil(100 / pct)` as the approximate number of orders for a full close. Multi-order estimates assume the book refills to the same visible depth between orders; that is stated in the UI and is not a prediction.

## Breaking point

Binary search on the adverse price move (0–50%, 0.05% resolution), holding every other input fixed, finds the smallest move at which the model status becomes `breached` (pre- or post-exit equity at or below the model maintenance threshold). The approximate price is the venue mark (or the fixture midpoint) moved by that percentage. It is a model threshold, not the venue's liquidation price; the venue check compares the reported liquidation price separately.

## Onchain collateral check

`src/solana.js` derives the address of the wallet’s USDC associated token account locally (standard program-derived address: owner, SPL Token program, USDC mint, under the Associated Token Account program) and sends two plain read-only JSON-RPC calls to Solana mainnet: `getBalance` for SOL and `getAccountInfo` (jsonParsed, commitment `confirmed`) for that USDC account. The parsed mint and owner must match, or the check fails closed; a missing account means 0 USDC. Indexed queries are avoided because browser-callable public RPCs block them. Endpoints: solana-rpc.publicnode.com, then api.mainnet-beta.solana.com as a fallback (the latter rejects browser-origin requests). Only the primary USDC account is counted; USDC held in other token accounts is not. It reports wallet SOL and USDC with the slot. These are wallet balances, not the Pacifica account; the address is disclosed to the public RPC provider. Nothing is signed.

## Exit guard alerts

While watching, alerts fire for a stale stream, visible capacity below the planned close, a ≥20% fall versus about 30 seconds earlier, a dip below plan within the last 10 seconds, and a live midpoint within 2% of (or past) the breaking-point price. Notifications are opt-in and rate-limited to one per 30 seconds.

## Phoenix venue

Phoenix (Ellipsis Labs) runs a fully onchain order book on Solana. `src/phoenix.js` reads its public, unauthenticated API:

- `GET /v1/view/orderbook/{symbol}`: L2 book as `[price, size]` tuples with the Solana `slot` (kept on the book and in receipts). Up to 300 levels per side are used.
- `GET /v1/view/exchange/market/{symbol}`: tick and lot decimals, taker fee, leverage tiers and risk factors.
- WebSocket `marketStatsV2` (one-shot): mark and oracle price, with their slots, and the current funding rate.

Mapping to the engine:
- Max leverage is the first (largest-size-allowed) tier; Phoenix lowers max leverage for larger positions, so very large positions may face stricter real limits than modeled.
- Maintenance = `maintenanceBps / 10000` of initial margin, i.e. `(maintenanceBps/10000) x 100 / maxLeverage` percent (2% for SOL at 25x).
- Taker fee = `takerFee x 10000` bps; funding = `currentFundingRate / 100` per hour (the API quotes percent per hour).
- Lot size = 10^-baseLotsDecimals. Tick size uses the book's displayed price precision as a conservative grid.
- Phoenix publishes no per-order USD bounds, so no USD order-size check is applied.

Onchain check: `verifyPhoenixMarketOnchain` reads the first 112 bytes of the market account over Solana RPC (`getAccountInfo`, confirmed commitment) and:

- requires the owner to be the Phoenix Perpetuals program `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih`, pinned in the code (never taken from Phoenix's API) and independently listed by Bitquery;
- requires the 8-byte account discriminator `410128f1a60e56bc`;
- decodes the header: base-lot decimals (i8 at byte 9; negative means lots of 100+ tokens), last-write slot (u64 at 24), symbol (ASCII at 40–55), tick size in quote lots (u64 at 56), taker and maker fee in parts per million (u32 at 96 and 100);
- requires the decoded symbol, lot size and taker fee to equal the venue rules the rehearsal runs on. Any mismatch is shown as a warning.

Phoenix publishes no account layout. The offsets were mapped by comparing raw account bytes with Phoenix's published market specs, then checked against all 115 live markets (115/115 match on symbol, lot decimals, tick size and taker fee, 6 December 2026). Unit tests decode real mainnet bytes and reject a foreign owner, a wrong discriminator, a short account and changed fields.

Limits: the order-book levels themselves still come from Phoenix's API (`/v1/view/orderbook`, which reports its slot); Exitweft does not decode the book from account data. Each Phoenix market also has a separate spline account (`splinePubkey`), and the displayed book appears to include that programmatic liquidity; without a published layout or Phoenix's spline math, a byte-level book decode is not attempted.

Exit guard on Phoenix subscribes to the `l2Book` stream (full snapshots, timestamps in seconds) and keeps a separate local history key.
