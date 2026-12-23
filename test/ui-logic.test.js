// The UI's decisions, tested without a browser: what gets run, and what the reader is told about it.
import test from "node:test";
import assert from "node:assert/strict";
import { getCatalog, runBenchmark } from "../src/engine/engine-entry.js";
import { buildRun, shapeOptions, sharedSizes, expectationFor } from "../src/ui/config.js";
import { fitAll, verdictHtml, rankingHtml, compareText, diagnosticsHtml, tableHtml, skippedText, buildFacts } from "../src/ui/view.js";
import { parseSizes, fmtDuration, fmtMs, fmtCount } from "../src/ui/format.js";
import { encodeRun, decodeRun, validateShared } from "../src/ui/share.js";
import { EXAMPLES, INPUTS, RACES } from "../src/ui/examples.js";
import { niceCeil, logDomain } from "../src/ui/chart.js";

const ALGO = Object.fromEntries(getCatalog().map((c) => [c.id, c])), IDS = Object.keys(ALGO);
const FORM = { mode: "library", algoId: "insertion-sort", contenders: ["merge-sort", "bubble-sort"], dist: "random", sizes: "100, 200, 400, 800, 1600", trials: 3, seed: 1, gen: "(n) => n", src: "(n) => n", expectedKey: "" };
const plan = (o) => buildRun({ ...FORM, ...o }, ALGO);
async function measured(o, timing = false) { const p = plan(o), out = await runBenchmark({ ...p.engine, timing }, {}); return { series: p.series, results: out.results, mode: p.mode, dist: p.dist, title: p.title, trials: 3, seed: 1 }; }
const strip = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("sizes are read the way people type them", () => {
  assert.deepEqual(parseSizes("1e3, 2k 4K;2^13  1_000 1.5k 1m 10**2"), { sizes: [100, 1000, 1500, 2000, 4000, 8192, 1000000], bad: [] });
  assert.deepEqual(parseSizes("10, x, -5, 0, 3e, 1e999").bad, ["x", "-5", "0", "3e", "1e999"]);
});

test("the form becomes a run: library, every shape, compare, pasted code", () => {
  assert.deepEqual(plan({}).engine.tasks, [{ algoId: "insertion-sort", key: "A", dist: "random", label: "Insertion sort" }]);
  assert.deepEqual(plan({ dist: "all" }).series.map((s) => [s.key, s.label, s.dist]), [["A", "Random", "random"], ["B", "Sorted", "sorted"], ["C", "Reversed", "reversed"], ["D", "Nearly sorted", "nearly"]]);
  const c = plan({ mode: "compare", contenders: ["bfs", "merge-sort", "merge-sort"], dist: "sorted" });
  assert.deepEqual(c.series.map((s) => [s.label, s.dist]), [["Breadth-first search", "sparse"], ["Merge sort", "sorted"], ["Merge sort (2)", "sorted"]], "a contender without that shape keeps its own");
  assert.equal(plan({ mode: "custom", src: "(n) => 1" }).engine.tasks[0].custom, true);
  assert.equal(plan({ algoId: "array-sum", dist: "sorted" }).dist, "random", "a shape the algorithm ignores is not claimed");
});

test("bad input is refused with a reason a person can act on", () => {
  assert.throws(() => plan({ sizes: "100, lots" }), /“lots”/); assert.throws(() => plan({ sizes: "100" }), /at least 2/);
  assert.throws(() => plan({ sizes: "100, 1e9" }), /too big/); assert.throws(() => plan({ sizes: Array.from({ length: 41 }, (_, i) => i + 1).join() }), /41 sizes/);
  assert.throws(() => plan({ mode: "custom", src: " " }), /Paste a function/);
});

test("shared axes use sizes every contender can finish; shapes are the union", () => {
  assert.deepEqual(sharedSizes([ALGO["merge-sort"], ALGO["bubble-sort"]]), ALGO["bubble-sort"].sizes);
  assert.deepEqual(shapeOptions([ALGO["bfs"]], true), ["sparse", "dense", "all"]); assert.deepEqual(shapeOptions([ALGO["array-sum"]], true), []);
});

test("every run survives a trip through a share link", () => {
  for (const o of [{}, { dist: "all" }, { mode: "compare", contenders: RACES[0].ids }, { mode: "custom", src: "(a) => a // ünï" }]) {
    const p = plan(o), c = decodeRun(encodeRun(p.share)); assert.equal(validateShared(c, IDS).ok, true);
    const again = plan({ mode: c.mode, dist: c.dist, sizes: c.sizes.join(), trials: c.trials, seed: c.seed, algoId: c.tasks[0].algoId, contenders: c.tasks.map((t) => t.algoId), gen: c.tasks[0].genSrc || "", src: c.tasks[0].runSrc || "" });
    assert.deepEqual(again.engine, p.engine);
  }
  const v1 = Buffer.from(JSON.stringify({ v: 1, m: "compare", s: [100, 200], d: "random", t: 7, seed: 5, a: ["merge-sort", "bubble-sort"] })).toString("base64");
  assert.equal(validateShared(decodeRun(v1), IDS).ok, true, "links made with v2 still open");
  assert.equal(validateShared({ mode: "compare", sizes: [1, 2], dist: "all", tasks: [{ algoId: "bfs" }, { algoId: "dfs" }] }, IDS).ok, false);
});

