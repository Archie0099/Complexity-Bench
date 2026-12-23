// Scores the files written by browser-timing.mjs, each with its own version's classifier.
//   node bench/score-timing.mjs <old-root> <new-root> <old.json,…> <new.json,…>
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expectedFor, agreement } from "../src/analysis/verdict.js";
import { getCatalog } from "../src/engine/engine-entry.js";
const [oldRoot, newRoot, oldFiles, newFiles] = process.argv.slice(2), meta = Object.fromEntries(getCatalog().map((c) => [c.id, c]));
const slope = (p) => { const x = p.map((q) => Math.log(q.n)), y = p.map((q) => Math.log(q.time)), mx = x.reduce((a, b) => a + b) / x.length, my = y.reduce((a, b) => a + b) / y.length; return x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0); };
for (const [name, root, files] of [["old", oldRoot, oldFiles], ["new", newRoot, newFiles]]) {
  const A = await import(pathToFileURL(path.join(path.resolve(root), "src/analysis/analysis-entry.js")).href), runs = files.split(",").flatMap((f) => JSON.parse(fs.readFileSync(f))), n = { agree: 0, close: 0, diff: 0 }; let sure = 0, wrong = 0, zero = 0, points = 0; const bad = [], linear = [];
  for (const r of runs) {
    const e = expectedFor(meta[r.id], r.dist), f = A.fitSeries(r.points, "time"); points += r.points.length; zero += r.points.filter((p) => !(p.time > 0)).length;
    let a = f ? agreement("lnC" in f.best ? f.best : f.best.key, e) : "diff"; if (name === "old" && f && e.key === "bn" && f.best.key === "2n") a = "agree";
    n[a]++; if (f && f.confidence >= 0.9) { sure++; if (a === "diff") wrong++; } if (a === "diff") bad.push(r.id + "/" + r.dist + "→" + (f ? f.best.key : "none"));
    if (["array-sum", "reverse-array", "linear-search", "kmp-search", "binary-counter-increment"].includes(r.id)) linear.push(Math.abs(slope(r.points.filter((p) => p.time > 0)) - 1));
  }
  console.log(`${name}: ${runs.length} runs | right ${n.agree}, off by a log factor ${n.close}, wrong ${n.diff} | sure in ${sure}, of which wrong ${wrong} | zero readings ${zero}/${points} | simple linear loops: exponent off by ${(linear.reduce((a, b) => a + b, 0) / linear.length).toFixed(3)} on average | total ${(runs.reduce((s, r) => s + r.wall, 0) / 1000).toFixed(0)} s\n   wrong: ${bad.join(", ")}`);
}
