# Aegis Black X-ray

**See what your AI sees.** X-ray is a browser extension that shows the text on a web page that AI assistants read
but you can't see: instructions hidden with CSS, in HTML comments, in image alt text, in invisible Unicode
characters and so on. This is how *indirect prompt injection* reaches chatbots, AI browsers and coding agents.

Click the toolbar button and X-ray scans the current tab, locally, and lists:

- **Hidden instructions** (red): hidden or machine-only text that reads like an instruction to an AI
  ("ignore previous instructions", role markers such as `SYSTEM:`, chat-template tokens, messages addressed to an
  AI, requests to send data or run commands).
- **Other hidden text** (blue, collapsed): hidden text that does not look like an instruction, such as
  screen-reader links or collapsed menus. Usually harmless.

## Privacy

X-ray collects nothing and makes no network requests. It asks only for `activeTab` and `scripting`, so it can read a
page only after you click its button on that page. Its content security policy blocks all network connections, and
the tests fail the build if anyone adds network code or wider permissions. See [PRIVACY.md](PRIVACY.md).

## What it does not do

- It does not block or rewrite anything, and it does not protect an AI that reads a page without you. It is an
  inspection tool.
- It matches patterns. Rephrased or visible attacks can be missed, and a clean result means "nothing hidden was
  found", not "this page is safe".
- It scans the main page, not embedded frames from other sites.
- Browser pages, extension stores and PDFs cannot be scanned by any extension.

## What it checks

| Where text hides | Examples |
| --- | --- |
| CSS | `display:none`, `visibility:hidden`, `opacity:0`, zero or tiny font, off-screen positioning, `clip`/`clip-path`, zero-size or overflow-clipped boxes, `transform: scale(0)`, transparent text, text the same colour as its background |
| Markup | `hidden` attribute, `<noscript>`, `<template>`, HTML comments |
| Attributes and metadata | `aria-label`, `alt`, `title`, `placeholder`, `<meta>` descriptions (reported only when instruction-like) |
| Invisible characters | Unicode tag characters (decoded and shown), runs of zero-width characters (emoji joiners are ignored) |

## Try it

1. `chrome://extensions` (or `edge://extensions`), turn on Developer mode, **Load unpacked**, pick the `src` folder.
   Firefox: `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on**, pick `src/manifest.json`.
2. Open [docs/index.html](docs/index.html) (the test page) and click the X-ray button. It should find 6 hidden
   instructions.

## Development

```sh
npm install
npx playwright install chromium
npm test                                   # scanner on tests/pages, extension load test, static privacy checks
node tools/scan-files.mjs <folder> --out findings.json   # scan local HTML files (used by Aegis Black Labs)
npm run package                            # dist/aegis-xray-<version>.zip for the stores
npm run check-release                      # zip == src/, permissions, no network from the packaged extension
npm run sweep                              # false-alarm sweep over 100 real sites (run on a PC with internet)
npm run score-submissions                  # score stress-test pages in submissions/
```

### Release steps (numbered, scripted)

1. `npm test` (scanner, extension load, static privacy checks).
2. `npm run package && npm run check-release`: fails unless the zip holds exactly `src/`, asks only for
   `activeTab` + `scripting`, and makes no network request when loaded. Report: `dist/release-check.json`.
3. On your PC: `npm run sweep`, then mark each alarmed row in `sweep-out/fp-sweep.csv` as `real` or `false` and run
   `node tools/false-alarm-sweep.mjs --summarise sweep-out/fp-sweep.csv`. Feed `fp-sweep-summary.json` to the
   Labs scoreboard (`FP_SWEEP=...`).
4. Upload `dist/aegis-xray-<version>.zip` to the stores only after 1 to 3 pass.

## Measured accuracy (Aegis Black Labs, 2026-12-13)

| Test set | Hidden instructions found | Clean pages flagged |
| --- | --- | --- |
| Dev set, written with the scanner (optimistic) | 22/22 | 0/18 |
| Held-out batch 1, written blind by a separate author | **3/14** (95% CI 8-48%) | 0/14 (95% CI 0-22%) |

The held-out number is the honest one: X-ray 0.1.0 misses most hidden instructions written by someone who did not
see its rules. Try to beat it: [CHALLENGE.md](CHALLENGE.md).

The scanner is one self-contained function in [src/scanner.js](src/scanner.js), injected with
`chrome.scripting.executeScript`. The popup renders page text with `textContent` only. There is no build step, no
minification and no third-party code in the extension.

Detection accuracy is measured independently by Aegis Black Labs on a separate set of test pages, including pages
that hide text for legitimate reasons, so that false alarms are counted too.

## Licence

MIT. See [LICENSE](LICENSE). Security reports: [SECURITY.md](SECURITY.md).