test("the verdict states class, plain meaning, formula and textbook match", async () => {
  const run = await measured({}), text = strip(verdictHtml(run, 0, fitAll(run, "ops")[0], "ops"));
  for (const want of [/≈ O\(n²\)/, /doubling n makes it cost about 4\.0× as much/, /Formula operations ≈ 0\.2\d*·n²/, /Matches the expected O\(n²\)/, /How sure/]) assert.match(text, want);
  assert.match(strip(verdictHtml(run, 0, null, "space")), /O\(1\).*No auxiliary space was used\..*Matches the expected O\(1\)/);
});

test("missing measurements never become a verdict", async () => {
  const run = await measured({ sizes: "100, 200" });
  for (const m of ["ops", "space"]) { const t = strip(verdictHtml(run, 0, fitAll(run, m)[0], m)); assert.match(t, /at least 3 sizes/); assert.doesNotMatch(t, /expected|≈/); }
  const own = await measured({ mode: "custom", src: "(n) => { let s = 0; for (let i = 0; i < n; i++) s++; return s; }" });
  assert.match(strip(verdictHtml(own, 0, fitAll(own, "space")[0], "space")), /tracked automatically/);
});

test("when the clock disagrees with the operation count, the reader learns why", () => {
  const D = [1000, 2000, 4000, 8000, 16000, 32000], run = { series: [{ slot: 0, id: "array-sum", label: "Array sum", expectedKey: "n", spaceKey: "1", dist: "random" }], results: [{ points: D.map((n) => ({ n, ops: n, time: n * Math.log2(n) / 1e6, space: 0, samples: [] })) }] };
  assert.match(strip(verdictHtml(run, 0, fitAll(run, "time")[0], "time")), /operation count is O\(n\), as expected.*fast memory/);
});

test("many series are ranked best first, with one sentence that sums it up", async () => {
  const run = await measured({ mode: "compare", contenders: ["bubble-sort", "merge-sort", "heap-sort"] }), fits = fitAll(run, "ops"), t = strip(rankingHtml(run, fits, "ops"));
  assert.ok(t.indexOf("Merge sort") < t.indexOf("Bubble sort"));
  assert.match(strip(compareText(run, fits, "ops")), /Merge sort and Heap sort scale best \(O\(n log n\)\); Bubble sort scales worst \(O\(n²\)\)\./);
  const two = await measured({ mode: "compare", contenders: ["array-sum", "linear-search"] });
  assert.match(strip(compareText(two, fitAll(two, "ops"), "ops")), /Both scale the same way \(O\(n\)\)\. They are level/);
});

test("everything shown is escaped", async () => {
  const run = await measured({ mode: "compare", contenders: ["bubble-sort", "merge-sort"] }), evil = '<img src=x onerror="1">'; run.series.forEach((s) => { s.label = evil; s.dist = evil; });
  for (const html of [rankingHtml(run, fitAll(run, "ops"), "ops"), compareText(run, fitAll(run, "ops"), "ops"), tableHtml(run), verdictHtml(run, 0, fitAll(run, "ops")[0], "ops"), diagnosticsHtml(run, fitAll(run, "ops"), "ops")]) assert.ok(!html.includes("<img"), html.slice(0, 80));
});

test("skipped sizes are always explained", () => {
  const run = { series: [{ label: "Fib" }], results: [{ skipped: [{ n: 99, why: "cap" }, { n: 5000, why: "slow", ms: 7.2e6 }] }] };
  assert.equal(skippedText(run), "n = 99 skipped (this one explodes, so it is capped); n = 5,000 skipped (one run would take about 2 hours)");
  assert.equal(skippedText({ series: [{}], results: [{ skipped: [] }] }), "");
});

test("facts for the explanation carry no source code", async () => {
  const run = await measured({ mode: "custom", src: "(n) => { const SECRET = 1; let s = 0; for (let i = 0; i < n; i++) s += SECRET; return s; }" });
  assert.ok(!JSON.stringify(buildFacts(run, fitAll(run, "ops"), "ops")).includes("SECRET"));
});

test("examples and line-ups all work and show what they claim", async () => {
  const want = { twosum: "n2", "twosum-map": "n", includes: "n2", sort: "nlogn", merge: "nlogn", fib: "bn", prime: "sqrtn", common: "n2" };
  for (const x of EXAMPLES) { const run = await measured({ mode: "custom", src: x.src, gen: INPUTS.find((i) => i.id === x.input).src, sizes: x.sizes.join() }); assert.equal(fitAll(run, "ops")[0].best.key, want[x.id], x.id); }
  for (const r of RACES) assert.ok(r.ids.length >= 2 && r.ids.every((id) => ALGO[id]), r.id);
  assert.equal(expectationFor({ custom: true, expectedKey: "n" }, "space"), null);
});

test("numbers and axes read naturally", () => {
  assert.deepEqual([0.4, 1500, 61000, 4e6, 9e8, 1e13].map(fmtDuration), ["0 ms", "1.5 seconds", "1 minute", "1.1 hours", "10 days", "317 years"]);
  assert.deepEqual([0.0000123, 0.5, 12.345, 250].map(fmtMs), ["12 ns", "500 µs", "12.3 ms", "250 ms"]); assert.equal(fmtCount(5120000), "5,120,000");
  assert.deepEqual([3200, 1, 0, 0.0123, 999].map((v) => niceCeil(v)), [4000, 1, 1, 0.015, 1000]); assert.deepEqual(logDomain(1000, 1000), [100, 10000]);
});
