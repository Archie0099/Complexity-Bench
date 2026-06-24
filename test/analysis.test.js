import test from "node:test";
import assert from "node:assert/strict";
import { getCatalog, runBenchmark } from "../src/engine/engine-entry.js";
import {
  fitSeries, predictAt, bootstrapFit, diagnose,
  expectedFor, agreement, plainReading, forecast, perOpSeries, compareSeries
} from "../src/analysis/analysis-entry.js";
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
  "n2": (n) => n * n,
  "n3": (n) => n * n * n,
  "2n": (n) => Math.pow(2, n)
};

test("exact synthetic curves classify to the right class with high confidence", () => {
  for (const key of Object.keys(CURVES)) {
    const sizes = key === "2n" ? [10, 12, 14, 16, 18, 20, 22] : SIZES;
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

test("an ambiguous n^1.5 curve trips the free-exponent flag", () => {
  const fit = fitSeries(synth((n) => Math.pow(n, 1.5), SIZES, 2), "ops");
  assert.ok(fit.free.preferred, "free power-law should be preferred for n^1.5");
  assert.ok(Math.abs(fit.exponent - 1.5) < 0.05, "k≈1.5");
  assert.ok(fit.confidence < 0.95, "no single named class should be near-certain");
});

test("bootstrap is reproducible and its k CI brackets the fitted exponent", () => {
  // mild multiplicative noise via a deterministic wobble
  const pts = SIZES.map((n, i) => ({ n, ops: n * n * (1 + 0.05 * Math.sin(i)) }));
  const base = linreg(SIZES.map((n) => Math.log(n)), pts.map((p) => Math.log(p.ops))).slope;
  const a = bootstrapFit(pts, "ops", { seed: 99, B: 300 });
  const b = bootstrapFit(pts, "ops", { seed: 99, B: 300 });
  assert.deepEqual(a.kCI, b.kCI, "same seed -> identical CI");
  assert.ok(a.kCI[0] <= base && base <= a.kCI[1], `CI ${a.kCI.map((x) => x.toFixed(3))} brackets fitted k=${base.toFixed(3)}`);
  assert.ok(a.kCI[1] - a.kCI[0] > 0, "CI is non-degenerate (reflects real noise)");
  assert.ok(Math.abs(base - 2) < 0.1, "with small noise the exponent stays near the true value 2");
  assert.ok(a.winFreq.n2 > 0.5, "n² wins most bootstrap resamples");
});

test("diagnostics flag curvature when growth lies between classes", () => {
  const pts = synth((n) => Math.pow(n, 1.5), SIZES, 2);
  const d = diagnose(pts, "ops");
  assert.ok(d.flags.some((f) => f.type === "curvature"), "n^1.5 should bend residuals against any named class");
});

test("a 3-point series never spuriously prefers the free exponent (saturated AICc)", () => {
  const pts = [2, 4, 8].map((n) => ({ n, ops: 2 * Math.pow(n, 1.5) }));
  const fit = fitSeries(pts, "ops");
  assert.ok(fit, "still fits at 3 points");
  assert.equal(fit.free.preferred, false, "free power-law must not be preferred at N=3 (its AICc is undefined)");
  assert.equal(fit.free.evaluable, false, "free cross-check is flagged not-evaluable at N=3");
  const fit5 = fitSeries([2, 4, 8, 16, 32].map((n) => ({ n, ops: Math.pow(n, 2.5) })), "ops");
  assert.equal(fit5.free.evaluable, true, "evaluable once N>=4");
  assert.equal(fit5.free.preferred, true);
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

test("forecast honours the free exponent when growth is between named classes", () => {
  const fit = fitSeries(synth((n) => Math.pow(n, 1.5), SIZES, 2), "ops");
  assert.ok(fit.free.preferred);
  const fc = forecast(fit);
  assert.equal(fc.usedFree, true);
  assert.ok(Math.abs(fc.value / (2 * Math.pow(fc.atN, 1.5)) - 1) < 0.02, "free forecast tracks 2·n^1.5");
});

test("verdict helpers behave and never throw", () => {
  assert.equal(expectedFor({ id: "insertion-sort", expectedKey: "n2" }, "sorted").key, "n");
  assert.equal(expectedFor({ id: "insertion-sort", expectedKey: "n2" }, "reversed").key, "n2");
  assert.equal(expectedFor({ id: "bfs", expectedKey: "n" }, "dense").key, "n2");
  assert.equal(agreement("n2", "n2"), "agree");
  assert.equal(agreement("nlogn", "n2"), "close");
  assert.equal(agreement("n", "n2"), "diff");

  const fit = fitSeries(synth(CURVES.n2, SIZES, 3), "ops");
  assert.ok(plainReading(fit).length > 20);
  const fc = forecast(fit);
  assert.equal(fc.atN, 320000);
  assert.ok(Math.abs(fc.value / (3 * 320000 * 320000) - 1) < 0.05, "forecast uses the fitted model");
  assert.equal(forecast(fitSeries(synth(CURVES["2n"], [10, 12, 14, 16, 18, 20], 1), "ops")).intractable, true);

  assert.ok(Math.abs(predictAt(fit, 1000) - 3 * 1000 * 1000) / (3e6) < 0.05);
});

// ---------- real engine -> fit: the full pipeline on every algorithm ----------
const catalog = getCatalog();
const byId = Object.fromEntries(catalog.map((c) => [c.id, c]));
async function classify(id, { dist = "random", metric = "ops", sizes, trials = 2, seed = 42 } = {}) {
  const meta = byId[id];
  const out = await runBenchmark({ tasks: [{ algoId: id, key: "A" }], sizes: sizes || meta.sizes, dist, trials, seed }, {});
  const fit = fitSeries(out.results[0].points, metric);
  return { fit, points: out.results[0].points };
}

test("operation-count classification is correct for all algorithms", async () => {
  const expect = {
    "array-sum": "n", "pairsum-nested": "n2", "pairsum-hash": "n", "reverse-array": "n", "prefix-sum-query": "n",
    "linear-search": "n", "binary-search": "logn", "hashset-lookup": "1", "hashset-build": "n",
    "bubble-sort": "n2", "insertion-sort": "n2", "selection-sort": "n2", "merge-sort": "nlogn",
    "quicksort": "nlogn", "quicksort-firstpivot": "nlogn", "heap-sort": "nlogn", "counting-sort": "n",
    "fib-naive": "2n", "fib-memo": "n", "hanoi": "2n", "subset-sum-bruteforce": "2n", "matmul-naive": "n3",
    "bfs": "n", "dfs": "n", "dijkstra-binheap": "nlogn", "substring-naive": "n2", "kmp-search": "n",
    "dynamic-array-push": "n", "dynamic-array-push-naive": "n2", "binary-counter-increment": "n"
  };
  for (const [id, want] of Object.entries(expect)) {
    const { fit } = await classify(id);
    assert.ok(fit, `${id}: produced a fit`);
    assert.equal(fit.best.key, want, `${id} -> ${fit.best.key} (want ${want})`);
  }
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
  const exp = expectedFor({ id: "bubble-sort", expectedKey: "n2" }, "nearly").key;
  assert.equal(exp, "n");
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
