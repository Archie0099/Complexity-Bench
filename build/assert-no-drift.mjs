// Post-build drift guard. Re-renders the ENTIRE document from src and asserts it is byte-identical
// to the committed index.html - so editing any source (engine, app/ui/ai/analysis, CSS, or the HTML
// scaffold) and forgetting to rebuild is caught loudly instead of shipping a stale artifact.
//
//   node build/assert-no-drift.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHtml } from "./build.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "index.html");
const norm = (s) => s.replace(/\r\n/g, "\n").trim();

export function assertNoDrift() {
  if (!fs.existsSync(DIST)) throw new Error("index.html not found - run `node build/build.mjs` first");
  const distHtml = norm(fs.readFileSync(DIST, "utf8"));
  const fresh = norm(renderHtml().html);
  if (distHtml !== fresh) {
    throw new Error("DRIFT: index.html differs from src/ (engine, app, CSS, or HTML is stale). Rebuild with `node build/build.mjs`.");
  }
  return true;
}

if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  try { assertNoDrift(); console.log("no drift - index.html matches src ✓"); }
  catch (e) { console.error(e.message); process.exit(1); }
}
