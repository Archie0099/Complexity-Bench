// One test per bug found in the v2 audit. Each was reproduced against v2 first and FAILS on the v2
// source (run it there with: git worktree add ../v2 996ed7d && cp test/regressions.test.js ../v2/test/).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Worker } from "node:worker_threads";
import { ALGOS, runBenchmark, makeRng, makeCounters, getCatalog } from "../src/engine/engine-entry.js";
import * as A from "../src/analysis/analysis-entry.js";
import { makeArray, makeGraph } from "../src/engine/generators.js";
import { bundle } from "../build/inline.mjs";
import { decodeRun, encodeRun, validateShared } from "../src/ui/share.js";
import { createStore, memoryBackend } from "../src/ui/persistence.js";
import { fmtSI } from "../src/ui/format.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const byId = Object.fromEntries(getCatalog().map((c) => [c.id, c]));
const measure = async (task, o = {}) => (await runBenchmark({ tasks: [{ key: "A", ...task }], dist: "random", trials: 1, seed: 1, ...o }, {})).results[0].points;
const series = (f, ns = [1000, 2000, 4000, 8000, 16000, 32000]) => ns.map((n) => ({ n, ops: f(n) }));
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

test("Stop: the worker hears 'cancel' while a run is in progress", async () => {
  const shim = 'const {parentPort}=require("node:worker_threads"); globalThis.self={postMessage:(m)=>parentPort.postMessage(m)}; parentPort.on("message",(d)=>self.onmessage({data:d}));\n';
  const w = new Worker(shim + bundle(path.join(ROOT, "src/engine/worker-harness.js")).code, { eval: true });
  try {
    let first = true;
    const end = new Promise((res) => w.on("message", (m) => {
      if (m.type === "progress" && first) { first = false; w.postMessage({ type: "cancel" }); }
      if (m.type === "done") res(m);
    }));
    w.postMessage({ type: "run", id: 1, config: { tasks: [{ algoId: "bubble-sort", key: "A" }], sizes: [500, 1000, 1500, 2000, 2500, 3000], dist: "random", trials: 3, seed: 1 } });
    const m = await end;
    assert.equal(m.cancelled, true);
    assert.ok(m.results[0].points.length < 6, "stopped before finishing every size");
  } finally { await w.terminate(); }
});

test("a one-element 'nearly sorted' array is still one element", () => {
  assert.deepEqual(makeArray(1, "nearly", makeRng(1)), [0]);
});

test("every sort returns the sorted input, for every shape and for tiny n", () => {
  for (const [id, a] of Object.entries(ALGOS)) if (a.category === "Sorting") {
    for (const dist of ["random", "sorted", "reversed", "nearly", "few"]) for (const n of [1, 2, 3, 10, 257]) {
      const rng = makeRng(5), c = makeCounters(), input = a.gen(n, dist, rng), want = input.slice().sort((x, y) => x - y);
      assert.deepEqual(a.run(input, { count: c.count, alloc: c.alloc, free: c.free, rng }), want, `${id} ${dist} n=${n}`);
      assert.equal(want.length, n, `${id} ${dist}: generator made ${n} items`);
    }
  }
});

test("depth-first search visits depth-first", () => {
  const V = 60, g = makeGraph(V, { density: "sparse" }, makeRng(3)), reads = [];
  const adj = new Proxy(g.adj, { get(t, k) { if (typeof k === "string" && /^\d+$/.test(k)) reads.push(+k); return t[k]; } });
  const c = makeCounters();
  ALGOS.dfs.run({ V, adj }, { count: c.count, alloc: c.alloc, free: c.free });
  const seq = [...new Set(reads)];
  assert.equal(seq.length, V, "reaches every vertex");
  // each newly reached vertex must hang off the deepest vertex that still has an unvisited neighbour
  const seen = new Set([seq[0]]), stack = [seq[0]];
  for (const v of seq.slice(1)) {
    while (g.adj[stack.at(-1)].every((x) => seen.has(x))) stack.pop();
    assert.ok(g.adj[stack.at(-1)].includes(v), `vertex ${v} was visited out of depth-first order`);
    seen.add(v); stack.push(v);
  }
});

test("head-to-head hands both algorithms the same inputs", async () => {
  const out = await runBenchmark({ tasks: [{ algoId: "insertion-sort", key: "A" }, { algoId: "insertion-sort", key: "B" }], sizes: [100, 200, 400], dist: "random", trials: 2, seed: 1 }, {});
  assert.deepEqual(out.results[0].points.map((p) => p.ops), out.results[1].points.map((p) => p.ops));
});

test("space is per run, even if pasted read-only code never calls free()", async () => {
  const pts = await measure({ custom: true, mutates: false, genSrc: "(n)=>n", runSrc: "(n)=>{ alloc(n); let s=0; for(let i=0;i<n;i++){count(); s+=i;} return s; }" }, { sizes: [100, 200, 400] });
  assert.deepEqual(pts.map((p) => p.space), [100, 200, 400]);
});

test("pasted code that uses Math.random() is reproducible for a fixed seed", async () => {
  const task = { custom: true, mutates: true, genSrc: "(n)=>Array.from({length:n},()=>Math.random())", runSrc: "(a)=>{ let m=-1; for(const x of a) if(x>m){ m=x; count(); } return m; }" };
  const run = () => measure(task, { sizes: [500, 1000, 2000], trials: 3 });
  assert.deepEqual((await run()).map((p) => p.ops), (await run()).map((p) => p.ops));
});

