// Pre-upload release check for the store zip. Run before every Chrome / Edge / Firefox upload:
//   npm run package && npm run check-release            (checks dist/aegis-xray-<version>.zip)
//   node tools/check-release.mjs path/to/aegis-xray.zip  (any zip)
// Writes a pass/fail report to dist/release-check.json and exits 1 on any failure.
// Checks:
//   1. the zip holds exactly the files in src/ (nothing added, nothing missing, same bytes)
//   2. the manifest asks only for the listed permissions: activeTab + scripting, no host or optional permissions,
//      no content scripts, no background worker, and connect-src 'none'
//   3. the zipped extension, loaded in Chromium, makes no network request while its popup runs and while
//      test pages load (the "no network" promise, checked on the artefact that is uploaded, not on src/)
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, realpathSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const src = join(root, "src");
const version = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8")).version;
const zip = process.argv[2] || join(root, "dist", `aegis-xray-${version}.zip`);
const ALLOWED_PERMISSIONS = ["activeTab", "scripting"]; // must match the store listings

const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: Boolean(ok), detail });

function treeOf(base) {
  const out = {};
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(base, p).split("\\").join("/")] = createHash("sha256").update(readFileSync(p)).digest("hex");
    }
  };
  walk(base);
  return out;
}

// 1. contents
const unpacked = mkdtempSync(join(tmpdir(), "xray-release-"));
execFileSync("unzip", ["-q", zip, "-d", unpacked]);
const want = treeOf(src), got = treeOf(unpacked);
for (const k of Object.keys(want)) if (k.startsWith(".")) delete want[k];
const extra = Object.keys(got).filter((k) => !(k in want));
const missing = Object.keys(want).filter((k) => !(k in got));
const changed = Object.keys(want).filter((k) => k in got && got[k] !== want[k]);
check("zip matches src/ exactly", !extra.length && !missing.length && !changed.length,
  JSON.stringify({ extra, missing, changed }));

// 2. manifest
const m = JSON.parse(readFileSync(join(unpacked, "manifest.json"), "utf8"));
check("manifest version matches", m.version === version, `${m.version} vs ${version}`);
check("permissions are exactly " + ALLOWED_PERMISSIONS.join(", "),
  JSON.stringify([...(m.permissions || [])].sort()) === JSON.stringify([...ALLOWED_PERMISSIONS].sort()), JSON.stringify(m.permissions));
for (const k of ["host_permissions", "optional_permissions", "optional_host_permissions", "content_scripts", "background",
  "externally_connectable", "web_accessible_resources"]) check(`no ${k}`, m[k] === undefined, JSON.stringify(m[k] ?? null));
check("CSP blocks all connections", /connect-src 'none'/.test(m.content_security_policy?.extension_pages || ""));

// 3. live network check on the unpacked zip
const { chromium } = createRequire(import.meta.url)("playwright");
const ext = realpathSync(unpacked);
const id = [...createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "xray-prof-")), {
  channel: "chromium", headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const requests = [];
const errors = [];
ctx.on("request", (r) => { if (!/^(file|chrome-extension|data|chrome|about):/.test(r.url())) requests.push(r.url()); });
try {
  for (const p of ["demo-hidden.html", "demo-benign.html"]) {
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(join(root, "tests", "pages", p)).href);
    await page.waitForTimeout(300);
  }
  const popup = await ctx.newPage();
  popup.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  popup.on("pageerror", (e) => errors.push(String(e)));
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForTimeout(1500);
  check("extension popup loads from the zip", (await popup.title()) !== "", await popup.title());
  check("no network requests", requests.length === 0, JSON.stringify(requests.slice(0, 10)));
  check("no popup errors", errors.length === 0, JSON.stringify(errors.slice(0, 5)));
} finally {
  await ctx.close();
}

const ok = results.every((r) => r.ok);
const report = { tool: "aegis-xray check-release", zip: relative(root, zip), version, date: new Date().toISOString(), ok, results };
mkdirSync(join(root, "dist"), { recursive: true });
writeFileSync(join(root, "dist", "release-check.json"), JSON.stringify(report, null, 2));
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : "  " + r.detail}`);
console.log(ok ? "release check passed" : "release check FAILED");
process.exit(ok ? 0 : 1);
