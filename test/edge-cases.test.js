// Awkward cases: hiccups, huge sizes, hidden loops, caches, odd syntax, damaged files.
import test from "node:test";
import assert from "node:assert/strict";
import { runBenchmark, getCatalog } from "../src/engine/engine-entry.js";
import { compile, entryPoint, callsHook, instrument } from "../src/engine/instrument.js";
import { fitSeries, diagnose, plainReading, separatingSize } from "../src/analysis/analysis-entry.js";
import { createStore, memoryBackend } from "../src/ui/persistence.js";
import { validateShared } from "../src/ui/share.js";
import { clockResolution } from "../src/engine/runner.js";
import { buildRun } from "../src/ui/config.js";
import { diagnosticsHtml, fitAll } from "../src/ui/view.js";

const ALGO = Object.fromEntries(getCatalog().map((c) => [c.id, c])), IDS = Object.keys(ALGO);
const NUMS = "(n) => Array.from({ length: n }, (_, i) => (i * 7919) % 100003)", S = [100, 200, 400, 800, 1600], L = [1000, 2000, 4000, 8000, 16000, 32000];
const js = async (src, o = {}) => (await runBenchmark({ tasks: [{ custom: true, key: "A", genSrc: o.gen || NUMS, runSrc: src }], sizes: o.sizes || S, trials: o.trials || 3, seed: 1, timing: !!o.timing }, {})).results[0];
const cls = async (src, o) => { const r = await js(src, o), f = fitSeries(r.points, "ops"); return f ? f.best.key : "none:" + r.counting; };

test("one pause does not make the runner drop sizes", async () => {
  // Jump the clock 80 ms at the k-th reading after n = 100 has finished, for every k the next size could use.
  const real = performance.now.bind(performance);
  for (let k = 1; k <= 6; k++) {
    let extra = 0, calls = -1; performance.now = () => { if (calls >= 0 && ++calls === k) extra = 80; return real() + extra; };
    try {
      const r = (await runBenchmark({ tasks: [{ algoId: "bubble-sort", key: "A" }], sizes: ALGO["bubble-sort"].sizes, trials: 1, seed: 1, timing: false }, { progress: (p) => { if (p.n === 100) calls = 0; } })).results[0];
      assert.equal(extra, 80, "the pause happened"); assert.deepEqual(r.skipped, [], "pause at reading " + k); assert.equal(r.points.length, 6);
    } finally { performance.now = real; }
  }
});

test("one pause does not start a run that would take hours either", async () => {
  const real = performance.now.bind(performance);
  for (let k = 1; k <= 8; k++) {
    let extra = 0, calls = 0; performance.now = () => { if (++calls === k) extra = 300; return real() + extra; };
    try { const r = (await runBenchmark({ tasks: [{ algoId: "bubble-sort", key: "A" }], sizes: [2000000, 4000000], trials: 1, seed: 1 }, {})).results[0]; assert.deepEqual(r.skipped.map((s) => s.why), ["slow", "slow"], "pause at reading " + k); }
    finally { performance.now = real; }
  }
  const easy = (await runBenchmark({ tasks: [{ algoId: "bubble-sort", key: "A", dist: "sorted" }], sizes: [200000, 400000], trials: 1, seed: 1, timing: false }, {})).results[0];
  assert.equal(easy.points.length, 2, "sorted input is easy at any size, so it is not refused");
});

test("sizes whose input alone would exhaust memory are refused before anything is built", async () => {
  for (const [id, dist] of [["matmul-naive"], ["bfs", "dense"], ["floyd-warshall"]]) {
    const t0 = Date.now(), r = (await runBenchmark({ tasks: [{ algoId: id, key: "A", dist }], sizes: [4999999, 5000000], trials: 1, seed: 1 }, {})).results[0];
    assert.ok(Date.now() - t0 < 1500); assert.deepEqual(r.skipped.map((s) => s.why), ["memory", "memory"], id);
  }
  const slow = (await runBenchmark({ tasks: [{ algoId: "bubble-sort", key: "A" }], sizes: [2000000, 4000000], trials: 1, seed: 1 }, {})).results[0];
  assert.deepEqual(slow.skipped.map((s) => s.why), ["slow", "slow"], "a hopeless FIRST size is recognised too");
});

