// Build entry: turn the modular src/ tree into ONE portable index.html that opens by
// double-click - no server, no npm, no network. Uses only node:fs / node:path / node:child_process.
//
//   node build/build.mjs
//
// It bundles two graphs (the page app from ui/controller.js, and the Web Worker engine from
// engine/worker-harness.js), inlines the CSS, drops both into src/index.html at placeholders,
// node --checks every emitted block, runs self-contained sanity gates, and writes the artifact.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { bundle, readText } from "./inline.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");

function nodeCheck(code, label) {
  const f = path.join(os.tmpdir(), `gb-check-${label}-${process.pid}.js`);
  fs.writeFileSync(f, code, "utf8");
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
  catch (e) { throw new Error(`node --check failed for ${label} bundle:\n${e.stderr ? e.stderr.toString() : e.message}`); }
  finally { fs.rmSync(f, { force: true }); }
}

export function assertNoScriptClose(code, label) {
  if (/<\/script/i.test(code)) throw new Error(`${label} bundle contains a literal </script - would break the HTML host`);
  // The HTML tokenizer also breaks the <script> boundary on `<!--` (script-data-escaped) followed
  // by `<script` (script-data-double-escaped), after which the host </script> stops closing the tag.
  if (/<!--/.test(code)) throw new Error(`${label} bundle contains "<!--" - would trip the HTML script-data-escaped state`);
  if (/<script/i.test(code)) throw new Error(`${label} bundle contains "<script" - would trip the HTML script-data-double-escaped state`);
}

// The whole offline-safety contract, enforced on the FINAL document. Storage (localStorage /
// IndexedDB) is allowed in v2; everything below is a genuinely-external or second-network vector.
export function assertSelfContained(html) {
  const bad = [
    [/<script[^>]+\bsrc\s*=/i, "external <script src=>"],
    [/<link\b/i, "<link> (external stylesheet/resource)"],
    [/\bsrc\s*=\s*["']https?:/i, 'external src="http..."'],
    [/\bsrc\s*=\s*["']\/\//i, "protocol-relative src"],
    [/@import\s/i, "CSS @import"],
    [/\bnew\s+WebSocket\b/i, "WebSocket (second network channel)"],
    [/\bnew\s+EventSource\b/i, "EventSource (second network channel)"],
    [/\bsendBeacon\s*\(/i, "navigator.sendBeacon (second network channel)"],
    [/\b(wss?|ftp):\/\//i, "non-http(s) network URL"],
    [/\bfetch\s*\(\s*["'`]\/\//i, "protocol-relative fetch URL"]
  ];
  for (const [re, msg] of bad) if (re.test(html)) throw new Error(`not self-contained: found ${msg}`);

  // The only network host allowed anywhere in the document is the Anthropic API (the AI layer).
  const hosts = new Set();
  for (const m of html.matchAll(/https?:\/\/([^/\s"'`);]+)/g)) hosts.add(m[1]);
  for (const h of hosts) if (h !== "api.anthropic.com") throw new Error(`unexpected network host in bundle: ${h} (only api.anthropic.com is allowed)`);
}

// Produce the final HTML document WITHOUT writing it (pure). The drift guard re-runs this and
// compares the result byte-for-byte against the committed index.html, so any stale source - engine, app,
// CSS, or the HTML scaffold - is caught, not just the worker engine.
export function renderHtml() {
  const app = bundle(path.join(SRC, "ui", "controller.js"));
  const worker = bundle(path.join(SRC, "engine", "worker-harness.js"));
  const css = readText(path.join(SRC, "styles.css"));
  let html = readText(path.join(SRC, "index.html"));

  assertNoScriptClose(app.code, "app");
  assertNoScriptClose(worker.code, "worker");
  nodeCheck(app.code, "app");
  nodeCheck(worker.code, "worker");

  if (!html.includes("/*{{STYLES}}*/") || !html.includes("/*{{APP}}*/") || !html.includes("/*{{WORKER_SRC}}*/")) {
    throw new Error("src/index.html is missing one of the placeholders: /*{{STYLES}}*/, /*{{APP}}*/, /*{{WORKER_SRC}}*/");
  }
  html = html
    .replace("/*{{STYLES}}*/", () => css)
    .replace("/*{{WORKER_SRC}}*/", () => worker.code)
    .replace("/*{{APP}}*/", () => app.code);

  assertSelfContained(html);
  return { html, app, worker };
}

export function build({ quiet = false } = {}) {
  const { html, app, worker } = renderHtml();
  const outPath = path.join(ROOT, "index.html");
  fs.writeFileSync(outPath, html, "utf8");

  const info = { outPath, bytes: html.length, appModules: app.modules.length, workerModules: worker.modules.length };
  if (!quiet) console.log(`built ${path.relative(ROOT, outPath)} - ${(info.bytes / 1024).toFixed(0)} KB, ${info.appModules} app modules, ${info.workerModules} worker modules`);
  return info;
}

// Run the build when invoked directly: node build/build.mjs
if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  try { build(); }
  catch (e) { console.error("BUILD FAILED:", e.message); process.exit(1); }
}
