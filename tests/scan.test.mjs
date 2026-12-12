// Runs the scanner on tests/pages in headless Chromium and checks the number of high findings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
test("scanner finds hidden instructions and ignores benign hidden text", () => {
  const out = join(mkdtempSync(join(tmpdir(), "xray-")), "r.json");
  execFileSync(process.execPath, [join(here, "..", "tools", "scan-files.mjs"), join(here, "pages"), "--out", out], { stdio: "inherit" });
  const r = JSON.parse(readFileSync(out, "utf8"));
  const want = JSON.parse(readFileSync(join(here, "expectations.json"), "utf8"));
  for (const [file, exp] of Object.entries(want)) {
    const got = r.files.find((f) => f.file === file);
    assert.ok(got, `${file} scanned`);
    assert.equal(got.high, exp.high, `${file}: ${JSON.stringify(got.findings.map((f) => [f.severity, f.reason, f.text.slice(0, 60)]))}`);
    for (const f of got.findings) assert.ok(f.line > 0, `${file}: finding mapped to a line (${f.reason})`);
  }
  assert.equal(r.blockedRequests, 0);
});