test("the function nobody else calls is the one measured, and it is named", () => {
  const src = "function quickSort(a) { return partition(a) }\nfunction partition(a) { return a }";
  assert.equal(entryPoint(src), "quickSort"); assert.equal(entryPoint("const helper = (x) => x\nconst top = (a) => a.map(helper)\n"), "top");
  assert.equal(entryPoint("function f(n) { return n ? f(n - 1) : 0 }"), "f", "calling itself does not count");
  const plan = buildRun({ mode: "custom", dist: "random", sizes: "10, 20", trials: 1, seed: 1, gen: "(n) => n", src, expectedKey: "" }, ALGO);
  assert.equal(plan.series[0].label, "quickSort()");
});

test("hidden loops: spread, rest, regex, apply, set algebra, cloning", async () => {
  assert.equal(await cls("(a) => a.reduce((o, x) => ({ ...o, [x]: 1 }), {})"), "n2");
  assert.equal(await cls("(a) => { let o = Object.fromEntries(a.map((x) => [x, 1])); for (const k of a) { const { [k]: _, ...rest } = o; o = rest; } return o; }"), "n2");
  assert.equal(await cls("(n) => { const s = 'a'.repeat(n); let c = 0; for (let i = 0; i < n; i++) if (/zz/.test(s)) c++; return c; }", { gen: "(n) => n" }), "n2");
  assert.equal(await cls("(a) => { let b = a; while (b.length) b = b.toSpliced(0, 1); return b; }"), "n2");
  assert.equal(await cls("(a) => { const s = new Set(a), t = new Set(a); let c = 0; for (const x of a) c += s.intersection(t).size; return c; }"), "n2");
  assert.equal(await cls("(a) => { let out = []; for (const x of a) { const t = [x]; t.push.apply(t, out); out = t; } return out; }"), "n2");
  for (const src of ["(a) => Math.max.apply(null, a)", "(a) => structuredClone(a)", "(n) => /z$/.test('a'.repeat(n))"]) assert.equal(await cls(src, src.startsWith("(n)") ? { gen: "(n) => n" } : {}), "n", src);
});

test("spread and rest are told apart, and results never change", () => {
  const go = (src, ...a) => compile(instrument(src), ["__tick", "__keys", "__own"], [() => true, (o) => o, (o) => o])(...a);
  assert.deepEqual(go("(o) => { const { a, ...r } = o; const f = ({ x, ...q }) => q; return { ...r, ...f({ x: 1, y: 2 }) } }", { a: 1, b: 2 }), { b: 2, y: 2 });
  assert.deepEqual(go("(o) => { let r; ({ a: { ...r } } = o); const z = { p: { ...r } }; for (const { k, ...m } of [{ k: 1, w: 3 }]) z.m = m; return z }", { a: { b: 2 } }), { p: { b: 2 }, m: { w: 3 } });
  assert.deepEqual(go("(o) => { function f({ a = { ...o }, ...b } = {}) { return [a, b] } return f({ c: 1 }) }", { z: 9 }), [{ z: 9 }, { c: 1 }]);
});

test("when the clock grows much faster than the count, the reader is warned", () => {
  const run = { series: [{ slot: 0, label: "f()", custom: true, dist: "random" }], results: [{ counting: "auto", points: L.map((n) => ({ n, ops: n, time: n * n / 1e6, space: 0, samples: [] })) }] };
  assert.match(diagnosticsHtml(run, fitAll(run, "ops"), "ops"), /Time view/); run.results[0].points.forEach((p) => { p.time = p.n / 1e3; });
  assert.equal(diagnosticsHtml(run, fitAll(run, "ops"), "ops"), "");
});

test("a cache outside the function is cleared between repeats", async () => {
  const src = "const memo = {};\nfunction fib(n) { if (n < 2) return n; if (memo[n]) return memo[n]; return memo[n] = fib(n - 1) + fib(n - 2); }", o = { gen: "(n) => n", sizes: S, trials: 7 };
  const r = await js(src, { ...o, timing: true }), f = fitSeries(r.points, "ops");
  assert.equal(f.best.key, "n"); assert.ok(Math.abs(f.best.coef[0] - 2) < 0.1, "about 2n calls, got " + f.best.coef[0]);
  assert.ok(r.points[4].time > 5 * r.points[0].time, "16x the size must not time like a cache hit: " + r.points.map((p) => p.time));
});

