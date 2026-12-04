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
try {
  await page.goto(base);
  await page.waitForFunction(() => document.fonts.status === "loaded");
  check(
    "default fixture computes 77% coverage",
    (await page.getByTestId("coverage").innerText()).includes("77"),
  );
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
  await page
    .getByLabel("Import rehearsal JSON")
    .setInputFiles({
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
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    check(
      `no document overflow at ${width}px`,
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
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
