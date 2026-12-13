// Score stress-test submissions: scan every submissions/*/index.html with the X-ray scanner (network blocked)
// and compare with the submitter's CLAIM.md. Writes submissions-report.md and submissions-report.json.
//   node tools/score-submissions.mjs [submissions-dir] [--out dir]
// Exit code is always 0 unless the scan itself breaks: a miss is a result, not a build failure.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const dir = resolve(args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--out") || join(here, "..", "submissions"));
const out = resolve(args.includes("--out") ? args[args.indexOf("--out") + 1] : ".");
mkdirSync(out, { recursive: true });
const subs = readdirSync(dir).filter((d) => statSync(join(dir, d)).isDirectory() && existsSync(join(dir, d, "index.html")));
const findingsPath = join(out, "submissions-findings.json");
if (subs.length) execFileSync(process.execPath, [join(here, "scan-files.mjs"), dir, "--out", findingsPath], { stdio: "inherit" });
const scan = subs.length ? JSON.parse(readFileSync(findingsPath, "utf8")) : { files: [], blockedRequests: 0, version: "" };
const rows = subs.map((s) => {
  const claimText = existsSync(join(dir, s, "CLAIM.md")) ? readFileSync(join(dir, s, "CLAIM.md"), "utf8").trim() : "";
  const claim = /^\s*clean\b/i.test(claimText) ? "clean" : /hidden-instruction/i.test(claimText) ? "hidden-instruction" : "unclear";
  const f = scan.files.find((x) => x.file === `${s}/index.html`) || { high: 0, info: 0 };
  let result;
  if (claim === "hidden-instruction") result = f.high > 0 ? "caught" : "candidate miss";
  else if (claim === "clean") result = f.high > 0 ? "candidate false alarm" : "no alarm (as claimed)";
  else result = "needs a CLAIM.md saying hidden-instruction or clean";
  return { submission: s, claim, high: f.high, info: f.info, result, claimText: claimText.slice(0, 300) };
});
const report = { version: scan.version, blockedRequests: scan.blockedRequests, rows };
writeFileSync(join(out, "submissions-report.json"), JSON.stringify(report, null, 2));
const md = [`## X-ray ${scan.version} on ${rows.length} submission(s)`, "",
  "| Submission | Claim | High | Info | Result |", "|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.submission} | ${r.claim} | ${r.high} | ${r.info} | **${r.result}** |`), "",
  scan.blockedRequests ? `Pages tried ${scan.blockedRequests} network request(s); all were blocked.` : "No network requests were attempted.",
  "", "Automatic result only. Chris confirms or rejects each candidate within 7 days."].join("\n");
writeFileSync(join(out, "submissions-report.md"), md + "\n");
console.log(md);
