# 90-second demo storyboard

A local [captioned walkthrough](walkthrough.webm) accompanies this draft. It records actual browser interactions, including an unmodified public venue request, fixture replay and rejection of a changed receipt. It is silent and uses two frames per second; inspect it before publishing.

No official main-track video duration was specified in the public brief reviewed. This is a proposed 90-second walkthrough. Use the actual app; label all fixture scenes as synthetic. No music is required.

| Time   | Screen action                                                                      | Narration / captions                                                                                                                                     |
| ------ | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–8s   | Show default 77% coverage, zoom enough to read the number                          | “You planned to exit 600 SOL. What if only 462 SOL fits?”                                                                                                |
| 8–20s  | Show position summary and visible original/retained depth                          | “A price tells you where the market is. It does not tell you how much you can close when liquidity leaves.”                                              |
| 20–36s | Reset fixture; set liquidity removed to 0%, then 65%; keep price shock fixed       | “This is a synthetic rehearsal. The same position goes from fully fillable to 77% coverage as depth disappears.”                                         |
| 36–48s | Compare trim 50%, 75%, full close; show same 738 SOL residual                      | “Asking for a bigger exit does not create depth. Every option uses the actual modeled fill.”                                                             |
| 48–60s | Refresh live; show source and age; review own entry/collateral before calculations | “The desk also reads public Pacifica snapshots on Solana. Old data cannot create a fresh report.”                                                        |
| 60–75s | Save, replay; import changed JSON and show integrity mismatch                      | “Keep the full inputs, then recompute them later. Changed inputs fail the stored hash check. A hash proves integrity, not that the market data is true.” |
| 75–85s | Open assumptions; show excluded cross-margin/funding and model threshold warning   | “This is a transparent single-position model. No signatures or orders. The assumptions stay visible.”                                                    |
| 85–90s | End on core screen and accessible repo/demo link                                   | “Exitweft. Rehearse the exit. Keep your judgment.”                                                                                                       |

Recording checklist: hide personal wallet addresses and local paths; 1080p or better; captions readable at phone width; genuine successful live response or honest outage; no fabricated transaction receipt; end with a real published URL only when available. A recording is not implied by this script.
