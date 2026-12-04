import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
const root = path.resolve(process.argv[2] || ".");
const excluded = new Set([
  "node_modules",
  ".git",
  "test-results",
  "playwright-report",
]);
const privateNames =
  /^(Brain|hackathon|\.agents|research|playbooks|templates|validation|source-winners\.docx|PRIVATE-SYSTEM-README\.md|START-PROMPT\.md)$/i;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /(?:sk-proj-|sk-live-|ghp_)[A-Za-z0-9_-]{20,}/,
  /AKIA[0-9A-Z]{16}/,
];
const issues = [],
  files = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name),
      relative = path.relative(root, full).replaceAll("\\", "/");
    if (privateNames.test(entry.name)) {
      issues.push(`Private path: ${relative}`);
      continue;
    }
    if (excluded.has(entry.name)) continue;
    if (
      entry.name === ".env" ||
      (entry.name.startsWith(".env.") && entry.name !== ".env.example")
    ) {
      issues.push(`Environment file: ${relative}`);
      continue;
    }
    if (entry.isSymbolicLink()) {
      issues.push(`Unreviewed symlink: ${relative}`);
      continue;
    }
    if (entry.isDirectory()) {
      await walk(full);
      continue;
    }
    files.push(relative);
    if (
      /\.(?:js|jsx|mjs|json|html|css|md|txt|svg|yml|yaml)$/.test(entry.name) &&
      (await stat(full)).size < 2_000_000
    ) {
      const source = await readFile(full, "utf8");
      for (const expression of secretPatterns)
        if (expression.test(source))
          issues.push(`Potential credential: ${relative}`);
    }
  }
}
await walk(root);
if (issues.length) {
  console.error(JSON.stringify({ pass: false, issues }, null, 2));
  process.exitCode = 1;
} else
  console.log(
    JSON.stringify(
      {
        pass: true,
        filesReviewed: files.length,
        note: "Automated path and credential scan passed. Human review and Git/history/archive inspection remain required before release.",
      },
      null,
      2,
    ),
  );
