// Times the whole library in a REAL browser worker, with any version's own engine, and saves every raw
// sample so that estimators and versions can be compared on identical data.
//   node bench/browser-timing.mjs <repo-root> <out.json> [passes]
//   SIZES_FROM=<other-root>  use that version's default sizes (and only its algorithms), for a like-for-like race
//   SEED0=<n>                first seed
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launch } from "../test/browser/cdp.mjs";

const [root, outFile, passes = "1"] = process.argv.slice(2);
const mod = (p) => import(pathToFileURL(path.join(path.resolve(root), p)).href);
const { bundle } = await mod("build/inline.mjs"), { getCatalog } = await mod("src/engine/engine-entry.js"), A = await mod("src/analysis/analysis-entry.js");
const worker = bundle(path.join(path.resolve(root), "src/engine/worker-harness.js")).code;
const only = (process.env.ONLY || "").split(",").filter(Boolean);
const ref = process.env.SIZES_FROM ? Object.fromEntries((await import(pathToFileURL(path.join(path.resolve(process.env.SIZES_FROM), "src/engine/engine-entry.js")).href)).getCatalog().map((c) => [c.id, c.sizes])) : null;
const B = await launch(), page = await B.page(), out = [];
await page.goto("data:text/html,<title>timing</title>");
await page.eval((src) => { window.runOne = (config) => new Promise((res, rej) => { const w = new Worker(URL.createObjectURL(new Blob([src], { type: "application/javascript" }))); w.onmessage = (e) => { if (e.data.type === "done") { w.terminate(); res(e.data.results); } if (e.data.type === "error") { w.terminate(); rej(new Error(e.data.message)); } }; w.postMessage({ type: "run", id: 1, config }); }); }, worker);
for (let pass = 0; pass < Number(passes); pass++) for (const c of getCatalog()) {
  if ((only.length && !only.includes(c.id)) || (ref && !ref[c.id]) || (ref && c.id === "interpolation-search")) continue;   // (that one was redefined)
  for (const dist of c.dists || (c.distAware && ["insertion-sort", "quicksort-firstpivot"].includes(c.id) ? ["random", "sorted"] : ["random"])) {
    const t0 = Date.now();
    const res = await page.eval((cfg) => window.runOne(cfg), { tasks: [{ algoId: c.id, key: "A" }], sizes: ref ? ref[c.id] : c.sizes, dist, trials: 7, seed: Number(process.env.SEED0 || 100) + pass });
    out.push({ id: c.id, dist, pass, wall: Date.now() - t0, expected: A.expectedFor(c, dist), points: res[0].points });
    process.stdout.write(".");
  }
}
await B.close();
fs.writeFileSync(outFile, JSON.stringify(out)); console.log(" " + out.length + " runs, " + (out.reduce((s, r) => s + r.wall, 0) / 1000).toFixed(1) + " s total");
