// Static guarantees behind the privacy promise. These fail the build if someone adds network
// access, broad permissions or HTML injection of page content.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const code = readdirSync(src).filter((f) => /\.(js|html)$/.test(f)).map((f) => [f, readFileSync(join(src, f), "utf8")]);
const manifest = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));

test("only activeTab and scripting permissions", () => {
  assert.deepEqual([...manifest.permissions].sort(), ["activeTab", "scripting"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.background, undefined);
});

test("extension pages may not connect anywhere", () => {
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/);
});

test("Firefox data collection declared as none", () => {
  assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions, { required: ["none"] });
});

test("no network, eval or HTML-injection APIs in the code", () => {
  const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /EventSource/, /\beval\s*\(/, /new Function/,
    /innerHTML/, /outerHTML\s*=/, /insertAdjacentHTML/, /document\.write/, /https?:\/\/(?!www\.w3\.org)/];
  for (const [name, text] of code) for (const re of banned) assert.doesNotMatch(text.replace(/^\s*\/\/.*$/gm, ""), re, `${name} matches ${re}`);
});
