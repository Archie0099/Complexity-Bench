#!/usr/bin/env node
/* The one-command health check. Run from the project root:   node verify.js
   1. every logic test   2. the built file exists   3. it matches src/ (no stale build)
   4. the built page works in a real browser, when one is available. Exit code 0 = all good. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const C = { gray: "\x1b[90m", green: "\x1b[32m", red: "\x1b[31m", bold: "\x1b[1m", reset: "\x1b[0m" };

console.log(C.bold + "Complexity Bench - health check" + C.reset);

// 1) the test suite
function suite(pattern) {
  let out = "";
  try { out = execFileSync(process.execPath, ["--test", pattern], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1e8 }); }
  catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  const grab = (word) => { const m = out.match(new RegExp("# " + word + " (\\d+)")); return m ? parseInt(m[1], 10) : 0; };
  return { tests: grab("tests"), pass: grab("pass"), fail: grab("fail"), skipped: grab("skipped"), why: (out.match(/# SKIP (.+)/) || [])[1], failed: [...out.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1]) };
}
const logic = suite("test/*.test.js"), testsOK = logic.fail === 0 && logic.tests > 0;
line(testsOK, "logic tests", `${logic.pass} passed, ${logic.fail} failed`);
logic.failed.forEach((n) => console.log("        " + C.red + "✗ " + n + C.reset));

// 2) dist artifact present
const distPath = path.join(ROOT, "index.html");
const distOK = fs.existsSync(distPath);
line(distOK, "built page", distOK ? `present (${Math.round(fs.statSync(distPath).size / 1024)} KB)` : "missing - run `node build/build.mjs`");

// 3) no engine drift between src and dist
let driftOK = true, driftMsg = "index.html matches src";
if (distOK) {
  try { const { assertNoDrift } = await import("./build/assert-no-drift.mjs"); assertNoDrift(); }
  catch (e) { driftOK = false; driftMsg = e.message; }
} else { driftOK = false; driftMsg = "skipped (no build)"; }
line(driftOK, "stale build?", driftMsg);

// 4) click through the built page in a real browser (needs Node 22+ and Edge/Chrome; optional)
let uiOK = true, uiCount = 0;
if (distOK) {
  const ui = suite("test/browser/ui.test.mjs"); uiOK = ui.fail === 0; uiCount = ui.pass;
  if (ui.skipped && !ui.pass && !ui.fail) console.log(`  - ${"browser tests".padEnd(14)} ${C.gray}skipped: ${ui.why || "not available here"}${C.reset}`);
  else line(uiOK, "browser tests", `${ui.pass} passed, ${ui.fail} failed`);
  ui.failed.forEach((n) => console.log("        " + C.red + "✗ " + n + C.reset));
}

const allOK = testsOK && distOK && driftOK && uiOK;
const count = logic.pass + uiCount + 2;  // tests + dist + drift
console.log();
console.log(allOK
  ? C.green + C.bold + `ALL GOOD ✓ (${count} checks)` + C.reset
  : C.red + C.bold + `FAILURES ✗ - see above` + C.reset);
process.exit(allOK ? 0 : 1);

function line(ok, label, detail) {
  const mark = ok ? C.green + "✓" + C.reset : C.red + "✗" + C.reset;
  console.log(`  ${mark} ${label.padEnd(14)} ${C.gray}${detail}${C.reset}`);
}