test("pasted code may end in a // comment", async () => {
  const pts = await measure({ custom: true, mutates: true, genSrc: "(n)=>n // size", runSrc: "(n)=>{ count(n); } // done" }, { sizes: [10] });
  assert.equal(pts[0].ops, 10);
});

test("a perfect fit is not flagged as 'between two classes'", () => {
  for (const f of [(n) => n, (n) => n * n, (n) => n * Math.log2(n), () => 7]) assert.deepEqual(A.diagnose(series(f), "ops").flags, []);
  const lib = series((n) => n * (n - 1) / 2);                                       // selection sort's exact count
  assert.ok(!A.diagnose(lib, "ops").flags.some((x) => x.type === "curvature"));
});

test("flat data with a tiny wobble has high fit quality, not 0%", () => {
  const fit = A.fitSeries([1, -1, 1, 1, -1, -1].map((s, i) => ({ n: 1000 * 2 ** i, ops: 100 * (1 + 0.002 * s) })), "ops");
  assert.equal(fit.best.key, "1");
  assert.ok(fit.quality > 0.95, "quality " + fit.quality);
});

test("the 95% interval for k covers the truth about 95% of the time", () => {
  const r = makeRng(7), T = 1500; let hit = 0;
  for (let t = 0; t < T; t++) { const f = A.fitSeries(series((n) => n * n * Math.exp(0.1 * gauss(r))), "ops"); if (f.exponentCI[0] <= 2 && 2 <= f.exponentCI[1]) hit++; }
  assert.ok(hit / T > 0.93 && hit / T < 0.97, "coverage " + (100 * hit / T).toFixed(1) + "%");
});

test("first-pivot quicksort on nearly-sorted input is expected to be quadratic", async () => {
  const m = byId["quicksort-firstpivot"], pts = await measure({ algoId: m.id }, { sizes: m.sizes, dist: "nearly" });
  for (const [metric, want] of [["ops", A.expectedFor(m, "nearly")], ["space", A.expectedSpaceFor(m, "nearly")]]) assert.equal(A.agreement(A.fitSeries(pts, metric).best.key, want.key), "agree", metric);
});

test("O(n²) measured against O(n log n) expected is a difference, not 'close'", () => {
  assert.equal(A.agreement("n2", "nlogn"), "diff");
  assert.equal(A.agreement("2n", "n3"), "diff");
  assert.equal(A.agreement("n", "nlogn"), "close");
});

test("starting level and then diverging is not a crossover", () => {
  const a = series((n) => n), b = series((n) => (n === 1000 ? n : 2 * n)), cmp = (x, y) => A.compareSeries(A.fitSeries(x, "ops"), A.fitSeries(y, "ops"), x, y, "ops");
  assert.equal(cmp(a, b).crossN, null);
  assert.equal(cmp(series((n) => n * 5000), series((n) => n * n)).crossN, 8000, "a real change of leader still counts");
});

test("hostile or broken share links are refused", () => {
  const ok = { mode: "library", sizes: [10, 20, 40], dist: "random", trials: 1, seed: 1, tasks: [{ algoId: "bubble-sort" }] };
  const check = (o) => validateShared(decodeRun(encodeRun({ ...ok, ...o })), ["bubble-sort"]).ok;
  assert.equal(check({}), true);
  assert.equal(check({ dist: "<img src=x onerror=alert(1)>" }), false, "markup in the input shape");
  assert.equal(check({ mode: "compare" }), false, "head-to-head with one algorithm");
  assert.equal(check({ mode: "nope" }), false, "unknown mode");
  assert.equal(check({ sizes: [1e9, 2e9] }), false, "sizes that would crash the tab");
  assert.equal(check({ sizes: ["<b>", 5] }), false, "non-numeric sizes");
});

test("importing a crafted file cannot smuggle in markup or malformed records", async () => {
  const store = createStore(memoryBackend());
  const good = { n: 10, time: 1, ops: 5, space: 0 };
  await store.importAll(JSON.stringify({ runs: [
    { id: 'x"><img src=x onerror=alert(1)>', title: "t", schema: 2, results: { series: [{ key: '"><b>', label: "L", points: [good, { n: "<i>" }] }] } },
    { id: "nopoints", schema: 2, results: { series: [{ key: "A" }] } }, null, 7
  ] }));
  const all = await store.list();
  assert.equal(all.length, 1, "only the well-formed record is kept");
  assert.match(all[0].id, /^[A-Za-z0-9_-]+$/);
  assert.equal(all[0].results.series[0].key, "A");
  assert.deepEqual(all[0].results.series[0].points.map((p) => p.n), [10]);
});

test("numbers just under a unit boundary round up to the next unit", () => {
  assert.match(fmtSI(999950), /^1(\.0)?M$/);
  assert.equal(fmtSI(1234), "1.2k");
});

test("the build is byte-identical no matter which folder it is run from", () => {
  const code = `import {bundle} from ${JSON.stringify("file:///" + path.join(ROOT, "build/inline.mjs").replace(/\\/g, "/"))}; process.stdout.write(bundle(${JSON.stringify(path.join(ROOT, "src/engine/engine-entry.js"))}).code);`;
  const from = (cwd) => execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd, encoding: "utf8", maxBuffer: 1e8 });
  assert.equal(from(ROOT), from(path.join(ROOT, "src")));
  assert.ok(!fs.readFileSync(path.join(ROOT, "build/inline.mjs"), "utf8").includes("process.cwd(), m.filePath"));
});
