# Architecture

```mermaid
flowchart LR
  A[Manual position or synthetic fixture] --> C[Validated model inputs]
  B[Pacifica public REST] --> V[Schema and freshness checks]
  V --> C
  C --> D[Pure stress and depth walk]
  D --> E[Partial fills and residual risk]
  E --> F[Reduction comparison]
  C --> G[Canonical payload and SHA-256]
  G --> H[Browser storage or JSON export]
  H --> I[Validate hash and recompute]
```

The frontend owns ephemeral state. Model code has no network or storage side effects. API calls omit credentials and referrer and have a 12-second timeout. A monotonically increasing request identity prevents an old book response overwriting a newer market or fixture selection. The current snapshot remains visible during refresh and after errors; its source and age remain explicit. Live data older than 30 seconds blocks saving a new report.

The app fetches only public market data and explicitly requested public positions. There is no wallet provider, private-key input, signing path or order submission. Public addresses reveal the account query to Pacifica; they are not persisted in rehearsal receipts. Browser-local storage can be deleted in the Saved rehearsals tab or browser settings. JSON receipt imports are limited to 100 KB, validate their digest and cannot inject HTML.

Hosting needs only static files from `dist/`. Configure a modern browser HTTPS origin and the content security policy in `public/_headers`. No runtime secrets or database are required. The source adapter currently supports one venue; adding another requires its own validated schema and disclosed model assumptions. Cross-margin support needs an account-wide venue risk adapter and is intentionally outside this model.
