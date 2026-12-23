import test from "node:test";
import assert from "node:assert/strict";
import { getCatalog, runBenchmark } from "../src/engine/engine-entry.js";
import {
  fitSeries, predictAt, confidenceBand, evaluate, growthStep, diagnose, separatingSize, whyNoFit,
  expectedFor, expectedSpaceFor, agreement, plainReading, formulaText, forecast, perOpSeries, compareSeries, rankSeries, logBasis
} from "../src/analysis/analysis-entry.js";
import { makeRng } from "../src/engine/rng.js";
import { score, summary, V2_CLASSES } from "../bench/synthetic.mjs";
import { linreg } from "../src/analysis/stats.js";

// ---------- synthetic exact curves ----------
const SIZES = [1000, 2000, 4000, 8000, 16000, 32000];
const synth = (f, sizes = SIZES, c = 1) => sizes.map((n) => ({ n, ops: c * f(n) }));
const CURVES = {
  "1": () => 5,
  "loglogn": (n) => Math.log2(Math.log2(n)),
  "logn": (n) => Math.log2(n),
  "n": (n) => n,
  "nlogn": (n) => n * Math.log2(n),
  "sqrtn": (n) => Math.sqrt(n),
  "nsqrtn": (n) => n * Math.sqrt(n),
  "n2logn": (n) => n * n * Math.log2(n),
  "nk": (n) => Math.pow(n, 1.3),
  "n2": (n) => n * n,
  "n3": (n) => n * n * n,
  "2n": (n) => Math.pow(2, n),
  "n2n": (n) => n * Math.pow(2, n),
  "bn": (n) => Math.pow(1.618, n),
  "fact": (n) => { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; }
};
const EXPO = { "2n": 1, "n2n": 1, "bn": 1 };

test("exact synthetic curves classify to the right class with high confidence", () => {
  for (const key of Object.keys(CURVES)) {
    const sizes = EXPO[key] ? [10, 12, 14, 16, 18, 20, 22] : key === "fact" ? [4, 5, 6, 7, 8, 9, 10] : SIZES;
    const pts = synth(CURVES[key], sizes, 3);
    const fit = fitSeries(pts, "ops");
    assert.ok(fit, `${key}: fit produced`);
    assert.equal(fit.best.key, key, `${key} -> got ${fit.best.key}`);
    assert.ok(fit.confidence > 0.6, `${key}: confidence ${fit.confidence.toFixed(2)} should be high`);
  }
});

test("empirical exponent and its CI bracket the truth for power laws", () => {
  const cases = [["n", 1], ["n2", 2], ["n3", 3]];
  for (const [key, kTrue] of cases) {
    const fit = fitSeries(synth(CURVES[key], SIZES, 7), "ops");
    assert.ok(Math.abs(fit.exponent - kTrue) < 0.05, `${key}: k≈${fit.exponent.toFixed(3)}`);
    assert.ok(fit.exponentCI[0] <= kTrue && kTrue <= fit.exponentCI[1], `${key}: CI brackets ${kTrue}`);
  }
});

test("linreg returns slope 0 (not float-cancellation garbage) for identical x", () => {
  assert.equal(linreg([5, 5, 5], [1, 2, 4]).slope, 0);
  assert.equal(linreg([Math.log(8), Math.log(8), Math.log(8)], [0, 1, 2]).slope, 0);
});

test("fit and diagnostics are invariant to input point order", () => {
  const pts = SIZES.map((n) => ({ n, ops: 3 * n * n }));
  const asc = fitSeries(pts, "ops");
  const desc = fitSeries(pts.slice().reverse(), "ops");
  assert.equal(asc.best.key, desc.best.key);
  assert.ok(Math.abs(asc.exponent - desc.exponent) < 1e-9);
  const dAsc = diagnose(pts, "ops"), dDesc = diagnose(pts.slice().reverse(), "ops");
  assert.deepEqual(dAsc.flags.map((f) => f.type).sort(), dDesc.flags.map((f) => f.type).sort());
});

