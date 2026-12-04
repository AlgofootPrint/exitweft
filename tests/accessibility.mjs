import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const output = path.resolve(process.env.EVIDENCE_DIR || "test-results");
await mkdir(output, { recursive: true });
const browser = process.env.CDP_URL
  ? await chromium.connectOverCDP(process.env.CDP_URL)
  : await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
const results = [];
try {
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:5173");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    results.push({
      screen: `rehearsal-${width}`,
      ...(await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()),
    });
  }
  await page.getByRole("button", { name: "How it works", exact: true }).click();
  results.push({
    screen: "mobile-method-dialog",
    ...(await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze()),
  });
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Edit position", exact: true })
    .click();
  await page.getByRole("button", { name: "Review model assumptions" }).click();
  results.push({
    screen: "mobile-assumptions-dialog",
    ...(await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze()),
  });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Import public position" }).click();
  results.push({
    screen: "mobile-position-dialog",
    ...(await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze()),
  });
  await page.keyboard.press("Escape");
  await page.locator("#quantity").focus();
  await page.keyboard.press("Tab");
  const keyboard = await page.evaluate(() => ({
    focusedId: document.activeElement.id,
    outline: getComputedStyle(document.activeElement.parentElement)
      .outlineStyle,
  }));
  await page.screenshot({
    path: path.join(output, "mobile-keyboard-focus.png"),
    fullPage: true,
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reduced = await page.evaluate(
    () =>
      getComputedStyle(document.querySelector(".coverage-track span"))
        .transitionDuration === "0s",
  );
  await writeFile(
    path.join(output, "accessibility-results.json"),
    JSON.stringify({ results, keyboard, reduced }, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        screens: results.map((r) => ({
          screen: r.screen,
          violations: r.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.map((n) => ({
              target: n.target,
              summary: n.failureSummary,
            })),
          })),
          incomplete: r.incomplete.length,
        })),
        keyboard,
        reduced,
      },
      null,
      2,
    ),
  );
  if (results.some((r) => r.violations.length) || !reduced)
    process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
