import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createReceipt,
  defaultInput,
  syntheticBook,
  verifyReceipt,
} from "../src/engine.js";

const evidence = path.resolve(process.env.EVIDENCE_DIR || "test-results");
await mkdir(evidence, { recursive: true });
const browser = process.env.CDP_URL
  ? await chromium.connectOverCDP(process.env.CDP_URL)
  : await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const checks = [];
const check = (name, condition) => {
  assert.ok(condition, name);
  checks.push(name);
};
const base = process.env.BASE_URL || "http://127.0.0.1:5173";
const mockRules = {
  success: true,
  data: [
    {
      symbol: "SOL",
      tick_size: "0.01",
      lot_size: "0.01",
      min_order_size: "10",
      max_order_size: "1000000",
      min_tick: "0",
      max_tick: "1000000",
      max_leverage: 20,
    },
    {
      symbol: "BTC",
      tick_size: "1",
      lot_size: "0.00001",
      min_order_size: "10",
      max_order_size: "5000000",
      min_tick: "0",
      max_tick: "1000000",
      max_leverage: 50,
    },
    {
      symbol: "ETH",
      tick_size: "0.1",
      lot_size: "0.0001",
      min_order_size: "10",
      max_order_size: "5000000",
      min_tick: "0",
      max_tick: "1000000",
      max_leverage: 50,
    },
  ],
};
await page.route("**/api.pacifica.fi/api/v1/info", (route) =>
  route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(mockRules),
  }),
);
await page.route("**/api.pacifica.fi/api/v1/info/prices", (route) =>
  route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      success: true,
      data: ["SOL", "BTC", "ETH"].map((symbol) => ({
        symbol,
        mark: symbol === "SOL" ? "148.31" : symbol === "BTC" ? "96000" : "3400",
        oracle:
          symbol === "SOL" ? "148.30" : symbol === "BTC" ? "96000" : "3400",
        next_funding: "0.0000125",
        timestamp: Date.now(),
      })),
    }),
  }),
);
await page.route("**/api.pacifica.fi/api/v1/account?*", (route) =>
  route.fulfill({
    status: 200,
    contentType: "application/json",
    body: '{"success":true,"data":{"taker_fee":"0.00038"}}',
  }),
);
try {
  await page.goto(base);
  await page.waitForFunction(() => document.fonts.status === "loaded");
  check(
    "default fixture computes 77% coverage",
    (await page.getByTestId("coverage").innerText()).includes("77"),
  );
  check(
    "largest fully-filling single order is shown with a rehearse action",
    (await page.locator(".max-slice").innerText()).includes("Largest single order that fully fills"),
  );
  if (await page.getByRole("button", { name: "Rehearse this slice", exact: true }).count()) {
    await page.getByRole("button", { name: "Rehearse this slice", exact: true }).click();
    check(
      "rehearsing the largest slice yields full coverage",
      (await page.getByTestId("coverage").innerText()).includes("100"),
    );
    await page.locator("#reduction").fill("50");
  }
  await page.getByRole("button", { name: "Terms explained", exact: true }).click();
  check(
    "glossary explains trading terms in plain language",
    (await page.getByRole("dialog").innerText()).includes("bps (basis points)"),
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  check(
    "closing a dialog returns focus to its trigger",
    (await page.evaluate(() => document.activeElement?.textContent?.trim())) === "Terms explained",
  );
  check(
    "every rehearsal shows its breaking-point price move",
    (await page.locator(".break-point").innerText()).includes("Breaking point"),
  );
  await page.route(/solana-rpc.publicnode.com|api.mainnet-beta.solana.com/, async (route) => {
    const { method } = route.request().postDataJSON();
    const result =
      method === "getBalance"
        ? { context: { slot: 4242 }, value: 2_000_000_000 }
        : { context: { slot: 4242 }, value: { data: { parsed: { info: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", owner: "11111111111111111111111111111111", tokenAmount: { amount: "5000000000", decimals: 6 } } } } } };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ jsonrpc: "2.0", id: 1, result }) });
  });
  await page.locator(".wallet-address").fill("11111111111111111111111111111111");
  await page.getByRole("button", { name: "Check onchain", exact: true }).click();
  await page.locator(".wallet-result").waitFor();
  const wallet = await page.locator(".wallet-result").innerText();
  check(
    "onchain wallet check reads USDC and SOL from Solana RPC (controlled response)",
    wallet.includes("$5,000") && wallet.includes("2 SOL") && wallet.includes("4,242"),
  );
  await page.unroute(/solana-rpc.publicnode.com|api.mainnet-beta.solana.com/);
  const jump = page.getByRole("navigation", { name: "Jump to feature" });
  await jump.getByRole("button", { name: "Exit guard", exact: true }).click();
  await page.waitForTimeout(700);
  check(
    "jump bar opens Exit guard and brings it into view",
    (await page.getByRole("tab", { name: "Exit guard" }).getAttribute("aria-selected")) === "true" &&
      (await page.locator("#details").evaluate((el) => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })),
  );
  await jump.getByRole("button", { name: "Collateral check", exact: true }).click();
  await page.waitForTimeout(700);
  check(
    "jump bar reaches the onchain collateral check",
    (await page.getByRole("tab", { name: "Trim options" }).getAttribute("aria-selected")) === "true" &&
      (await page.locator("#wallet-check").evaluate((el) => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })),
  );
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    const wrong = [];
    for (const label of ["Verdict", "Stress", "Order book", "Largest slice", "Exit guard", "Collateral check"]) {
      await jump.getByRole("button", { name: label, exact: true }).click();
      await page.waitForTimeout(1600);
      const active = await jump.locator("[aria-current=true]").innerText().catch(() => "none");
      if (active.trim() !== label) wrong.push(`${label}->${active.trim()}`);
    }
    check(`jump bar highlights the clicked feature at ${w}px`, wrong.length === 0);
    if (wrong.length) console.error("jump mismatches", w, wrong);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await jump.getByRole("button", { name: "Verdict", exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(evidence, "desktop-initial.png"),
    fullPage: true,
  });
  await page.locator("#liquidity").fill("0");
  check(
    "full book turns partial exit into fillable exit",
    (await page.getByTestId("coverage").innerText()).includes("100"),
  );
  await page.screenshot({
    path: path.join(evidence, "desktop-success.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: /Play a hypothetical liquidity pull/ }).click();
  check(
    "signature interaction replays a labeled 65 percent depth pull",
    (await page.locator("#liquidity").inputValue()) === "65" &&
      (await page.getByTestId("coverage").innerText()).includes("77"),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator("#liquidity").fill("0");
  await page.getByRole("button", { name: /Play a hypothetical liquidity pull/ }).click();
  await page.waitForFunction(() => !document.querySelector(".pull-demo")?.disabled, null, { timeout: 5000 });
  await page.waitForTimeout(900);
  check(
    "animated depth pull ends on 65 percent with a valid verdict",
    (await page.locator("#liquidity").inputValue()) === "65" &&
      (await page.getByTestId("coverage").innerText()).includes("77") &&
      (await page.getByText("Review your position inputs").count()) === 0,
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#liquidity").fill("100");
  check(
    "no liquidity gives zero fills",
    (await page.getByTestId("coverage").innerText()).trim().startsWith("0"),
  );
  await page.locator("#liquidity").fill("65");
  await page
    .getByRole("button", { name: "Save rehearsal", exact: true })
    .click();
  await page.getByRole("status").waitFor();
  check(
    "saved locally",
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("exitweft.rehearsals.v1")).length === 1,
    ),
  );
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON", exact: true }).click(),
  ]);
  const exported = JSON.parse(await readFile(await download.path(), "utf8"));
  const exportedReplay = await verifyReceipt(exported);
  check(
    "exported download contains a verifiable full replay",
    exportedReplay.result.exit.filled === 462,
  );
  await page.getByRole("button", { name: /Saved rehearsals/ }).click();
  await page.getByRole("button", { name: "Verify & replay" }).click();
  check(
    "replay verifies and restores result",
    (await page.getByRole("status").innerText()).includes("Integrity verified"),
  );
  check(
    "historical replay cannot masquerade as new report",
    await page
      .getByRole("button", { name: "Save rehearsal", exact: true })
      .isDisabled(),
  );
  const tampered = await createReceipt(defaultInput(), syntheticBook());
  tampered.payload.input.quantity = 999;
  await page.getByLabel("Import rehearsal JSON").setInputFiles({
    name: "changed.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(tampered)),
  });
  check(
    "tampered import rejected in UI",
    (await page.getByRole("alert").innerText()).includes("Integrity mismatch"),
  );
  await page.screenshot({
    path: path.join(evidence, "desktop-tamper.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Dismiss message" }).click();
  const importedLive = await createReceipt(defaultInput(), {
    ...syntheticBook(),
    source: "pacifica",
    timestamp: Date.now(),
    fetchedAt: Date.now(),
  });
  await page.getByLabel("Import rehearsal JSON").setInputFiles({
    name: "fresh-import.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(importedLive)),
  });
  await page.locator("#quantity").fill("1201");
  check(
    "editing an imported receipt never authenticates venue data",
    (await page.getByText("Imported snapshot", { exact: true }).isVisible()) &&
      (await page.getByRole("button", { name: "Export JSON" }).isDisabled()),
  );
  await page.getByRole("button", { name: "Use fixture", exact: true }).click();
  await page.locator("#quantity").fill("-1");
  check(
    "invalid size blocks results and export",
    await page.getByText("Review your position inputs").isVisible(),
  );
  await page.locator("#quantity").fill("1200");
  await page.getByRole("button", { name: "How it works", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  check(
    "native modal contains focus",
    await page.evaluate(
      () => document.activeElement.closest("dialog") !== null,
    ),
  );
  await page.keyboard.press("Escape");
  check(
    "escape dismisses modal",
    (await page.getByRole("dialog").count()) === 0,
  );
  await page.getByRole("button", { name: "Review model assumptions" }).click();
  await page.locator("#slippage").fill("0");
  await page.getByRole("button", { name: "Apply assumptions" }).click();
  check(
    "price limit affects actual fill",
    (await page.getByTestId("coverage").innerText()).trim().startsWith("0"),
  );
  await page
    .getByRole("button", { name: "Reset fixture", exact: true })
    .click();
  await page.route("**/api.pacifica.fi/api/v1/book?*", (route) =>
    route.fulfill({ status: 503, body: "{}" }),
  );
  await page.getByRole("button", { name: "Refresh live" }).click();
  await page.getByRole("alert").waitFor();
  check(
    "upstream error retains labeled fixture",
    (await page.getByRole("alert").innerText()).includes("503"),
  );
  await page.screenshot({
    path: path.join(evidence, "desktop-error.png"),
    fullPage: true,
  });
  await page.unroute("**/api.pacifica.fi/api/v1/book?*");
  await page.route("**/api.pacifica.fi/api/v1/book?*", async (route) => {
    await new Promise((r) => setTimeout(r, 400));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: {
          s: "SOL",
          t: Date.now(),
          l: [
            [
              { p: "148.30", a: "500" },
              { p: "148.29", a: "500" },
            ],
            [{ p: "148.34", a: "500" }],
          ],
        },
      }),
    });
  });
  await page.getByRole("button", { name: "Refresh live" }).click();
  await page.getByRole("button", { name: "Fetching…" }).waitFor();
  await page.screenshot({
    path: path.join(evidence, "desktop-loading-test-response.png"),
    fullPage: true,
  });
  await page
    .getByText(
      "Public venue snapshot loaded. Position inputs remain yours to review.",
    )
    .waitFor();
  check(
    "adapter handles a controlled schema-correct venue response",
    await page.getByText("Venue snapshot", { exact: true }).isVisible(),
  );
  await page.clock.install();
  await page.clock.fastForward(31000);
  await page.getByText("Snapshot stale", { exact: true }).waitFor();
  check(
    "stale live snapshot blocks a fresh export",
    await page.getByRole("button", { name: "Export JSON" }).isDisabled(),
  );
  await page.getByText("Snapshot stale", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Import public position" }).click();
  await page.route("**/api.pacifica.fi/api/v1/positions?*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: '{"success":true,"data":[]}',
    }),
  );
  await page
    .getByLabel("Solana public address")
    .fill("11111111111111111111111111111111");
  await page.getByRole("button", { name: "Read public positions" }).click();
  await page
    .getByText("No supported isolated positions.", { exact: true })
    .waitFor();
  check(
    "empty isolated position state explains exclusions",
    await page
      .getByText("No supported isolated positions.", { exact: true })
      .isVisible(),
  );
  await page.unroute("**/api.pacifica.fi/api/v1/positions?*");
  await page.route("**/api.pacifica.fi/api/v1/positions?*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: [
          {
            symbol: "SOL",
            side: "bid",
            amount: "1200",
            entry_price: "148.32",
            margin: "22248",
            funding: "0",
            isolated: true,
          },
        ],
      }),
    }),
  );
  await page.getByRole("button", { name: "Read public positions" }).click();
  await page.unroute("**/api.pacifica.fi/api/v1/book?*");
  await page.route("**/api.pacifica.fi/api/v1/book?*", (route) =>
    route.fulfill({ status: 503, body: "{}" }),
  );
  await page.getByRole("button", { name: /SOL · long/ }).click();
  await page.getByRole("alert").waitFor();
  check(
    "position import preserves a venue refresh failure",
    (await page.getByRole("alert").innerText()).includes("503"),
  );
  await page
    .getByRole("button", { name: "Reset fixture", exact: true })
    .click();
  await page.getByRole("button", { name: "Dismiss message" }).click();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(
      `no document overflow at ${width}px`,
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    check(
      `save/export controls remain inside their panel at ${width}px`,
      await page.locator(".report-actions").evaluate((actions) => {
        const panel = actions.closest(".report-bar").getBoundingClientRect();
        return [...actions.querySelectorAll("button")].every((button) => {
          const rect = button.getBoundingClientRect();
          return (
            rect.left >= panel.left &&
            rect.right <= panel.right &&
            rect.bottom <= panel.bottom
          );
        });
      }),
    );
    check(
      `comparison values fit without horizontal scrolling at ${width}px`,
      await page
        .locator(".table-scroll")
        .evaluate((table) => table.scrollWidth <= table.clientWidth),
    );
    check(
      `chart axis labels remain readable at ${width}px`,
      await page
        .locator(".depth-chart .chart-label")
        .first()
        .evaluate((label) => label.getBoundingClientRect().height >= 11),
    );
    await page.evaluate(() => {
      document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await page.screenshot({
      path: path.join(
        evidence,
        `${width === 390 ? "mobile" : `width-${width}`}-rehearsal.png`,
      ),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Edit position", exact: true })
    .click();
  check(
    "mobile position expands for editing",
    await page.locator("#quantity").isVisible(),
  );
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "How it works", exact: true }).click();
  await page.screenshot({
    path: path.join(evidence, "mobile-method.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Saved rehearsals/ }).click();
  await page.screenshot({
    path: path.join(evidence, "mobile-saved.png"),
    fullPage: true,
  });
  check("no runtime exceptions", errors.length === 0);
  await writeFile(
    path.join(evidence, "browser-results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        controlledNetworkResponses: true,
        note: "Controlled API responses test behavior; they are not evidence of a live venue request.",
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      { passed: checks.length, checks, errors, evidence },
      null,
      2,
    ),
  );
} finally {
  await context.close();
  await browser.close();
}
