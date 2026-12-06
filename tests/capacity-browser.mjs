import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { verifyCapacityReport } from "../src/capacity.js";

const browser = process.env.CDP_URL
  ? await chromium.connectOverCDP(process.env.CDP_URL)
  : await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addInitScript(() => localStorage.removeItem("exitweft.capacity.v1.SOL.long.80"));
const page = await context.newPage();
const checks = [];
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); };
page.on("pageerror", (error) => { throw error; });

try {
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:5173");
  await page.getByRole("button", { name: "Refresh live", exact: true }).click();
  await page.getByText("Venue snapshot", { exact: true }).waitFor({ timeout: 20_000 });
  check("real Pacifica REST market snapshot is loaded", (await page.locator(".source-label").innerText()) === "Venue snapshot");
  check("untouched sample position is re-centered on the live mark", Number(await page.locator("#entry").inputValue()) !== 148.32 && (await page.getByTestId("coverage").count()) === 1);
  await page.waitForFunction(() => document.querySelectorAll("select[aria-label=Market] option").length > 50, null, { timeout: 20_000 });
  check("live Pacifica market list exposes every perpetual (50+)", (await page.locator("select[aria-label=Market] option").count()) > 50);
  await page.getByLabel("Market").selectOption("FARTCOIN");
  await page.getByText("FARTCOIN-PERP live snapshot loaded", { exact: false }).waitFor({ timeout: 20_000 });
  check("a long-tail market rehearses end to end on live data", /[0-9]/.test(await page.getByTestId("coverage").innerText()) && (await page.locator(".max-slice").innerText()).includes("Largest single order"));
  const midText = (await page.locator(".market-price strong").innerText()).trim();
  const stressedText = (await page.locator(".metrics-strip > div").first().locator("div").nth(1).innerText()).trim();
  check("sub-dollar long-tail prices stay distinct (midpoint vs stressed mark)", midText.startsWith("$0.0") && midText.length >= 6 && !!stressedText && stressedText !== midText);
  await page.locator("#quantity").fill("1234567");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.waitForTimeout(400);
  check("long-tail market with a 7-digit size has no horizontal overflow at 320px", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel("Market").selectOption("SOL");
  await page.getByRole("button", { name: "Refresh live", exact: true }).click();
  await page.getByText("Venue snapshot", { exact: true }).waitFor({ timeout: 20_000 });
  await page.locator(".wallet-address").fill("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM");
  await page.getByRole("button", { name: "Check onchain", exact: true }).click();
  const walletOk = await page.locator(".wallet-result").waitFor({ timeout: 20_000 }).then(() => true, () => false);
  check("onchain wallet check reads real Solana mainnet from the browser", walletOk && (await page.locator(".wallet-result").innerText()).includes("Confirmed at slot"));
  await page.getByRole("tab", { name: "Exit guard", exact: true }).click();
  await page.getByRole("button", { name: "Watch live", exact: true }).click();
  await page.locator(".capacity-state .state-live").waitFor({ timeout: 15_000 });
  check("opt-in Pacifica book WebSocket reaches live state", (await page.locator(".capacity-state .state-live").innerText()).includes("LIVE"));
  await page.waitForFunction(() => {
    const samples = JSON.parse(localStorage.getItem("exitweft.capacity.v1.SOL.long.80") || "[]");
    return samples.length > 0;
  }, { timeout: 20_000 });
  const samples = await page.evaluate(() => JSON.parse(localStorage.getItem("exitweft.capacity.v1.SOL.long.80")));
  const last = samples.at(-1);
  check("live WebSocket event was sampled with its original bid/ask levels", last.book.symbol === "SOL" && last.book.bids.length > 0 && last.book.asks.length > 0 && Number.isFinite(last.capacity.capacity));
  check("visible capacity readout is finite and explicit", /[\d,.]+\s+SOL/.test((await page.locator(".capacity-total > strong").innerText()).replace(/\s+/g, " ")));
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export reproducible history" }).click();
  const download = await downloadPromise;
  const report = JSON.parse(await readFile(await download.path(), "utf8"));
  const replay = await verifyCapacityReport(report);
  check("exported receipt verifies and recomputes every captured book", replay.length === report.payload.samples.length && replay.at(-1).capacity === report.payload.samples.at(-1).capacity.capacity);
  await page.setViewportSize({ width: 390, height: 844 });
  check("mobile monitor has no horizontal overflow", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("button", { name: "Stop watch", exact: true }).click();
  const paused = await page.waitForFunction(() => document.querySelector(".capacity-state strong")?.innerText.includes("PAUSED"), null, { timeout: 5_000 }).then(() => true, () => false);
  check("watch stops and returns to paused state", paused);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("group", { name: "Venue" }).getByRole("button", { name: "Phoenix" }).click();
  await page.getByText("Phoenix SOL-PERP live snapshot loaded", { exact: false }).waitFor({ timeout: 25_000 });
  const verified = await page.getByText("Phoenix program owner", { exact: false }).waitFor({ timeout: 25_000 }).then(() => true, () => false);
  check("Phoenix market account is decoded on Solana under the pinned program and matches the rehearsal's rules", verified && /slot [0-9,]+/.test(await page.locator(".onchain-book").innerText()));
  check("Phoenix rehearsal runs end to end with Phoenix risk rates", (await page.locator(".venue-summary").innerText()).includes("Phoenix risk rates") && /[0-9]/.test(await page.getByTestId("coverage").innerText()));
  check("Phoenix lists its full market set (100+)", (await page.locator("select[aria-label=Market] option").count()) > 100);
  await page.getByRole("tab", { name: "Compare venues" }).click();
  await page.getByRole("button", { name: /on both venues|Compare again/ }).click();
  const cards = await page.locator(".compare-card").first().waitFor({ timeout: 30_000 }).then(() => page.locator(".compare-card").count(), () => 0);
  const grid = cards ? await page.locator(".compare-grid").innerText() : "";
  check("venue comparison rehearses the same position on Pacifica and Phoenix live", cards === 2 && grid.includes("Pacifica") && grid.includes("Phoenix") && /Exit coverage/.test(grid));
  const shared = "#r=" + Buffer.from(JSON.stringify({ v: 1, venue: "phoenix", symbol: "FARTCOIN", side: "short", quantity: 123456, entry: 0.05, collateral: 900, closePct: 40, shockPct: 7.5, removedPct: 55, slippageBps: 60 })).toString("base64url");
  await page.goto((process.env.BASE_URL || "http://127.0.0.1:5173") + "/" + shared);
  await page.getByText("Shared rehearsal opened on live Phoenix FARTCOIN-PERP", { exact: false }).waitFor({ timeout: 25_000 });
  check("a shared link opens its venue, market and scenario on live data", (await page.locator("#quantity").inputValue()) === "123456" && (await page.locator("#liquidity").inputValue()) === "55" && (await page.getByRole("group", { name: "Venue" }).getByRole("button", { name: "Phoenix" }).getAttribute("aria-pressed")) === "true" && !(await page.evaluate(() => location.hash)));
  console.log(JSON.stringify({ passed: checks.length, checks, sampleCount: samples.length, finalCapacity: last.capacity.capacity }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
