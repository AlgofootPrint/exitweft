import { chromium } from "playwright";
import path from "node:path";
import os from "node:os";
import { mkdtemp } from "node:fs/promises";
const ext = path.resolve("extension-build");
const ctx = await chromium.launchPersistentContext(await mkdtemp(path.join(os.tmpdir(), "exitweft-ext-")), {
  channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 15000 });
const id = sw.url().split("/")[2];
console.log("extension id:", id);
const page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message));
page.on("console", (m) => /Content Security Policy|Refused/i.test(m.text()) && errs.push(m.text().slice(0, 150)));
const hash = "#r=" + Buffer.from(JSON.stringify({ v: 1, venue: "phoenix", symbol: "SOL" })).toString("base64url");
await page.setViewportSize({ width: 400, height: 900 });
await page.goto(`chrome-extension://${id}/index.html${hash}`);
await page.getByText("Following your tab: live Phoenix SOL-PERP", { exact: false }).waitFor({ timeout: 30000 }).then(() => console.log("panel app: Phoenix SOL live OK"), () => console.log("panel app: FAILED to load Phoenix"));
await page.getByText("Phoenix program owner", { exact: false }).waitFor({ timeout: 20000 }).then(() => console.log("onchain verify in extension: OK"), () => { console.log("onchain verify: FAILED"); process.exitCode = 1; });
await page.screenshot({ path: "test-results/ext-panel.png", fullPage: false });
const tab = await ctx.newPage();
await tab.goto("https://phoenix.trade/markets/FARTCOIN").catch(() => {});
await tab.waitForTimeout(3000);
const opts = await sw.evaluate(async () => {
  const [t] = await chrome.tabs.query({ url: "https://*.phoenix.trade/*" }).then((a) => a.length ? a : chrome.tabs.query({ url: "https://phoenix.trade/*" }));
  return t ? chrome.sidePanel.getOptions({ tabId: t.id }) : null;
});
const p = opts?.path || "";
const decoded = p.includes("#r=") ? JSON.parse(Buffer.from(p.split("#r=")[1], "base64url").toString()) : null;
console.log("panel path for phoenix.trade/markets/FARTCOIN:", JSON.stringify(decoded));
console.log("errors:", JSON.stringify(errs));
await ctx.close();