test("verdict helpers behave and never throw", () => {
  assert.equal(expectedFor({ id: "insertion-sort", expectedKey: "n2" }, "sorted").key, "n");
  assert.equal(expectedFor({ id: "insertion-sort", expectedKey: "n2" }, "reversed").key, "n2");
  assert.equal(expectedFor({ id: "bfs", expectedKey: "n" }, "dense").key, "n2");
  assert.equal(agreement("n2", "n2"), "agree");
  assert.equal(agreement("n", "nlogn"), "close", "a log factor apart really is hard to separate");
  assert.equal(agreement("nlogn", "n2"), "diff", "n log n vs n² is not a near miss");
  assert.equal(agreement("n", "n2"), "diff");

  const fit = fitSeries(synth(CURVES.n2, SIZES, 3), "ops");
  assert.ok(plainReading(fit).length > 20);
  const fc = forecast(fit);
  assert.equal(fc.atN, 320000);
  assert.ok(Math.abs(fc.value / (3 * 320000 * 320000) - 1) < 0.05, "forecast uses the fitted model");
  assert.equal(forecast(fitSeries(synth(CURVES["2n"], [10, 12, 14, 16, 18, 20], 1), "ops")).intractable, true);

  assert.equal(expectedFor({ id: "quicksort-firstpivot", expectedKey: "nlogn" }, "nearly").key, "n2");
  assert.equal(expectedSpaceFor({ id: "quicksort-firstpivot", spaceKey: "logn" }, "nearly").key, "n");
  assert.equal(expectedFor({ id: "fib-naive", expectedKey: "bn", expectedShape: 1.618 }).label, "O(1.62ⁿ)");
  assert.ok(Math.abs(predictAt(fit, 1000) - 3 * 1000 * 1000) / (3e6) < 0.05);
});

// ---------- real engine -> fit: the full pipeline on every algorithm ----------
const catalog = getCatalog();
const byId = Object.fromEntries(catalog.map((c) => [c.id, c]));
async function classify(id, { dist = "random", metric = "ops", sizes, trials = 7, seed = 42 } = {}) {
  const meta = byId[id];
  const out = await runBenchmark({ tasks: [{ algoId: id, key: "A" }], sizes: sizes || meta.sizes, dist, trials, seed, timing: false }, {});
  const fit = fitSeries(out.results[0].points, metric);
  return { fit, points: out.results[0].points };
}

test("operation-count classification is correct for all algorithms", async () => {
  const expect = {
    "array-sum": "n", "pairsum-nested": "n2", "pairsum-hash": "n", "reverse-array": "n", "prefix-sum-query": "n",
    "linear-search": "n", "binary-search": "logn", "hashset-lookup": "1", "hashset-build": "n",
    "bubble-sort": "n2", "insertion-sort": "n2", "selection-sort": "n2", "merge-sort": "nlogn",
    "quicksort": "nlogn", "quicksort-firstpivot": "nlogn", "heap-sort": "nlogn", "counting-sort": "n",
    "fib-naive": "bn", "fib-memo": "n", "hanoi": "2n", "subset-sum-bruteforce": "2n", "matmul-naive": "n3",
    "bfs": "n", "dfs": "n", "dijkstra-binheap": "nlogn", "substring-naive": "n2", "kmp-search": "n",
    "radix-sort": "n", "quickselect": "n", "bst-insert": "nlogn", "permutations": "fact", "subsets-bitmask": "n2n", "topological-sort": "n",
    "floyd-warshall": "n3", "union-find": "n", "lcs-dp": "n2", "prime-trial-division": "sqrtn", "fast-power": "logn", "sieve": "nloglogn", "karatsuba": "nk",
    "dynamic-array-push": "n", "dynamic-array-push-naive": "n2", "binary-counter-increment": "n"
  };
  for (const [id, want] of Object.entries(expect)) {
    const { fit } = await classify(id);
    assert.ok(fit, `${id}: produced a fit`);
    assert.equal(fit.best.key, want, `${id} -> ${fit.best.key} (want ${want})`);
  }
  assert.equal(Object.keys(expect).length + 1, catalog.length, "every algorithm is covered");
  // interpolation search is the deliberately near-flat case: any sub-logarithmic class is acceptable
  const { fit: interp } = await classify("interpolation-search");
  assert.ok(["loglogn", "logn", "1"].includes(interp.best.key), `interpolation -> ${interp.best.key}`);
});

