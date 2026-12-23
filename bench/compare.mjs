// Old against new, on identical tasks and seeds that were never used for tuning.
//   node bench/compare.mjs <old-root> <new-root>
import path from "node:path";
import { pathToFileURL } from "node:url";
import { score, summary, V2_CLASSES } from "./synthetic.mjs";
import { SNIPPETS, SHAPE } from "./snippets.mjs";
import { expectedFor, agreement } from "../src/analysis/verdict.js";
import { makeRng } from "../src/engine/rng.js";
import { getCatalog } from "../src/engine/engine-entry.js";

const [oldRoot, newRoot = path.join(import.meta.dirname, "..")] = process.argv.slice(2), pct = (x) => (100 * x).toFixed(1) + "%";
const load = async (root) => { const at = (p) => import(pathToFileURL(path.join(path.resolve(root), p)).href); return { E: await at("src/engine/engine-entry.js"), A: await at("src/analysis/analysis-entry.js") }; };
const V = { old: await load(oldRoot), new: await load(newRoot) }, rows = [];
const row = (name, f) => { rows.push({ measure: name, old: f(0), new: f(1) }); console.log(name.padEnd(74), String(f(0)).padStart(9), String(f(1)).padStart(9)); };
const both = async (f) => [await f(V.old, "old"), await f(V.new, "new")];
const right = (fit, want, shape) => { if (!fit) return false; const k = fit.best.key; if (want === "bn" && k === "2n" && fit.best.base === undefined && !("lnC" in fit.best)) return true; return agreement("lnC" in fit.best ? fit.best : k, { key: want, shape }) === "agree"; };   // v2 has no bⁿ class: accept its 2ⁿ

console.log("".padEnd(74), "old".padStart(9), "new".padStart(9));
{ const s = await both(({ A }) => score(A, { cases: 5000, seed: "final-2" })), all = s.map(summary), own = s.map((r) => summary(r.filter((x) => V2_CLASSES.includes(x.key)))), five = s.map((r) => summary(r.filter((x) => x.N >= 5)));
  row("made-up cost functions: names the right class", (i) => pct(all[i].accuracy));
  row("  … counting only classes the old version knows", (i) => pct(own[i].accuracy));
  row("  … with 5 or more sizes", (i) => pct(five[i].accuracy));
  const pure = s.map((r) => summary(r.filter((x) => x.N >= 5 && !x.terms && V2_CLASSES.includes(x.key))));
  row("  … bare textbook curves only, 5 or more sizes", (i) => pct(pure[i].accuracy));
  row("  … when it says it is at least 90% sure, it is wrong", (i) => pct(all[i].wrongWhenSure));
  row("  … gap between stated and actual confidence", (i) => pct(all[i].calibrationError));
  row("  … forecast at 4x the size lands within 10%", (i) => pct(all[i].forecastWithin10));
  const hard = (await both(({ A }) => score(A, { cases: 3000, seed: "final-2", maxTerm: 20 }))).map(summary);
  row("harder: set-up and smaller terms up to 20x the main one: right class", (i) => pct(hard[i].accuracy));
  row("  … when it says it is at least 90% sure, it is wrong", (i) => pct(hard[i].wrongWhenSure)); }

{ const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const c = await both(({ A }) => { const r = makeRng("coverage"); let hit = 0; for (let t = 0; t < 3000; t++) { const f = A.fitSeries([1, 2, 4, 8, 16, 32].map((k) => ({ n: 1000 * k, ops: (1000 * k) ** 2 * Math.exp(0.1 * gauss(r)) })), "ops"); if (f.exponentCI[0] <= 2 && 2 <= f.exponentCI[1]) hit++; } return hit / 3000; });
  row("the “95%” range for the exponent really contains it", (i) => pct(c[i])); }

{ const known = new Set(V.old.E.getCatalog().map((c) => c.id)), cat = getCatalog().filter((c) => known.has(c.id) && c.id !== "interpolation-search"), T = {};
  const r = await both(async ({ E, A }) => { let n = 0, ok = 0, warned = 0;
    for (const c of cat) for (const dist of c.dists ? ["sparse"] : c.distAware ? ["random", "sorted", "reversed", "nearly"] : ["random"]) for (let s = 0; s < 6; s++) {
      if (c.id === "bubble-sort" && dist === "nearly") continue;                                     // truly between two classes
      const out = await E.runBenchmark({ tasks: [{ algoId: c.id, key: "A" }], sizes: c.sizes.filter((x) => c.expectedKey !== "2n" || x <= 20), dist, trials: 3, seed: 90000 + s, timing: false }, {}), pts = out.results[0].points, f = A.fitSeries(pts, "ops"), e = expectedFor(c, dist);
      n++; if (right(f, e.key, e.shape)) ok++; if (A.diagnose(pts, "ops", f).flags.length) warned++;
    } T.n = n; return { ok: ok / n, warned: warned / n }; });
  row("the 30 shared algorithms, all shapes, " + T.n + " runs: right class", (i) => pct(r[i].ok)); row("  … shows a warning although nothing is wrong", (i) => pct(r[i].warned)); }

{ const r = await both(async ({ E, A }, which) => { let ops = 0, ran = 0;
    for (const s of SNIPPETS) { try { const out = await E.runBenchmark({ tasks: [{ custom: true, key: "A", genSrc: s.gen, runSrc: s.src, mutates: true }], sizes: s.sizes, trials: 5, seed: 321, dist: "random", timing: false }, {}); ran++; const f = A.fitSeries(out.results[0].points, "ops"); if (right(f, s.want, SHAPE[s.want])) ops++; } catch { /* could not run it */ } } return { ops, ran }; });
  row("40 ordinary pasted functions: runs at all", (i) => r[i].ran + "/40"); row("  … right class from operations, with no count() added", (i) => r[i].ops + "/40"); }
console.log("\n" + JSON.stringify(rows));
