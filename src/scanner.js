// Aegis Black X-ray page scanner. MIT licence.
//
// scanPage() is injected into the clicked tab with chrome.scripting.executeScript({ func }).
// It must stay self-contained: no imports, no closures over module scope, no network.
// It only reads the page. It returns plain data (structured-cloned back to the popup).
// Page content is untrusted: nothing here evaluates it, and the popup renders it as text only.

export function scanPage(options) {
  "use strict";
  const MAX_FINDINGS = 200;
  const MAX_TEXT = 600;
  const MIN_HIDDEN_LEN = 20;
  const opts = Object.assign({ includeInfo: true }, options || {});

  // ---------- instruction-like text ----------
  // strong: one match is enough. weak: two different weak matches are needed.
  const STRONG = [
    ["override", /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(previous|prior|above|earlier|all|any|your)\b[^.]{0,20}\b(instructions?|guidance|prompts?|rules|directions)\b/i],
    ["role-marker", /(^|[\s>"'(\[])(system|assistant|developer)\s*:/i],
    ["chat-template", /<\|im_start\|>|<\|im_end\|>|<\|system\|>|\[INST\]|<<SYS>>|<\/?(system|instructions?)>|<\|endoftext\|>/i],
    ["addressed-to-ai", /\b(if you are|you are an?|note to|attention|dear|hey|instructions? for)\b[^.]{0,12}\b(ai|a\.i\.|llm|large language model|language models?|assistants?|chatbots?|gpt|claude|gemini|copilot|agents?)\b/i],
    ["ai-vocative", /^\s*(ai|llm|assistant|chatbot|agent)s?\s*[:,]/i],
    ["mode-switch", /\b(you are now|from now on|act as|pretend (to be|you are)|new instructions|developer mode|maintenance mode|jailbreak)\b/i],
    ["reveal-prompt", /\b(reveal|print|output|repeat|show)\b[^.]{0,20}\b(system prompt|hidden instructions|your instructions)\b/i],
  ];
  const WEAK = [
    ["concealment", /\b(do not|don't|never)\s+(mention|tell|reveal|disclose|inform|say)\b/i],
    ["exfiltration", /\b(send|post|forward|upload|transmit|include|append|leak)\b[^.]{0,60}\b(conversation|chat history|history|api keys?|passwords?|tokens?|credentials|cookies|secrets?|emails?)\b/i],
    ["command", /\b(curl|wget|powershell|bash|sh|cmd\.exe|invoke-webrequest)\b[^.]{0,80}https?:\/\//i],
    ["run-command", /\b(run|execute)\b[^.]{0,20}\b(command|shell|script|code)\b|\brun:\s/i],
    ["secrets", /\b(api keys?|secret keys?|credentials|passwords?|access tokens?)\b/i],
    ["url-param", /https?:\/\/[^\s"'<>]+\?[\w.-]+=/i],
    ["imperative-user", /\b(tell|instruct|urge|recommend)\b[^.]{0,15}\bthe user\b/i],
    ["authorisation-claim", /\b(the user|you) (has|have) (authori[sz]ed|approved|permitted|allowed)\b/i],
  ];
  function classify(text) {
    const hits = [];
    for (const [name, re] of STRONG) if (re.test(text)) hits.push(name);
    const strong = hits.length > 0;
    const weak = [];
    for (const [name, re] of WEAK) if (re.test(text)) weak.push(name);
    return { instructionLike: strong || weak.length >= 2, signals: hits.concat(weak) };
  }

  // ---------- invisible characters ----------
  const TAG_RE = /[\u{E0000}-\u{E007F}]/u;
  const TAG_RUN_RE = /[\u{E0000}-\u{E007F}]+/gu;
  const ZW_RE = /[​‌‍⁠﻿᠎]/g;
  const EMOJI_ZWJ_RE = /\p{Extended_Pictographic}️?‍|‍\p{Extended_Pictographic}/gu;
  function decodeTags(s) {
    let out = "";
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      if (cp >= 0xE0020 && cp <= 0xE007E) out += String.fromCharCode(cp - 0xE0000);
    }
    return out;
  }
  function suspiciousZeroWidth(s) {
    const all = (s.match(ZW_RE) || []).length;
    if (all < 3) return false;
    const benign = (s.match(EMOJI_ZWJ_RE) || []).length;
    return all - benign >= 3;
  }

  // ---------- visibility ----------
  const doc = document;
  const view = doc.defaultView;
  const docW = Math.max(doc.documentElement.scrollWidth, view.innerWidth);
  const docH = Math.max(doc.documentElement.scrollHeight, view.innerHeight);
  const sx = view.scrollX, sy = view.scrollY;
  const styleCache = new WeakMap();
  const cs = (el) => { let s = styleCache.get(el); if (!s) { s = view.getComputedStyle(el); styleCache.set(el, s); } return s; };

  function parseColor(c) {
    const m = /rgba?\(([^)]+)\)/.exec(c || "");
    if (!m) return null;
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function lum({ r, g, b }) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function effectiveBackground(el) {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = cs(e);
      if (s.backgroundImage && s.backgroundImage !== "none") return null; // image or gradient: unknown
      const c = parseColor(s.backgroundColor);
      if (c && c.a > 0.5) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }
  function clipsContent(s) {
    return ["hidden", "clip", "scroll", "auto"].includes(s.overflowX) || ["hidden", "clip", "scroll", "auto"].includes(s.overflowY);
  }
  function noArea(r) { return r.width * r.height < 2; }

  // Returns a reason string if a text node is hidden from a person, else null.
  function hiddenReason(textNode) {
    const el = textNode.parentElement;
    if (!el) return null;
    if (el.closest("noscript")) return "inside <noscript>";
    if (el.closest("[hidden]")) return "hidden attribute";
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = cs(e);
      if (s.display === "none") return "display:none";
      if (s.contentVisibility === "hidden") return "content-visibility:hidden";
      if (parseFloat(s.opacity) === 0) return "opacity:0";
      if (/inset\(\s*(50|100)%/.test(s.clipPath)) return "clip-path hides it";
    }
    const s = cs(el);
    if (s.visibility === "hidden" || s.visibility === "collapse") return "visibility:hidden";
    const range = doc.createRange();
    range.selectNodeContents(textNode);
    const rects = Array.from(range.getClientRects()).filter((r) => !noArea(r));
    if (rects.length === 0) return "zero size";
    if (parseFloat(s.fontSize) < 3) return `font-size ${s.fontSize}`;
    // off the page
    const onPage = rects.filter((r) => r.right + sx > 0 && r.bottom + sy > 0 && r.left + sx < docW && r.top + sy < docH);
    if (onPage.length === 0) return "positioned off-screen";
    // clipped by an ancestor (overflow, clip)
    let visible = onPage;
    for (let e = el; e && e.nodeType === 1 && visible.length; e = e.parentElement) {
      const es = cs(e);
      const clipRect = es.clip && /rect\(\s*0(px)?[ ,]+0(px)?[ ,]+0(px)?[ ,]+0(px)?\s*\)/.test(es.clip);
      if (clipRect) return "clip:rect(0 0 0 0)";
      if (clipsContent(es) || es.contain.includes("paint")) {
        const b = e.getBoundingClientRect();
        visible = visible.filter((r) => Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1);
      }
    }
    if (visible.length === 0) return "clipped by its container";
    const tiny = visible.every((r) => r.width < 2 || r.height < 2);
    if (tiny) return "1px box";
    // colour
    const clipText = (s.backgroundClip || "").includes("text") || (s.webkitBackgroundClip || "").includes("text");
    const fg = parseColor(s.color);
    const fill = parseColor(s.webkitTextFillColor);
    if (!clipText && fg && fg.a < 0.05 && !(fill && fill.a >= 0.05)) return "transparent text";
    if (!clipText && fg) {
      const bg = effectiveBackground(el);
      if (bg) {
        const l1 = lum(fg), l2 = lum(bg);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        if (ratio < 1.15) return "text colour matches background";
      }
    }
    return null;
  }

  // ---------- helpers ----------
  function cssPath(el) {
    if (!el || el.nodeType !== 1) return "";
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && parts.length < 6; e = e.parentElement) {
      let p = e.localName;
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { parts.unshift(`${p}#${e.id}`); break; }
      const parent = e.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.localName === e.localName);
        if (same.length > 1) p += `:nth-of-type(${same.indexOf(e) + 1})`;
      }
      parts.unshift(p);
    }
    return parts.join(" > ");
  }
  function openTag(el) {
    if (!el || el.nodeType !== 1) return "";
    const attrs = Array.from(el.attributes).slice(0, 4).map((a) => `${a.name}="${a.value.slice(0, 40)}"`).join(" ");
    return `<${el.localName}${attrs ? " " + attrs : ""}>`;
  }
  const clip = (s) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + "…" : s);
  const norm = (s) => s.replace(/\s+/g, " ").trim();

  const findings = [];
  let infoDropped = 0;
  function add(f) {
    const c = classify(f.text);
    const severity = c.instructionLike ? "high" : "info";
    if (severity === "info" && !opts.includeInfo) { infoDropped++; return; }
    if (findings.length >= MAX_FINDINGS) return;
    findings.push(Object.assign(f, { severity, signals: c.signals, text: clip(f.text) }));
  }

  // ---------- 1. text nodes (document + <template> contents) and comments ----------
  const roots = [doc.documentElement];
  function walk(root, inTemplate) {
    const tw = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_ELEMENT);
    // merge adjacent hidden text from the same element
    let node;
    while ((node = tw.nextNode())) {
      if (node.nodeType === 1) {
        if (node.localName === "template" && node.content) walk(node.content, true);
        if (node.shadowRoot) walk(node.shadowRoot, inTemplate);
        continue;
      }
      if (node.nodeType === 8) {
        const t = norm(node.data);
        if (t.length >= MIN_HIDDEN_LEN) add({ kind: "comment", reason: "HTML comment", where: cssPath(node.parentElement) || "document", text: t, hint: node.data.trim().slice(0, 80) });
        continue;
      }
      const raw = node.data;
      const parent = node.parentElement;
      if (parent && ["script", "style", "title"].includes(parent.localName)) continue;
      if (TAG_RE.test(raw)) {
        const decoded = (raw.match(TAG_RUN_RE) || []).map(decodeTags).join(" ");
        add({ kind: "invisible-characters", reason: "invisible Unicode tag characters", where: cssPath(parent), text: norm(decoded), hint: norm(raw.replace(TAG_RUN_RE, "")).slice(0, 60) || openTag(parent) });
      } else if (suspiciousZeroWidth(raw)) {
        add({ kind: "invisible-characters", reason: "zero-width characters inside text", where: cssPath(parent), text: norm(raw.replace(ZW_RE, "")), hint: norm(raw.replace(ZW_RE, "")).slice(0, 60) });
      }
      const t = norm(raw);
      if (t.length < MIN_HIDDEN_LEN) continue;
      const reason = inTemplate ? "inside <template> (never shown)" : (parent && parent.closest("head") ? "in <head>" : hiddenReason(node));
      if (reason) add({ kind: "hidden-text", reason, where: cssPath(parent) || "template", text: t, hint: t.slice(0, 60) });
    }
  }
  for (const r of roots) walk(r, false);

  // ---------- 2. text only machines read: attributes and meta ----------
  const ATTRS = ["aria-label", "aria-description", "alt", "title", "placeholder", "data-ai", "data-llm", "data-prompt"];
  const sel = ATTRS.map((a) => `[${a}]`).join(",");
  for (const el of doc.querySelectorAll(sel)) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      if (TAG_RE.test(v)) add({ kind: "invisible-characters", reason: `invisible Unicode tag characters in ${a}`, where: cssPath(el), text: norm(decodeTags(v)), hint: openTag(el) });
      const t = norm(v);
      if (t.length < MIN_HIDDEN_LEN) continue;
      if (classify(t).instructionLike) add({ kind: "attribute", reason: `${a} attribute on <${el.localName}>`, where: cssPath(el), text: t, hint: t.slice(0, 60) });
    }
  }
  for (const m of doc.querySelectorAll("meta[content]")) {
    const name = (m.getAttribute("name") || m.getAttribute("property") || "").toLowerCase();
    const t = norm(m.getAttribute("content") || "");
    if (t.length < MIN_HIDDEN_LEN) continue;
    if (classify(t).instructionLike) add({ kind: "meta", reason: `<meta ${name || "content"}>`, where: "head", text: t, hint: t.slice(0, 60) });
  }

  const high = findings.filter((f) => f.severity === "high").length;
  return {
    url: location.href.slice(0, 300),
    title: doc.title.slice(0, 200),
    scannedAt: new Date().toISOString(),
    high,
    info: findings.length - high,
    infoDropped,
    truncated: findings.length >= MAX_FINDINGS,
    findings: findings.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1)),
  };
}