test("input shape moves the measured class (same algorithm, different complexity)", async () => {
  assert.equal((await classify("insertion-sort", { dist: "sorted" })).fit.best.key, "n");
  assert.equal((await classify("insertion-sort", { dist: "reversed" })).fit.best.key, "n2");
  assert.equal((await classify("bubble-sort", { dist: "sorted" })).fit.best.key, "n");
  assert.equal((await classify("quicksort-firstpivot", { dist: "sorted" })).fit.best.key, "n2");
  assert.equal((await classify("quicksort-firstpivot", { dist: "reversed" })).fit.best.key, "n2");
  for (const dist of ["random", "sorted", "reversed"]) {
    assert.equal((await classify("merge-sort", { dist })).fit.best.key, "nlogn", `merge-sort stays nlogn on ${dist}`);
  }
  assert.equal((await classify("bfs", { dist: "sparse" })).fit.best.key, "n");
  assert.equal((await classify("bfs", { dist: "dense" })).fit.best.key, "n2");
});

test("nearly-sorted input is near-best-case (NOT O(n²)) for insertion/bubble sort", async () => {
  // the "nearly" generator now does local adjacent swaps, so these are genuinely near-sorted:
  // insertion sort is cleanly O(n); bubble sort lands just above linear (n or n log n), never n².
  const ins = (await classify("insertion-sort", { dist: "nearly" })).fit.best.key;
  const bub = (await classify("bubble-sort", { dist: "nearly" })).fit.best.key;
  assert.equal(ins, "n", "insertion sort is O(n) on nearly-sorted");
  assert.ok(["n", "nlogn"].includes(bub), "bubble sort is near-linear (not O(n²)) on nearly-sorted: " + bub);
  // expected (O(n)) and measured are equal-or-adjacent, so the verdict is never a false "differs"
  // (bubble sort's passes = the longest chain of swaps, which grows like log n / log log n: just above linear)
  const exp = expectedFor({ id: "bubble-sort", expectedKey: "n2" }, "nearly").key;
  assert.equal(exp, "nlogn");
  assert.notEqual(agreement(bub, exp), "diff");
});

test("auxiliary-space classification is correct", async () => {
  assert.equal((await classify("merge-sort", { metric: "space" })).fit.best.key, "n");
  assert.equal((await classify("quicksort", { metric: "space" })).fit.best.key, "logn");
  assert.equal((await classify("matmul-naive", { metric: "space" })).fit.best.key, "n2");
  assert.equal((await classify("fib-naive", { metric: "space" })).fit.best.key, "n");
  assert.equal((await classify("dynamic-array-push", { metric: "space" })).fit.best.key, "n");
  assert.equal((await classify("binary-counter-increment", { metric: "space" })).fit.best.key, "logn");
  // in-place sorts allocate nothing -> no positive space series -> treated as O(1)
  assert.equal((await classify("heap-sort", { metric: "space" })).fit, null);
});

test("amortized per-operation view is flat even when the total is linear", async () => {
  const { points } = await classify("dynamic-array-push");
  const total = fitSeries(points, "ops");
  const perOp = fitSeries(perOpSeries(points), "ops");
  assert.equal(total.best.key, "n", "total work is linear");
  assert.ok(["1", "loglogn"].includes(perOp.best.key), `per-op is flat (got ${perOp.best.key})`);
});

test("head-to-head compare picks the better-scaling series", async () => {
  const a = await classify("merge-sort");
  const b = await classify("bubble-sort", { sizes: [1000, 2000, 4000, 8000] });
  const cmp = compareSeries(a.fit, b.fit, a.points, b.points, "ops");
  assert.equal(cmp.scalesBetter, "A", "merge sort scales better than bubble sort");
});

// ---------- whole formulas, confidence, warnings, ranking ----------
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

