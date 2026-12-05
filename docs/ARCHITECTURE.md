# Architecture

```mermaid
flowchart LR
 A[Manual fixture or public isolated position] --> V[Validated inputs]
 B[Public book + prices + specifications + account fee] --> S[Atomic snapshot checks]
 S --> V
 V --> M[Versioned decimal venue model]
 M --> R[Baseline reconciliation and stress outcomes]
 R --> P[Comparisons and unsigned planning draft]
 V --> H[Canonical payload and SHA-256]
 H --> L[Local storage / JSON]
 L --> C[Validate and replay pinned engine]
```

React/Vite frontend, no backend or secrets. `api.js` issues public GET requests with credential/referrer omission, no-store cache mode and a 12-second timeout. A required metadata failure prevents the complete upgrade. `venue.js` validates the venue snapshot, applies decimal grids, mark-based equity and baseline reconciliation. `engine.js` owns version 2 input/receipt contracts and explicit synthetic fallback; `legacy-engine.js` pins original version 1 replay.

Request identities protect refresh, position reload and receipt import from late responses overwriting newer selections. Public address input cannot change during its lookup; returned position choices are bound to the queried address. Market refresh preserves position inputs; explicit position reload refreshes them. Source age/provenance remains visible and stale/newly imported venue data cannot create a fresh report or draft without a real refresh.

The clipboard draft is hypothetical IOC intent without an account, signature or submission. There is no signing or order-placement code. Failed constraints, reference mismatch and modeled maintenance breach disable it. Risk flags do not certify venue acceptance or user safety.

Saved JSON is capped at 100 KB and rendered as data. Addresses stay out of receipts; financial inputs and captured position references remain in them. Local storage keeps up to 8 reports. Static hosting serves `dist/`; deploy the supplied security headers in a modern HTTPS origin. Cross-margin, account-wide liquidation and authenticated onchain data require separate integrations and are not claimed.