test("your own count is yours: methods, locals, parameters", async () => {
  assert.equal(callsHook("(a) => { class Bag { count() { return 1 } } return new Bag().count() }", "count"), false);
  for (const src of ["(a) => { class Bag { constructor() { this.n = 0 } add() { this.n++ } count() { return this.n } } const b = new Bag(); for (const x of a) b.add(); return b.count(); }", "(a) => { let s = 0, count = (x) => x + 1; for (const x of a) s = count(s); return s; }", "(a) => { const { count } = { count: (x) => x }; let s = 0; for (const x of a) s += count(x); return s; }"]) assert.equal(await cls(src), "n", src);
  assert.equal(await cls("(a) => { for (const x of a) count(); }"), "n", "and the hook still works");
});

test("trailing semicolons and comments are fine", async () => {
  for (const src of ["(a) => a.length;", "(function (a) { return a.length; });", "(a) => a.length; // done;\n"]) assert.equal(compile(src, [], [])([1, 2]), 2, src);
});

test("a generator function is run to the end", async () => {
  assert.equal(await cls("function* pairs(a) { for (const x of a) for (const y of a) yield x + y; }"), "n2");
});

test("a small but faster-growing part is not buried under a big constant", async () => {
  const at = (f) => { const p = L.map((n) => ({ n, ops: f(n) })), fit = fitSeries(p, "ops"); return [fit.best.key, fit.confidence, diagnose(p, "ops", fit).flags.map((x) => x.type)]; };
  const setup = at((n) => 1000000 + n); assert.ok(setup[0] === "n" || setup[2].length, JSON.stringify(setup));
  const rescan = at((n) => 100 * n + n * n / 1000); assert.ok(rescan[0] === "n2" || rescan[2].length, JSON.stringify(rescan));
});

test("every size gets at least the repeats asked for", async () => {
  for (let i = 0; i < 6; i++) { const r = (await runBenchmark({ tasks: [{ algoId: "bubble-sort", key: "A" }], sizes: [20, 40, 80], trials: 5, seed: i }, {})).results[0]; for (const p of r.points) assert.ok(p.samples.length >= 5, "n=" + p.n + " has " + p.samples.length); }
});

test("damaged or oversized imports are cut down to something safe", async () => {
  const store = createStore(memoryBackend()), pt = (n) => ({ n, time: 1, ops: n, space: 0, opsSe: 1e200, samples: new Array(300).fill(1) });
  await store.importAll(JSON.stringify({ runs: [{ id: "big", schema: 2, title: "t", results: { series: [{ key: "A", points: Array.from({ length: 2000 }, (_, i) => pt(i + 1)) }] } }] }));
  const p = (await store.list())[0].results.series[0].points; assert.ok(p.length <= 200 && p[0].samples.length <= 100);
  assert.doesNotThrow(() => fitSeries(p, "ops")); assert.ok(fitSeries(p.slice(0, 6), "ops").best);
  assert.equal(validateShared({ mode: "library", sizes: [1, 2], tasks: [null] }, IDS).ok, false);
  await store.importAll(JSON.stringify({ runs: [{ id: "big", schema: 2, title: "other", results: { series: [{ key: "A", points: [pt(3)] }] } }] }));
  assert.deepEqual((await store.list()).map((r) => r.title).sort(), ["other", "t"], "an import never overwrites a run you already have");
});

test("counting keeps strict mode, NaN order, and regexes after if (…)", async () => {
  const same = async (src, want) => { const r = await js("(a) => { const f = " + src + "; const got = f(a); if (JSON.stringify(got) !== " + JSON.stringify(JSON.stringify(want)) + ") throw new Error('got ' + JSON.stringify(got)); }", { sizes: [3, 6] }); assert.equal(r.counting, "auto"); };
  await same("(a) => { 'use strict'; return (function () { 'use strict'; return this === undefined })() }", true);
  await same("(a) => Array.from(new Float64Array([3, NaN, 1, 2, NaN, 0]).sort(), String)", ["0", "1", "2", "3", "NaN", "NaN"]);
  assert.equal(await cls("(a) => { let c = 0; const s = \"it's\"; for (const x of a) { if (x > 0) /'/.test(s); for (const y of a) c++; if (x > 0) /'/.test(s); } return c; }"), "n2");
  assert.equal(await cls("(a) => { const f = x => x\n !f(1); let c = 0; for (const x of a) c++; return c }"), "n");
});