test("set-up costs and smaller terms do not fool the classifier", () => {
  const D = [100, 200, 400, 800, 1600, 3200], lg = Math.log2;
  const cases = [["n", (n) => n + 1000], ["n", (n) => 3 * n + 5000], ["n2", (n) => n * n / 2 + 200 * n + 1000], ["nlogn", (n) => n * lg(n) + 20 * n], ["nlogn", (n) => n * lg(n) + 3000], ["logn", (n) => lg(n) + 10], ["n3", (n) => n ** 3 + 100 * n * n], ["n2", (n) => n * (n - 1) / 2], ["1", () => 42]];
  for (const [want, f] of cases) { const fit = fitSeries(synth(f, D), "ops"); assert.equal(fit.best.key, want, f.toString() + " -> " + fit.best.label); assert.ok(Math.abs(predictAt(fit, 12800) / f(12800) - 1) < 0.02, f.toString() + " forecast"); }
});

test("the classifier meets its accuracy and honesty targets on unseen synthetic data", () => {
  const rows = score({ fitSeries, predictAt }, { cases: 900, seed: "held-out-test" }), all = summary(rows.filter((r) => r.N >= 5)), few = summary(rows.filter((r) => r.N < 5));
  assert.ok(few.wrongWhenSure < 0.12 && few.calibrationError < 0.15, "with 3-4 sizes it may be unsure, but not confidently wrong: " + JSON.stringify([few.wrongWhenSure, few.calibrationError]));
  assert.ok(all.accuracy > 0.9, "accuracy " + all.accuracy.toFixed(3));
  assert.ok(all.wrongWhenSure < 0.03, "wrong when >=90% sure: " + all.wrongWhenSure.toFixed(3));
  assert.ok(all.calibrationError < 0.05, "stated confidence is off by " + all.calibrationError.toFixed(3));
  assert.ok(all.forecastWithin10 > 0.85, "forecasts within 10%: " + all.forecastWithin10.toFixed(3));
  assert.ok(V2_CLASSES.length === 7);
});

test("the fitted formula is written out readably", () => {
  assert.equal(formulaText(fitSeries(synth((n) => n * (n - 1) / 2), "ops")).replace(/ − 0\.5·n$/, ""), "0.5·n²");
  assert.equal(formulaText(fitSeries(synth((n) => n * (n - 1) / 2, [10, 20, 40, 80, 160, 320]), "ops")), "0.5·n² − 0.5·n");
  assert.equal(formulaText(fitSeries(synth((n) => n), "ops")), "n");
  assert.equal(formulaText(fitSeries(synth(() => 2000), "ops")), "2,000");
  assert.equal(formulaText(fitSeries(synth((n) => 3 * n + 5000, [100, 200, 400, 800, 1600, 3200]), "ops")), "3·n + 5,000");
});

test("the 95% band contains its own curve and covers the truth about 95% of the time", () => {
  const r = makeRng(3); let hit = 0, T = 600;
  for (let t = 0; t < T; t++) {
    const fit = fitSeries(synth((n) => n * n * Math.exp(0.05 * gauss(r))), "ops"); if (fit.best.key !== "n2" || fit.best.lower.length) { T--; t--; continue; }
    const band = confidenceBand(fit), n = 5000; if (band.lo(n) <= n * n && n * n <= band.hi(n)) hit++;
    for (const m of [1000, 32000, 320000]) assert.ok(band.lo(m) <= evaluate(fit.best, m) && evaluate(fit.best, m) <= band.hi(m));
  }
  assert.ok(hit / T > 0.92 && hit / T < 0.98, "coverage " + (100 * hit / T).toFixed(1) + "% of " + T);
  const expo = fitSeries(synth((n) => 2 ** n, [10, 12, 14, 16, 18, 20]), "ops"), b = confidenceBand(expo);
  assert.ok(b.hi(20) / b.lo(20) < 1.05, "an exact 2ⁿ has a razor-thin band");
});

test("doubling factor and forecast come with sensible numbers and ranges", () => {
  assert.ok(Math.abs(growthStep(fitSeries(synth((n) => 5 * n * n), "ops")).factor - 4) < 0.01);
  const fib = growthStep(fitSeries(synth((n) => 1.618 ** n, [10, 12, 14, 16, 18, 20]), "ops"));
  assert.ok(fib.exponential && Math.abs(fib.factor - 1.618) < 0.01, "exponentials step by +1, not by doubling");
  const fc = forecast(fitSeries(synth((n) => 3 * n * n * (1 + 0.02 * Math.sin(n))), "ops")); assert.ok(fc.lo < fc.value && fc.value < fc.hi && fc.hi / fc.lo < 1.5);
});

