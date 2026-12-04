import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const evidence = path.resolve(process.env.EVIDENCE_DIR || "test-results");
await mkdir(evidence, { recursive: true });
const browser = process.env.CDP_URL
  ? await chromium.connectOverCDP(process.env.CDP_URL)
  : await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "reduce",
});
const page = await context.newPage();
const requests = [],
  failures = [];
page.on("requestfailed", (r) =>
  failures.push({ url: r.url(), error: r.failure()?.errorText }),
);
page.on("response", async (r) => {
  if (r.url().includes("api.pacifica.fi")) {
    try {
      requests.push({
        url: r.url(),
        status: r.status(),
        payload: await r.json(),
      });
    } catch {}
  }
});
try {
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:5173");
  await page.getByRole("button", { name: "Refresh live", exact: true }).click();
  await page
    .getByRole("button", { name: "Refresh live", exact: true })
    .waitFor({ timeout: 20000 });
  await page.waitForFunction(
    () => !document.querySelector(".refresh")?.disabled,
    { timeout: 20000 },
  );
  const status = await page.locator(".notice").innerText();
  const source = await page.locator(".source-label").innerText();
  await page.screenshot({
    path: path.join(evidence, "desktop-real-live.png"),
    fullPage: true,
  });
  const live =
    source === "Venue snapshot" &&
    requests.some((r) => r.status === 200 && r.payload.success);
  await writeFile(
    path.join(evidence, "live-results.json"),
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        live,
        status,
        source,
        requests,
        failures,
        intercepted: false,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      {
        live,
        source,
        status,
        statuses: requests.map((r) => r.status),
        failures,
      },
      null,
      2,
    ),
  );
  if (!live) process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