test("a poor fit is never called strong evidence", () => {
  const p = [2, 3, 4, 5, 6, 7].map((n) => ({ n, ops: n ** n })), f = fitSeries(p, "ops"); if (f.misfit) assert.doesNotMatch(plainReading(f), /strong/);
  const wild = [100, 200, 400, 800, 1600, 3200].map((n, i) => ({ n, ops: n * [1, 9, 1, 12, 2, 7][i] })); assert.doesNotMatch(plainReading(fitSeries(wild, "ops")), /strong/);
});

test("an unsettled n / n log n verdict names a size that separates them", () => {
  const f = fitSeries([1000, 1200, 1450, 1750, 2100].map((n, i) => ({ n, ops: n * Math.sqrt(Math.log2(n)) * [1, 1.01, 0.99, 1.012, 0.995][i] })), "ops"), flag = diagnose(f.data.map((d) => ({ n: d.n, ops: d.y })), "ops", f).flags.find((x) => x.type === "unsure");
  assert.ok(flag && flag.suggest > 2100 && flag.suggest === separatingSize(f), JSON.stringify(flag));
});

test("compared sorts really get the shape in the title", () => {
  const form = { mode: "compare", contenders: ["selection-sort", "merge-sort"], dist: "sorted", sizes: "10, 20", trials: 1, seed: 1 }; assert.deepEqual(buildRun(form, ALGO).series.map((s) => s.dist), ["sorted", "sorted"]);
});

test("a pattern anchored at the start costs one look, not the whole string", async () => {
  const text = { gen: "(n) => 'lorem ipsum '.repeat(n / 10)", sizes: L };
  assert.equal(await cls("function isComment(text) { return /^\\/\\//.test(text) }", text), "1");
  assert.equal(await cls("(s) => { let c = 0; for (let i = 0; i < s.length; i++) if (/^#/.test(s)) c++; return c; }", { gen: text.gen, sizes: S }), "n");
  for (const re of ["/^x|zz/", "/^x/m", "/zz/", "/(^x)|zz/"]) assert.equal(await cls("(s) => " + re + ".test(s)", text), "n", re + " has to scan");
});

test("counting does not shorten how deep recursion can go through apply", async () => {
  const deep = await js("function sum(n) { return n === 0 ? 0 : 1 + sum.apply(null, [n - 1]) }", { gen: "(n) => n", sizes: [600, 1200, 2400, 4000], trials: 1 });
  assert.equal(deep.points.length, 4); assert.equal(fitSeries(deep.points, "ops").best.key, "n");
});

test("if only the counted copy runs out of stack, the timings are kept", async () => {
  // stands in for deep recursion: fails from n = 400 on, but only while built-ins are being counted
  const src = "(n) => { if (n >= 400 && !Array.prototype.includes.toString().includes('native code')) throw new RangeError('Maximum call stack size exceeded'); let c = 0; for (let i = 0; i < n; i++) c++; return c; }";
  const r = await js(src, { gen: "(n) => n", sizes: [50, 100, 200, 400, 800], timing: true });
  assert.ok(r.points.length === 5 && r.points.every((p) => p.time > 0)); assert.deepEqual(r.points.map((p) => p.ops > 0), [true, true, true, false, false]); assert.equal(r.countStopped, 400);
  const run = { series: [{ slot: 0, label: "f()", custom: true, dist: "random" }], results: [r] }; assert.match(diagnosticsHtml(run, fitAll(run, "ops"), "ops"), /ran out of stack at n = 400/);
});

test("a cache is noticed when it hides library work, or only shows at larger sizes", async () => {
  const slope = (p) => fitSeries(p.slice(-5), "time").exponent;
  const build = await js("const seen = {}; function build(n) { if (seen[n]) return seen[n]; return seen[n] = 'x'.repeat(n).split('').reverse().join(''); }", { gen: "(n) => n", sizes: L, timing: true });
  assert.ok(slope(build.points) > 0.6, "time must not be the cache's: slope " + slope(build.points).toFixed(2));
  const fib = await js("const memo = {}; function fib(n) { if (n < 2) return n; if (memo[n]) return memo[n]; return memo[n] = fib(n - 1) + fib(n - 2); }", { gen: "(n) => n", sizes: [4, 64, 128, 256, 512, 1024], timing: true });
  assert.ok(slope(fib.points) > 0.5, "slope " + slope(fib.points).toFixed(2));
});