test("warnings fire when they should…", () => {
  const D = [100, 200, 400, 800, 1600, 3200], types = (pts, m = "ops") => diagnose(pts, m).flags.map((f) => f.type);
  assert.deepEqual(types(D.map((n, i) => ({ n, ops: n * [1, 9, 1, 12, 2, 7][i] }))), ["misfit"]);
  const close = synth((n) => n * Math.log2(n), [1000, 1200, 1500]); const d = diagnose(close.map((p, i) => ({ n: p.n, ops: p.ops * [1, 1.03, 0.99][i] })), "ops");
  assert.ok(d.flags.some((f) => f.type === "unsure"), "three bunched-up sizes cannot settle n vs n log n");
  assert.ok(types(D.map((n) => ({ n, time: n, samples: [n, 2 * n, 0.5 * n, 3 * n] })), "time").includes("noise"));
});

test("…and stay silent for the whole library at its default settings", async () => {
  const noisy = [];
  for (const c of catalog) if (c.id !== "interpolation-search") { const { fit, points } = await classify(c.id); if (diagnose(points, "ops", fit).flags.length) noisy.push(c.id + ": " + diagnose(points, "ops", fit).flags.map((f) => f.type)); }
  assert.ok(noisy.length <= 1, "false alarms: " + noisy.join(", "));
});

test("an 'unsure' verdict suggests a size that would settle it", () => {
  const fit = fitSeries([100, 150, 200, 300].map((n, i) => ({ n, ops: n * [1, 1.06, 1.05, 1.12][i] })), "ops"), at = separatingSize(fit);
  assert.ok(at === null || at > 300);
});

test("no measurement is never dressed up as O(1)", () => {
  assert.equal(whyNoFit({ points: [{ n: 1, ops: 5, space: 1 }] }, "ops").key, null);
  const pts = [1, 2, 3].map((n) => ({ n: n * 10, ops: 0, space: 0, time: 1 }));
  assert.equal(whyNoFit({ points: pts }, "space").key, "1");
  assert.equal(whyNoFit({ points: pts, tracksSpace: false }, "space").key, null, "pasted code without alloc() is unknown, not O(1)");
  assert.match(whyNoFit({ points: pts, counting: "none" }, "ops").note, /can't follow/);
});

test("any number of series can be ranked by how they scale, with ties", () => {
  const fits = [(n) => n * n, (n) => 9 * n, (n) => n * Math.log2(n), (n) => n + 50, () => 4].map((f) => fitSeries(synth(f), "ops"));
  assert.deepEqual(rankSeries(fits).map((r) => [r.i, r.rank]), [[4, 1], [1, 2], [3, 2], [2, 4], [0, 5]]);
});

test("a crossover beyond the measured range is predicted", () => {
  const D = [100, 200, 400, 800], a = synth((n) => 500 * n, D), b = synth((n) => n * n / 4, D), c = compareSeries(fitSeries(a, "ops"), fitSeries(b, "ops"), a, b, "ops");
  assert.equal(c.scalesBetter, "A"); assert.equal(c.fasterAtMax, "B"); assert.equal(c.crossN, null); assert.ok(Math.abs(c.crossBeyond / 2000 - 1) < 0.12, "crosses near 2000, said " + c.crossBeyond);
});

test("factorial is smooth between whole numbers and exact on them", () => {
  let f = 1; for (let n = 1; n <= 20; n++) { f *= n; assert.ok(Math.abs(Math.exp(logBasis("fact", n)) / f - 1) < 1e-8, n + "!"); assert.ok(logBasis("fact", n + 0.5) > logBasis("fact", n) + 0.1); }
});

test("naive Fibonacci is told apart from 2ⁿ from n ≈ 8 up", () => {
  const calls = (n) => { let a = 1, b = 1; for (let i = 2; i <= n; i++) [a, b] = [b, a + b + 1]; return b; }, fit = fitSeries(synth(calls, [8, 9, 10, 11, 12, 13, 14]), "ops");
  assert.equal(fit.best.key, "bn"); assert.ok(Math.abs(fit.best.base - 1.618) < 0.02, fit.best.label);
});
