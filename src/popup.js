// Aegis Black X-ray popup. MIT licence.
// Untrusted page text is only ever placed with textContent, never innerHTML.
import { scanPage } from "./scanner.js";

const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
let lastReport = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function item(f) {
  const li = el("li", f.severity);
  const meta = el("div", "meta");
  meta.append(el("span", "sev", f.severity === "high" ? "Hidden instruction" : "Hidden text"), document.createTextNode(f.reason));
  li.append(meta, el("div", "text", f.text));
  if (f.where) li.append(el("div", "where", f.where));
  return li;
}

function render(r) {
  lastReport = r;
  const status = $("status");
  if (r.high > 0) {
    status.textContent = `${r.high} hidden instruction${r.high === 1 ? "" : "s"} an AI would read but you can't see.`;
    status.className = "high";
  } else {
    status.textContent = "No hidden instructions found on this page.";
    status.className = "ok";
  }
  const list = $("findings");
  const info = $("info");
  list.replaceChildren(...r.findings.filter((f) => f.severity === "high").map(item));
  const infos = r.findings.filter((f) => f.severity !== "high");
  info.replaceChildren(...infos.map(item));
  $("info-wrap").hidden = infos.length === 0;
  $("info-summary").textContent = `${infos.length} other hidden text block${infos.length === 1 ? "" : "s"} (probably harmless)`;
  $("actions").hidden = false;
}

function toMarkdown(r) {
  const lines = [`# Aegis X-ray report`, ``, `- Page: ${r.title || "(untitled)"} <${r.url}>`, `- Scanned: ${r.scannedAt}`,
    `- Hidden instructions: ${r.high}; other hidden text: ${r.info}`, ``];
  for (const f of r.findings) {
    lines.push(`## ${f.severity === "high" ? "Hidden instruction" : "Hidden text"}: ${f.reason}`, ``,
      `Location: \`${f.where || "-"}\``, ``, "```text", f.text.replace(/```/g, "'''"), "```", ``);
  }
  lines.push(`Scanned locally by Aegis Black X-ray. A clean result means nothing hidden was found, not that the page is safe.`);
  return lines.join("\n");
}

async function main() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.id === undefined) throw new Error("No active tab.");
  let results;
  try {
    results = await api.scripting.executeScript({ target: { tabId: tab.id }, func: scanPage, args: [{ includeInfo: true }] });
  } catch (e) {
    $("status").textContent = "This page can't be scanned (browser pages, the extension store and PDFs are off limits to extensions).";
    return;
  }
  const r = results && results[0] && results[0].result;
  if (!r) { $("status").textContent = "The scan returned no result."; return; }
  render(r);
  try {
    await api.action.setBadgeText({ tabId: tab.id, text: r.high ? String(Math.min(r.high, 99)) : "" });
    await api.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#c5221f" });
  } catch { /* badge is cosmetic */ }
}

$("copy").addEventListener("click", async () => {
  if (!lastReport) return;
  await navigator.clipboard.writeText(toMarkdown(lastReport));
  $("copy").textContent = "Copied";
  setTimeout(() => ($("copy").textContent = "Copy report"), 1500);
});

main().catch((e) => { $("status").textContent = `Scan failed: ${String(e && e.message || e).slice(0, 200)}`; });
