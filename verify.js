#!/usr/bin/env node
/* ===========================================================================
   verify.js - the friendly one-command health check for Complexity Bench.
   Run from the project root:   node verify.js

   It (1) runs the full `node --test` suite (engine, analysis, build, share,
       persistence, ai), (2) confirms the dist artifact exists, and (3) checks
       the engine inside dist matches src (no stale build). Exit code 0 = all good.
   =========================================================================== */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const C = { gray: "\x1b[90m", green: "\x1b[32m", red: "\x1b[31m", bold: "\x1b[1m", reset: "\x1b[0m" };

console.log(C.bold + "Complexity Bench - health check" + C.reset);

// 1) the test suite
let out = "";
try { out = execFileSync(process.execPath, ["--test"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
const grab = (re) => { const m = out.match(re); return m ? parseInt(m[1], 10) : 0; };
const tests = grab(/# tests (\d+)/), pass = grab(/# pass (\d+)/), fail = grab(/# fail (\d+)/);
const testsOK = fail === 0 && tests > 0;
line(testsOK, `node --test`, `${pass} passed, ${fail} failed (${tests} tests)`);
if (!testsOK) {
  // surface the failing test names
  for (const m of out.matchAll(/^not ok \d+ - (.+)$/gm)) console.log("        " + C.red + "✗ " + m[1] + C.reset);
}

// 2) built app present
const distPath = path.join(ROOT, "index.html");
const distOK = fs.existsSync(distPath);
line(distOK, "app build", distOK ? `present (${Math.round(fs.statSync(distPath).size / 1024)} KB)` : "missing - run `node build/build.mjs`");

// 3) no drift between the source and the built index.html
let driftOK = true, driftMsg = "built app matches the source";
if (distOK) {
  try { const { assertNoDrift } = await import("./build/assert-no-drift.mjs"); assertNoDrift(); }
  catch (e) { driftOK = false; driftMsg = e.message; }
} else { driftOK = false; driftMsg = "skipped (no build)"; }
line(driftOK, "engine drift", driftMsg);

const allOK = testsOK && distOK && driftOK;
const count = tests + 2;  // tests + dist + drift
console.log();
console.log(allOK
  ? C.green + C.bold + `ALL GOOD ✓ (${count} checks)` + C.reset
  : C.red + C.bold + `FAILURES ✗ - see above` + C.reset);
process.exit(allOK ? 0 : 1);

function line(ok, label, detail) {
  const mark = ok ? C.green + "✓" + C.reset : C.red + "✗" + C.reset;
  console.log(`  ${mark} ${label.padEnd(14)} ${C.gray}${detail}${C.reset}`);
}