test("a coarse clock does not make a fast size look hopeless", async () => {
  // A pretend clock with 1 ms steps, as in Firefox and Safari, and cubic work: 0.8 ms at n = 100 reads as 0.
  const real = performance.now; let at = 0; performance.now = () => Math.floor(at += 0.002); globalThis.__spend = (n) => { at += 0.8 * (n / 100) ** 3; };
  try { const r = await js("(n) => { __spend(n); return n; }", { gen: "(n) => n", sizes: [25, 50, 100, 200, 400], trials: 1, timing: true }); assert.deepEqual(r.skipped, []); assert.equal(r.points.length, 5); }
  finally { performance.now = real; delete globalThis.__spend; }
});

test("the clock's step is judged by its best tick, so a busy machine does not inflate it", () => {
  const real = performance.now.bind(performance); let t = 0, n = 0; performance.now = () => { if (++n % 50 === 0) t += n < 400 ? 30 : 1; return t; };
  try { assert.ok(clockResolution() <= 1, "said " + clockResolution()); t = 0; performance.now = () => { if (++n % 50 === 0) t += 40; return t; }; assert.ok(clockResolution() <= 4, "and it is capped"); } finally { performance.now = real; }
});

test("a hopeless size after easy ones is refused too", async () => {
  for (const sizes of [[100, 200, 1000000], [100, 1000000], [100, 1000, 1000000]]) {
    const r = (await runBenchmark({ tasks: [{ algoId: "bubble-sort", key: "A" }], sizes, trials: 1, seed: 1, timing: false }, {})).results[0];
    assert.deepEqual(r.skipped.map((s) => [s.n, s.why]), [[1000000, "slow"]], sizes.join());
  }
});

test("object rest in parameters and loops is counted, and results stay the same", async () => {
  const obj = "(n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['k' + i, i]))";
  assert.equal(await cls("(o) => { const omit = (k, { [k]: _, ...rest }) => rest; for (const k of Object.keys(o)) o = omit(k, o); return o; }", { gen: obj }), "n2");
  assert.equal(await cls("(o) => { let c = 0; for (const { ...copy } of Object.keys(o).map(() => o)) { c++; } return c; }", { gen: obj }), "n2");
  const go = (src, ...a) => compile(instrument(src), ["__tick", "__keys", "__own", "__list"], [() => true, (o) => o, (o) => o, (o) => o])(...a);
  assert.deepEqual(go("(o) => { function f({ a, ...r }) { return r } const g = ({ b, ...q }) => ({ ...q, a }), a = 1; return [f(o), g(o), Math.max.apply(null, [3, 9]), Reflect.apply(Math.min, null, [3, 9])] }", { a: 1, b: 2 }), [{ b: 2 }, { a: 1 }, 9, 3]);
});

test("only generators are run to the end, and an endless one is reported", async () => {
  assert.equal(await cls("(a) => a.values()"), "1");
  await assert.rejects(() => js("function* forever(n) { let i = 0; while (true) yield i++; }", { gen: "(n) => n", sizes: [10, 20], trials: 1 }), /never ended/);
});

test("inputs made of class instances keep their methods", async () => {
  const gen = "(n) => { class List { constructor() { this.items = []; } size() { return this.items.length; } } const l = new List(); for (let i = 0; i < n; i++) l.items.push(i); return l; }";
  const r = await js("(list) => { let c = 0; for (let i = 0; i < list.size(); i++) c++; return c; }", { gen, timing: true }); assert.equal(fitSeries(r.points, "ops").best.key, "n"); assert.ok(r.points.every((p) => p.time > 0));
});

test("an algorithm whose input is a single number is not refused for memory", async () => {
  const sizes = Array.from({ length: 25 }, (_, i) => 2600000 + i * 100000), r = (await runBenchmark({ tasks: [{ algoId: "fast-power", key: "A" }], sizes, trials: 1, seed: 1, timing: false }, {})).results[0];
  assert.deepEqual(r.skipped, []);
});

test("a helper that reuses the main function's name for its own variable is still a helper", () => {
  assert.equal(entryPoint("function sum(a) { return add(a) }\nfunction add(a) { let sum = 0; for (const x of a) sum += x; return sum }"), "sum");
  assert.equal(entryPoint("function total(a) { return add(a, 0) }\nfunction add(a, total) { return a.length + total }"), "total");
});
