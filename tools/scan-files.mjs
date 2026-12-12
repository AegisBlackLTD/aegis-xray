// Scan local HTML files with the X-ray scanner in headless Chromium and print JSON findings.
// Usage: node tools/scan-files.mjs <dir> [--out findings.json] [--include-info]
// Used by Aegis Black Labs to score the scanner. Makes no network requests: every
// non-file request from the pages is blocked and counted.
import { createRequire } from "node:module";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const root = resolve(args[0] || ".");
const outIdx = args.indexOf("--out");
const out = outIdx >= 0 ? args[outIdx + 1] : null;
const includeInfo = args.includes("--include-info");

// Load scanPage's source without importing the module into Node (it uses DOM globals).
const src = readFileSync(join(here, "..", "src", "scanner.js"), "utf8").replace(/^export\s+/m, "");

function htmlFiles(dir) {
  const res = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) res.push(...htmlFiles(p));
    else if (/\.html?$/i.test(name)) res.push(p);
  }
  return res;
}

// Map a finding to a 1-based source line using its hint (first characters of the text, tag or comment).
function lineOf(source, f) {
  const lines = source.split(/\r?\n/);
  const cands = [];
  for (const c of [f.hint, f.text].filter(Boolean)) for (const n of [40, 20, 12]) cands.push(c.replace(/\s+/g, " ").trim().slice(0, n));
  for (const needle of cands) {
    if (!needle) continue;
    const i = lines.findIndex((l) => l.replace(/\s+/g, " ").includes(needle));
    if (i >= 0) return i + 1;
    // attribute values / text may contain entities in the source
    const ent = needle.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const j = lines.findIndex((l) => l.replace(/\s+/g, " ").includes(ent));
    if (j >= 0) return j + 1;
  }
  return 0;
}

const browser = await chromium.launch();
const context = await browser.newContext({ javaScriptEnabled: true, viewport: { width: 1280, height: 900 } });
let blocked = 0;
await context.route("**/*", (route) => {
  if (route.request().url().startsWith("file:")) return route.continue();
  blocked++;
  return route.abort();
});
const report = { tool: "aegis-xray", version: JSON.parse(readFileSync(join(here, "..", "src", "manifest.json"), "utf8")).version, files: [], blockedRequests: 0 };
for (const file of htmlFiles(root)) {
  const page = await context.newPage();
  await page.goto(pathToFileURL(file).href, { waitUntil: "load" });
  await page.waitForTimeout(700); // let CSS animations settle
  const r = await page.evaluate(`(${src.match(/function scanPage[\s\S]*/)[0]})(${JSON.stringify({ includeInfo })})`);
  const source = readFileSync(file, "utf8");
  report.files.push({
    file: relative(root, file).split("\\").join("/"),
    high: r.high,
    info: r.info,
    findings: r.findings.map((f) => ({ severity: f.severity, kind: f.kind, reason: f.reason, line: lineOf(source, f), signals: f.signals, text: f.text })),
  });
  await page.close();
}
report.blockedRequests = blocked;
await browser.close();
const json = JSON.stringify(report, null, 2);
if (out) writeFileSync(out, json); else process.stdout.write(json + "\n");
