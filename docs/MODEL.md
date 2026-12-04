# Model specification

Version: `exitweft/1.0`. Linear, single-market isolated position with USD collateral. All calculations use JavaScript IEEE-754 numbers; this tool does not produce settlement instructions or exact token accounting.

Let `q` be positive base size, `s` be +1 for long or −1 for short, `e` entry price, `c` initial allocated collateral, `m` midpoint of best bid/ask, `h` adverse price move fraction, `d` removed-liquidity fraction, `r` requested reduction fraction, `f` fee rate, `a` maintenance assumption and `t` target equity ratio.

```text
stressed mark = m × (1 − s × h)
stressed level price = original level price × (1 − s × h)
stressed level size = original size × (1 − d)
requested exit = q × r
stressed equity = c + s × q × (stressed mark − e)
```

Long exits consume bids descending by price; short exits consume asks ascending. Stop at the requested quantity, slippage boundary or end of visible levels. The slippage boundary is relative to the **stressed midpoint**, so the initial half-spread counts toward it. Fills are fractional in this model; venue lot sizes are not applied.

```text
filled notional = sum(fill size × level price)
average fill = filled notional / filled size, or null when nothing fills
exit slippage = max(0, s × (stressed mark − average fill) × filled size)
fees = filled notional × f
equity after exit = stressed equity − exit slippage − fees
remaining size = q − filled size
remaining notional = remaining size × stressed mark
maintenance = remaining notional × a
model headroom = equity after exit − maintenance
equity ratio = equity after exit / remaining notional
extra collateral to target = max(0, remaining notional × t − equity after exit)
```

Realization moves PnL between unrealized and realized components; it does not create equity. Therefore realized PnL is not added a second time. All collateral remains allocated to the residual position. A full close has no remaining maintenance and no meaningful residual equity ratio. A target ratio must exceed the maintenance assumption.

Before modeling an exit, compare stressed equity with maintenance on the full original quantity. If breached, the result explicitly warns that venue liquidation or other restrictions can preclude the assumed orderly exit. Values remain hypothetical scenario arithmetic.

Liquidity removal is uniform and price-shifting preserves relative distances. Real books can gap, widen, refill, cancel unevenly and react to the order. Missing deeper liquidity is unknown; an unfilled unit means no modeled fill in the **visible levels within the limit**, not proof that the entire venue has no liquidity.

The depth budget is a sensitivity result for this model: if original visible capacity within the price limit is `k` and the requested exit is `x`, full coverage is lost above `100 × (1 − x/k)%` liquidity removal. If `k < x`, even the original visible levels are insufficient. This is not a forecast of cancellations.

## Input and source validation

Reject nonfinite or out-of-range positions, unsupported symbols/sides, crossed/locked books, missing sides, malformed decimal fields and oversized level arrays. Normalize price order without mutating callers. Live source timestamps must be within 30 seconds and no more than 5 seconds ahead of local time. Device clock accuracy matters. The public positions adapter accepts only supported isolated positions and validates a public address decodes to 32 bytes; this is format validation, not proof of ownership.

## Replay contract

The payload includes engine version, creation time, sanitized model inputs and the complete book snapshot. Canonical JSON recursively sorts object keys, preserves array order and serializes numeric values using JSON number rules. SHA-256 covers the canonical payload bytes. Verification checks the digest, validates the schema and recomputes with the pinned model version. Unsupported versions fail. Saved files contain no venue authentication and carry no author signature. Hash equality is integrity evidence only.
