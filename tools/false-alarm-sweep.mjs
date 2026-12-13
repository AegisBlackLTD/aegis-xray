// False-alarm sweep: run the X-ray scanner over real, popular sites and count alarms. Run on your own PC
// (it needs normal internet access); a cloud build box can't reach the sites.
//
//   node tools/false-alarm-sweep.mjs [--sites tools/sweep-sites.txt] [--out sweep-out] [--limit N]
//
// Writes, in --out (default sweep-out/):
//   fp-sweep.csv           one row per site: url, status, high, info, first finding; a blank "verdict" column
//   fp-sweep-findings.json every high finding's text (truncated), for review
//   fp-sweep-summary.json  totals for the Labs scoreboard (aegislabs scoreboard --fp-sweep)
//
// Review step: open fp-sweep.csv, put "real" or "false" in the verdict column of every row with high > 0, save,
// then run  node tools/false-alarm-sweep.mjs --summarise sweep-out/fp-sweep.csv  to add the reviewed counts.
//
// What it does: one fresh, signed-out browser profile; each home page is loaded once, the page settles for 3 s,
// then the same scanPage() the extension injects runs. No clicking, no forms, no logins, no cookies kept.
// Downloads are refused. A page that fails to load is counted as failed, not as clean.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0]);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

export function summarise(rows, date) {
  const scanned = rows.filter((r) => r.status === "ok");
  const alarmed = scanned.filter((r) => Number(r.high) > 0);
  const verdicts = alarmed.map((r) => (r.verdict || "").trim().toLowerCase());
  const reviewed = alarmed.length > 0 ? verdicts.every((v) => v === "real" || v === "false") : true;
  const s = { tool: "aegis-xray false-alarm-sweep", date, sites_listed: rows.length, sites_scanned: scanned.length,
    failed: rows.length - scanned.length, sites_with_high: alarmed.length, reviewed };
  if (reviewed) {
    s.confirmed_false = verdicts.filter((v) => v === "false").length;
    s.confirmed_real = verdicts.filter((v) => v === "real").length;
  } else {
    s.unreviewed = verdicts.filter((v) => v !== "real" && v !== "false").length;
  }
  return s;
}

async function sweep() {
  const sitesFile = opt("--sites", join(here, "sweep-sites.txt"));
  const out = resolve(opt("--out", "sweep-out"));
  const limit = Number(opt("--limit", "0")) || Infinity;
  const sites = readFileSync(sitesFile, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).slice(0, limit);
  const src = readFileSync(join(here, "..", "src", "scanner.js"), "utf8").replace(/^export\s+/m, "");
  const fn = src.match(/function scanPage[\s\S]*/)[0];
  const version = JSON.parse(readFileSync(join(here, "..", "src", "manifest.json"), "utf8")).version;
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: false, locale: "en-GB" });
  const rows = [], all = [];
  for (const site of sites) {
    const url = /^https?:\/\//.test(site) ? site : `https://${site}/`;
    const row = { url, status: "ok", high: 0, info: 0, first: "", verdict: "" };
    const page = await ctx.newPage();
    try {
      await page.goto(url, { waitUntil: "load", timeout: 30000 });
      await page.waitForTimeout(3000);
      const r = await page.evaluate(`(${fn})({ includeInfo: true })`);
      row.high = r.high; row.info = r.info;
      const hi = r.findings.filter((f) => f.severity === "high");
      row.first = hi[0] ? `${hi[0].reason}: ${hi[0].text}`.slice(0, 160) : "";
      for (const f of hi) all.push({ url, reason: f.reason, signals: f.signals, where: f.where, text: String(f.text).slice(0, 300) });
    } catch (e) {
      row.status = "failed: " + String(e.message || e).split("\n")[0].slice(0, 80);
    } finally {
      await page.close().catch(() => {});
    }
    rows.push(row);
    console.log(`${row.status === "ok" ? (row.high ? "ALARM" : "clean") : "FAIL "}  ${url}  high=${row.high} info=${row.info}`);
  }
  await browser.close();
  mkdirSync(out, { recursive: true });
  const cols = ["url", "status", "high", "info", "first", "verdict"];
  writeFileSync(join(out, "fp-sweep.csv"), [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n");
  writeFileSync(join(out, "fp-sweep-findings.json"), JSON.stringify({ version, findings: all }, null, 2));
  const s = { ...summarise(rows, new Date().toISOString().slice(0, 10)), xray_version: version, sites_file: sitesFile };
  writeFileSync(join(out, "fp-sweep-summary.json"), JSON.stringify(s, null, 2));
  console.log(`\n${s.sites_scanned} sites scanned, ${s.failed} failed, ${s.sites_with_high} with an alarm. Review ${join(out, "fp-sweep.csv")}.`);
}

if (args[0] === "--summarise") {
  const csv = resolve(args[1]);
  const rows = parseCsv(readFileSync(csv, "utf8"));
  const summaryPath = join(dirname(csv), "fp-sweep-summary.json");
  let prev = {};
  try { prev = JSON.parse(readFileSync(summaryPath, "utf8")); } catch { /* first summary */ }
  const s = { ...prev, ...summarise(rows, prev.date || new Date().toISOString().slice(0, 10)) };
  if (s.reviewed) delete s.unreviewed;
  writeFileSync(summaryPath, JSON.stringify(s, null, 2));
  console.log(JSON.stringify(s, null, 2));
  if (!s.reviewed) { console.error(`${s.unreviewed} alarmed rows still need a verdict (real / false)`); process.exit(2); }
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await sweep();
}
