# Third-party components

Original Exitweft application source and SVG assets were authored for this project. No code, branding, images or layouts from other projects were copied, except the licensed components listed below.

| Component                           | Use                             | License / source                                                                                                        |
| ----------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| React, React DOM                    | Interface                       | MIT, https://github.com/facebook/react                                                                                  |
| Vite and bundled build dependencies | Build tool                      | MIT and dependencies' own notices, https://github.com/vitejs/vite                                                       |
| Playwright                          | Browser QA                      | Apache-2.0, https://github.com/microsoft/playwright                                                                     |
| Geist, Geist Mono (via @fontsource-variable) | Interface and numeric fonts     | SIL OFL 1.1, https://github.com/vercel/geist-font                                                                    |
| Tailwind CSS                        | Styling (build time)            | MIT, https://github.com/tailwindlabs/tailwindcss                                                                       |
| Radix UI Tabs                       | Accessible tabs primitive       | MIT, https://github.com/radix-ui/primitives                                                                            |
| shadcn/ui patterns                  | Button/Card/Tabs styling approach (`src/ui.jsx`, re-authored) | MIT, https://github.com/shadcn-ui/ui                                                          |
| clsx, tailwind-merge                | Class composition               | MIT, https://github.com/lukeed/clsx, https://github.com/dcastil/tailwind-merge                                          |
| class-variance-authority            | Component variants              | Apache-2.0, https://github.com/joe-bell/cva                                                                             |
| Lucide                              | Icons                           | ISC, https://github.com/lucide-icons/lucide                                                                             |
| @noble/curves, @noble/hashes | Ed25519 off-curve check and SHA-256 for Solana token-account address derivation | MIT, https://github.com/paulmillr/noble-curves, https://github.com/paulmillr/noble-hashes |
| Liquid Metal Shader (johnmamanao, via 21st.dev) | Animated WebGL page background (`src/components/ui/liquid-metal-shader.tsx`), modified with a software-renderer fallback | MIT, https://21st.dev/@johnmamanao/components/liquid-metal-shader (library listed as @delego); notice below |
| Phoenix public API (perp-api.phoenix.trade) | Market list, onchain order book snapshots and stream, market rules, mark/funding stats | External data service, governed by provider terms; no affiliation or endorsement implied |
| Pacifica public API                 | Requested market/account data   | External data service, governed by provider terms; no affiliation or endorsement implied                                |

Accessibility audit tooling (`axe-core`, `@axe-core/playwright`) is MPL-2.0 licensed: https://github.com/dequelabs/axe-core-npm. Prettier is MIT licensed: https://github.com/prettier/prettier.

Dependency lockfile pins the actual installed versions. See installed packages for their complete notices. Development audit/format tools retain their package licenses.

Decimal.js supplies decimal arithmetic for venue grids and calculations: MIT, https://github.com/MikeMcl/decimal.js.

## Liquid Metal Shader license

MIT License. Copyright (c) johnmamanao.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
