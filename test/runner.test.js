import test from "node:test";
import assert from "node:assert/strict";
import { runBenchmark } from "../src/engine/engine-entry.js";
import { clockResolution } from "../src/engine/runner.js";

const go = (task, o = {}, hooks = {}) => runBenchmark({ tasks: [{ key: "A", ...task }], sizes: [100, 200, 400], dist: "random", trials: 3, seed: 1, ...o }, hooks);
const js = (runSrc, genSrc = "(n) => n") => ({ custom: true, genSrc, runSrc });
const SORTED = "(n) => Array.from({ length: n }, () => rng())";

test("timings exclude the counting overhead and are positive for every size", async () => {
  const r = (await go({ algoId: "bubble-sort" }, { trials: 5 })).results[0];
  for (const p of r.points) { assert.ok(p.time > 0 && p.tLo <= p.tMed && p.tMed <= p.tHi && p.time === p.tLo); assert.ok(p.samples.length >= 5, "at least the repeats asked for"); assert.ok(p.timeSe >= 0); }
  assert.ok(clockResolution() > 0);
});

test("an algorithm that changes its input gets a fresh copy for every timed run", async () => {
  // Insertion sort is n² on random data but n on the already-sorted leftovers of a previous run. If batches
  // reused the input, the bigger size would look ~4x (linear) instead of ~16x slower.
  const src = "(a) => { for (let i = 1; i < a.length; i++) { const x = a[i]; let j = i - 1; while (j >= 0 && a[j] > x) { a[j + 1] = a[j]; j--; } a[j + 1] = x; } return a; }";
  const p = (await go(js(src, SORTED), { sizes: [500, 2000], trials: 5 })).results[0].points;
  assert.ok(p[1].time / p[0].time > 8, "ratio " + (p[1].time / p[0].time).toFixed(1));
});

test("each task can have its own input shape, for best/worst-case comparisons in one run", async () => {
  const out = await runBenchmark({ tasks: ["random", "sorted", "reversed"].map((dist, i) => ({ algoId: "insertion-sort", key: "ABC"[i], dist })), sizes: [400], trials: 1, seed: 1, timing: false }, {});
  const [r, s, v] = out.results.map((x) => x.points[0].ops);
  assert.equal(s, 399); assert.equal(v, 400 * 399 / 2); assert.ok(r > s && r < v);
  assert.deepEqual(out.results.map((x) => x.dist), ["random", "sorted", "reversed"]);
});

test("counts and space carry their standard error; deterministic counts have none", async () => {
  const q = (await go({ algoId: "quicksort" }, { trials: 7, timing: false })).results[0].points[0];
  assert.ok(q.opsSe > 0 && q.opsSe < q.ops * 0.2);
  const s = (await go({ algoId: "selection-sort" }, { trials: 7, timing: false })).results[0].points[0];
  assert.equal(s.opsSe, 0); assert.equal(s.ops, 4950);
});

test("sizes that would take forever are skipped with an estimate, not attempted", async () => {
  // busy-waits n milliseconds-ish, so growth is steep and predictable without a slow test
  const t0 = Date.now(), r = (await go(js("(n) => { const t = performance.now(); while (performance.now() - t < n) {} count(); return 0; }"), { sizes: [10, 40, 160, 40000, 90000], trials: 1, timing: false })).results[0];
  assert.ok(Date.now() - t0 < 5000);
  assert.deepEqual(r.points.map((p) => p.n), [10, 40, 160]);
  assert.deepEqual(r.skipped.map((s) => [s.n, s.why]), [[40000, "slow"], [90000, "slow"]]);
  assert.ok(r.skipped[0].ms > 12000 && r.skipped[0].ms < 160000, "estimated " + r.skipped[0].ms);
});

test("capped sizes are reported as skipped", async () => {
  const r = (await go({ algoId: "fib-naive" }, { sizes: [10, 20, 99], timing: false })).results[0];
  assert.deepEqual(r.skipped, [{ n: 99, why: "cap" }]);
});

test("a function of several arguments is fed { args: [...] }", async () => {
  const p = (await go(js("function f(a, b) { let c = 0; for (const x of a) for (const y of b) if (x === y) c++; return c; }", "(n) => ({ args: [new Array(n).fill(1), [1, 2]] })"), { timing: false })).results[0].points;
  assert.equal(p[1].ops - p[0].ops, 300, "3 ticks per element: outer once, inner twice");
});

test("useful errors: which function, which size, what went wrong", async () => {
  await assert.rejects(() => go(js("(n) => { if (n >= 200) throw new Error('kaput'); }")), /Your function.*n = 200.*kaput/);
  await assert.rejects(() => go(js("async (n) => n")), /async/);
  await assert.rejects(() => go(js("42")), /not a function/);
  await assert.rejects(() => go({ algoId: "nope" }), /Unknown algorithm/);
});

test("cancelling stops between steps and returns what finished", async () => {
  let seen = 0;
  const out = await go({ algoId: "array-sum" }, { sizes: [100, 200, 400, 800] }, { progress: () => { seen++; }, shouldCancel: () => seen >= 2 });
  assert.equal(out.cancelled, true); assert.equal(out.results[0].points.length, 2);
});

test("progress runs from first step to exactly the total", async () => {
  const steps = []; await go({ algoId: "merge-sort" }, {}, { progress: (p) => steps.push([p.done, p.total, p.phase]) });
  assert.deepEqual(steps.map((s) => s[0]), [1, 2, 3, 4, 5, 6]); assert.ok(steps.every((s) => s[1] === 6));
  assert.deepEqual(steps.map((s) => s[2]), ["count", "count", "count", "time", "time", "time"]);
});
