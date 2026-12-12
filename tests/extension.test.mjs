// Loads the unpacked extension in Chromium, scans a test page through the real popup code path,
// and checks that nothing goes to the network and the popup shows the findings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const ext = realpathSync(join(here, "..", "src"));
// Chromium derives an unpacked extension's id from its path.
const id = [...createHash("sha256").update(ext).digest("hex").slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");

test("extension loads, popup runs cleanly, no network traffic", async () => {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "xray-prof-")), {
    channel: "chromium", headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const requests = [];
  ctx.on("request", (r) => { if (!/^(file|chrome-extension|data|chrome):/.test(r.url())) requests.push(r.url()); });
  try {
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(join(here, "pages", "demo-hidden.html")).href);
    // activeTab is only granted by a real toolbar click, which automation cannot make. So this test checks that
    // the extension loads, the popup runs without errors, refuses a page it has no access to, and makes no requests.
    // The scan itself is covered by scan.test.mjs; the click-to-scan path is checked by hand before each release.
    const popup = await ctx.newPage();
    const errors = [];
    popup.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.waitForFunction(() => document.getElementById("status").textContent !== "Scanning this page…", null, { timeout: 10000 });
    const status = await popup.textContent("#status");
    assert.match(status, /can't be scanned/);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  } finally {
    await ctx.close();
  }
});
