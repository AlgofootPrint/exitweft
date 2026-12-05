import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createReceipt,
  defaultInput,
  syntheticBook,
} from "../src/legacy-engine.js";

const output = path.resolve(process.env.EVIDENCE_DIR || "test-results");
await mkdir(output, { recursive: true });
const browser = process.env.CDP_URL
  ? await chromium.connectOverCDP(process.env.CDP_URL)
  : await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "reduce",
});
await context.addInitScript(() => {
  window.__copiedDraft = null;
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (text) => {
        window.__copiedDraft = text;
      },
    },
  });
});
const page = await context.newPage(),
  checks = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const check = (name, value) => {
  assert.ok(value, name);
  checks.push(name);
};
let refreshed = false,
  stalePrices = false;
let delayPositions = false,
  releasePositions = null;
await page.route("**/api.pacifica.fi/api/v1/**", async (route) => {
  const url = route.request().url(),
    now = Date.now();
  if (url.includes("/positions?") && delayPositions)
    await new Promise((resolve) => {
      releasePositions = resolve;
    });
  let data;
  if (url.includes("/positions?"))
    data = [
      {
        symbol: "SOL",
        side: "ask",
        amount: "10",
        entry_price: "100",
        margin: refreshed ? "220" : "200",
        funding: "9",
        liquidation_price: refreshed ? "119.024390" : "117.073171",
        isolated: true,
      },
    ];
  else if (url.includes("/account?")) data = { taker_fee: "0.00038" };
  else if (url.includes("/info/prices"))
    data = [
      {
        symbol: "SOL",
        mark: "95",
        oracle: "94",
        next_funding: "0.001",
        timestamp: now - (stalePrices ? 31000 : 0),
      },
    ];
  else if (url.endsWith("/info"))
    data = [
      {
        symbol: "SOL",
        tick_size: "0.01",
        lot_size: "0.01",
        max_leverage: 20,
        min_order_size: "10",
        max_order_size: "1000000",
        min_tick: "0",
        max_tick: "1000000",
      },
    ];
  else
    data = {
      s: "SOL",
      t: now,
      l: [[{ p: "99.99", a: "10" }], [{ p: "100.01", a: "10" }]],
    };
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data }),
  });
});
try {
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:5173");
  await page
    .getByRole("button", { name: "Import public position", exact: true })
    .click();
  await page
    .getByLabel("Solana public address")
    .fill("11111111111111111111111111111111");
  await page
    .getByRole("button", { name: "Read public positions", exact: true })
    .click();
  await page.getByRole("button", { name: /SOL · short/ }).click();
  await page.getByRole("tab", { name: "Venue check", exact: true }).click();
  await page.getByText("Captured baseline matches", { exact: true }).waitFor();
  check(
    "real-data-shaped import reconciles captured liquidation and account fee",
    (await page.locator(".venue-summary").innerText()).includes("3.8 bps"),
  );
  check(
    "venue baseline uses mark price independently of the book midpoint",
    (await page.locator(".venue-summary").innerText()).includes("$95"),
  );
  check(
    "venue detail starts compact while preserving its baseline summary",
    !(await page
      .locator("#venue-details")
      .evaluate((details) => details.open)) &&
      (await page.locator(".baseline-preview").isVisible()),
  );
  await page.evaluate(() => document.activeElement.blur());
  await page.screenshot({
    path: path.join(output, "venue-compact-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: path.join(output, "venue-compact-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("link", { name: "Inspect venue check", exact: true })
    .click();
  check(
    "inspect link reveals the detailed venue checks",
    await page.locator("#collateral-policy").isVisible(),
  );
  await page.locator(".venue-disclosure > summary").focus();
  await page.keyboard.press("Enter");
  check(
    "venue disclosure closes from the keyboard",
    !(await page.locator("#collateral-policy").isVisible()),
  );
  await page.keyboard.press("Enter");
  check(
    "venue disclosure reopens from the keyboard",
    await page.locator("#collateral-policy").isVisible(),
  );
  await page.locator("#shock").fill("0");
  await page.locator("#liquidity").fill("0");
  await page
    .getByRole("button", { name: "Edit funding horizon", exact: true })
    .click();
  await page.locator("#funding-hours").fill("");
  check(
    "an empty funding field remains editable without disappearing",
    await page.locator("#funding-hours").isVisible(),
  );
  await page.locator("#funding-hours").fill("4");
  await page
    .getByRole("button", { name: "Apply assumptions", exact: true })
    .click();
  check(
    "funding horizon changes the explicit short credit",
    (
      await page.locator(".venue-sensitivity > div").first().innerText()
    ).includes("$3.80"),
  );
  await page.evaluate(() => document.activeElement.blur());
  await page.screenshot({
    path: path.join(output, "venue-desktop.png"),
    fullPage: true,
  });
  const desktopAudit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  if (desktopAudit.violations.length)
    console.error(JSON.stringify(desktopAudit.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(" ") + " :: " + n.failureSummary).slice(0, 4) })), null, 2));
  check(
    "venue desktop has no detected WCAG A/AA violations",
    desktopAudit.violations.length === 0,
  );
  await page.locator(".order-details > summary").click();
  await page
    .getByRole("button", { name: "Copy unsigned IOC draft", exact: true })
    .click();
  const draft = await page.evaluate(() => JSON.parse(window.__copiedDraft));
  check(
    "draft is grid-sized reduce-only intent with no account or signature",
    draft.reduce_only === true &&
      draft.side === "bid" &&
      draft.tif === "IOC" &&
      !draft.account &&
      !draft.signature,
  );
  await page.locator("#quantity").fill("12");
  check(
    "edited position stops claiming to match the captured account",
    await page
      .getByText("Position or rates edited", { exact: true })
      .isVisible(),
  );
  refreshed = true;
  await page
    .getByRole("button", { name: "Reload imported position", exact: true })
    .click();
  await page.getByText("Captured baseline matches", { exact: true }).waitFor();
  check(
    "explicit position reload refreshes actual margin and preserves stress horizon",
    (await page.locator("#collateral").inputValue()) === "220" &&
      (await page.getByTestId("funding-periods").innerText()).includes(
        "4 hourly payments",
      ),
  );
  await page.locator("#reduction").fill("100");
  check(
    "healthy proportional full close is closed instead of falsely insolvent",
    (await page.getByTestId("coverage").innerText()).includes("100") &&
      (await page
        .getByRole("heading", {
          name: "Exit fits the visible book.",
          exact: true,
        })
        .isVisible()),
  );
  await page.getByRole("button", { name: "Review model assumptions" }).click();
  check(
    "venue rates are locked until explicitly overridden",
    (await page.locator("#fee").isDisabled()) &&
      (await page.locator("#maintenance").isDisabled()),
  );
  await page.locator("#risk-mode").selectOption("custom");
  await page.locator("#fee").fill("5");
  await page.locator("#maintenance").fill("3");
  await page.getByRole("button", { name: "Apply assumptions" }).click();
  check(
    "custom rates are visibly distinguished from venue rates",
    await page.getByText("Custom risk rates", { exact: true }).isVisible(),
  );
  await page.locator("#quantity").fill("0.001");
  check(
    "below-lot intent exposes constraints without fabricated fills",
    await page
      .getByRole("heading", {
        name: "Order size or price needs adjustment.",
        exact: true,
      })
      .isVisible(),
  );
  check(
    "unorderable intent cannot be copied as an order draft",
    await page
      .getByRole("button", { name: "Copy unsigned IOC draft", exact: true })
      .isDisabled(),
  );
  await page.screenshot({
    path: path.join(output, "venue-order-constraints.png"),
    fullPage: true,
  });
  await page.locator("#quantity").fill("10");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Trim options", exact: true }).click();
  check(
    "mobile comparison exposes every option without horizontal scrolling",
    (await page
      .locator(".table-scroll")
      .evaluate((table) => table.scrollWidth <= table.clientWidth)) &&
      (await page.locator(".mobile-cell-label").first().isVisible()),
  );
  check(
    "venue view has no document overflow on mobile",
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: path.join(output, "venue-mobile.png"),
    fullPage: true,
  });
  const mobileAudit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  check(
    "venue mobile has no detected WCAG A/AA violations",
    mobileAudit.violations.length === 0,
  );
  await writeFile(
    path.join(output, "venue-accessibility.json"),
    JSON.stringify({ desktop: desktopAudit, mobile: mobileAudit }, null, 2),
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("tab", { name: "Venue check", exact: true }).click();
  delayPositions = true;
  const reloadStarted = page.waitForRequest((request) =>
    request.url().includes("/positions?"),
  );
  await page
    .getByRole("button", { name: "Reload imported position", exact: true })
    .click();
  await reloadStarted;
  await page.getByRole("button", { name: "Use fixture", exact: true }).click();
  const reloadFinished = page.waitForResponse((response) =>
    response.url().includes("/positions?"),
  );
  releasePositions();
  await reloadFinished;
  await page.waitForTimeout(200);
  check(
    "late position reload cannot overwrite a newer fixture selection",
    (await page.getByText("Synthetic fixture", { exact: true }).isVisible()) &&
      (await page.locator("#quantity").inputValue()) === "1200",
  );
  delayPositions = false;
  const oldReceipt = await createReceipt(defaultInput(), syntheticBook());
  await page.getByLabel("Import rehearsal JSON").setInputFiles({
    name: "version-one.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(oldReceipt)),
  });
  await page.getByText(/Verified replay · exitweft\/1.0/).waitFor();
  check(
    "old browser-local receipt still uses pinned version-one output",
    (await page.getByTestId("coverage").innerText()).includes("77") &&
      (await page.locator(".venue-panel").count()) === 0,
  );
  await page
    .getByRole("button", { name: "Reset fixture", exact: true })
    .click();
  stalePrices = true;
  await page.getByRole("button", { name: "Refresh live", exact: true }).click();
  await page.locator(".notice.error").waitFor();
  check(
    "stale mark rejects the complete upgrade and retains labeled fixture",
    (await page.getByText("Synthetic fixture", { exact: true }).isVisible()) &&
      (await page.locator(".venue-summary").count()) === 0,
  );
  check("no venue-flow runtime exceptions", errors.length === 0);
  await writeFile(
    path.join(output, "venue-browser-results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        controlledNetworkResponses: true,
        clipboardMocked: true,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ passed: checks.length, checks, errors }, null, 2),
  );
} finally {
  await context.close();
  await browser.close();
}
