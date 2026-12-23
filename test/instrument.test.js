import test from "node:test";
import assert from "node:assert/strict";
import { instrument, compile, entryPoint, callsHook, chargeBuiltins } from "../src/engine/instrument.js";
import { runBenchmark } from "../src/engine/engine-entry.js";
import { fitSeries, agreement, whyNoFit } from "../src/analysis/analysis-entry.js";
import { SNIPPETS, SHAPE } from "../bench/snippets.mjs";

// Run source with ticks; returns [result, number of ticks].
function ticks(src, ...args) {
  let n = 0;
  const f = compile(instrument(src), ["__tick", "__keys"], [() => { n++; return true; }, (o) => { n += Object.keys(o).length; return o; }]);
  return [f(...args), n];
}
const charged = (f) => { let n = 0; const restore = chargeBuiltins((k) => { n += k; }); let r; try { r = f(); } finally { restore(); } return [r, n]; };

test("every loop form ticks once per iteration, plus one for the call", () => {
  assert.deepEqual(ticks("(n) => { let s = 0; for (let i = 0; i < n; i++) s++; return s; }", 5), [5, 6]);
  assert.deepEqual(ticks("(n) => { let s = 0; while (s < n) s++; return s; }", 5), [5, 6]);
  assert.deepEqual(ticks("(n) => { let s = 0; do { s++ } while (s < n); return s; }", 5), [5, 6]);
  assert.deepEqual(ticks("(n) => { let s = 0; for (;;) { if (s >= n) break; s++; } return s; }", 5), [5, 7]);
  assert.deepEqual(ticks("(o) => { let s = ''; for (const k in o) s += k; return s; }", { a: 1, b: 2 }), ["ab", 3]);
  assert.deepEqual(ticks("(n) => { let s = 0, i = 0; for (; i < n;) i++, s++; return s; }", 4), [4, 5], "missing header parts");
  assert.deepEqual(ticks("(n) => { let s = 0; for (let i = 0, j = n; i < j; i++, j--) s++; return s; }", 6), [3, 4], "commas in the header");
});

test("function calls tick, whatever way the function is written", () => {
  assert.deepEqual(ticks("function f(n) { return n ? f(n - 1) : 0; }", 4), [0, 5]);
  assert.deepEqual(ticks("(n) => { const f = x => x ? f(x - 1) : 0; return f(n); }", 4), [0, 6]);
  assert.deepEqual(ticks("(n) => { const o = { m(x) { return x + 1; }, get g() { return 2; }, async: 3, ['c' + 1](x) { return x; } }; return o.m(n) + o.g + o.c1(1); }", 1), [5, 4]);
  assert.deepEqual(ticks("(n) => { class A { constructor() { this.x = n; } twice() { return this.x * 2; } static s() { return 1; } } return new A().twice() + A.s(); }", 3), [7, 4]);
  assert.deepEqual(ticks("(xs) => xs.map(x => ({ v: x })).map(({ v }) => v + 1)", [1, 2]), [[2, 3], 5], "object literals and destructuring");
  assert.deepEqual(ticks("(a) => (b => c => a + b + c)(1)(2)", 1), [4, 3], "curried arrows");
});

test("instrumenting never changes what the code returns", () => {
  const tricky = [
    ["(a) => { const f = x => x + 1\n const g = x => x * 2\n return f(a) + g(a) }", [3], 10],                       // no semicolons
    ["(a) => a > 1 ? (x => x)(a) : a", [5], 5],
    ["(a) => [x => x + 1, y => y * 2].map(f => f(a))", [4], [5, 8]],
    ["(a) => `n=${[1, 2].map(x => `<${x}>`).join('')}${a}`", [7], "n=<1><2>7"],
    ["(a) => { const f = x => `${x}-${x + 1}-${(y => `${y}${y}`)(x)}`; return f(a) }", [1], "1-2-11"],
    ["(a) => `${a.map(x => x + 1)}|${a.map(x => x)}`", [[1, 2]], "2,3|1,2"],
    ["(s) => s.replace(/[/(){}]/g, '').split(/\\s+/).length / 1", ["a (b) {c}"], 3],
    ["(a) => { /* for (;;) { */ const s = 'while (1) {'; // }\n return s.length + a }", [1], 12],
    ["(a) => { label: for (const x of a) { for (const y of a) { if (y > 1) continue label; } } return 'ok' }", [[1, 2]], "ok"],
    ["(o) => { const { of, if: cond, do: d } = o; return of + cond + d }", [{ of: 1, if: 2, do: 3 }], 6],
    ["(n) => { let i = 0; do i++; while (i < n); return i }", [3], 3],
    ["(n) => { if (n) { return n } else { return -n } }", [2], 2],
    ["(n) => { switch (n) { case 1: { return 'a' } default: return 'b' } }", [1], "a"],
    ["(n) => { try { throw n } catch (e) { return e } finally { } }", [9], 9],
    ["(n) => { const a = [3, 1, 2]; a.sort((x, y) => x - y); return a[0] / n / 1 }", [1], 1],
    ["(x) => x?.a?.for ?? 'none'", [{ a: { for: 5 } }], 5],
    ["(n) => ((a, b = () => 2, ...rest) => a + b() + rest.length)(n, undefined, 1, 1)", [1], 5],
    ["(n) => { let r = 1; r **= 2; r ??= 3; return n => r }", [1], "function"],
    ["(n) => 0x1F + 1e-3 * 1000 + 1_000 + .5 * 2", [1], 1033]
  ];
  for (const [src, args, want] of tricky) { const [got] = ticks(src, ...args); if (want === "function") assert.equal(typeof got, "function"); else assert.deepEqual(got, want, src); }
});

test("a snippet with helpers runs the right function", () => {
  assert.equal(entryPoint("function helper(x) { return x }\nfunction solve2(a) { return helper(a) }"), "solve2");
  assert.equal(entryPoint("const solve = (a) => a\nfunction later() {}"), "solve", "solve/main/run win over position");
  assert.equal(entryPoint("var twoSum = function(nums, target) { return nums }"), "twoSum");
  assert.equal(entryPoint("const x = 5"), null);
  assert.equal(compile("function a(x) { return x + 1 }\nfunction b(x) { return a(x) * 2 }", [], [])(3), 8);
  assert.throws(() => compile("(n) => {", [], []), SyntaxError);
  assert.throws(() => compile("5", [], []), /not a function/);
});

test("manual counting is detected from code, not from comments or look-alikes", () => {
  assert.equal(callsHook("(a) => { count(); }", "count"), true);
  assert.equal(callsHook("(a) => { /* count() */ return 'count()'; }", "count"), false);
  assert.equal(callsHook("(a) => list.count()", "count"), false);
  assert.equal(callsHook("(a) => { let count = 0; count++; return (count) }", "count"), false);
  assert.equal(callsHook("function count(a) { return a } count(1)", "count"), false);
});

test("built-ins pay for the work they hide, and are always put back", () => {
  const before = [Array.prototype.includes, Array.prototype.sort, Object.keys, Object.getPrototypeOf([][Symbol.iterator]()).next];
  const a = [5, 3, 8, 1];
  assert.deepEqual(charged(() => a.includes(8)), [true, 3], "found third: looked at three");
  assert.deepEqual(charged(() => a.includes(9)), [false, 4]);
  assert.deepEqual(charged(() => a.slice(1, 3)), [[3, 8], 2]);
  assert.deepEqual(charged(() => [...a]), [[5, 3, 8, 1], 4]);
  assert.deepEqual(charged(() => new Set(a).size), [4, 4]);
  assert.deepEqual(charged(() => { let s = 0; for (const x of a) s += x; return s; }), [17, 4]);
  assert.deepEqual(charged(() => ["1", "2"].map(Number)), [[1, 2], 2], "native callbacks are charged");
  assert.deepEqual(charged(() => Array.from({ length: 3 }, Boolean)), [[false, false, false], 3]);
  assert.deepEqual(charged(() => "a,b".split(",")), [["a", "b"], 3]);
  assert.deepEqual(charged(() => [10, 9, 1].sort())[0], [1, 10, 9], "default sort still compares as text");
  assert.deepEqual(charged(() => [3, undefined, 1].sort())[0], [1, 3, undefined]);
  assert.ok(charged(() => [3, 2, 1, 0].sort((x, y) => x - y))[0].join() === "0,1,2,3");
  assert.deepEqual(charged(() => new Uint8Array([3, 1, 2]).sort().join())[0], "1,2,3");
  assert.throws(() => charged(() => { throw new Error("boom"); }), /boom/);
  assert.deepEqual([Array.prototype.includes, Array.prototype.sort, Object.keys, Object.getPrototypeOf([][Symbol.iterator]()).next], before, "restored, even after an exception");
});

test("ordinary pasted functions get the right class with no count() calls", async () => {
  const wrong = [];
  for (const s of SNIPPETS) {
    const out = await runBenchmark({ tasks: [{ custom: true, key: "A", genSrc: s.gen, runSrc: s.src }], sizes: s.sizes, trials: 3, seed: 11, timing: false }, {});
    assert.equal(out.results[0].counting, "auto", s.name);
    const f = fitSeries(out.results[0].points, "ops"), a = agreement(f.best, { key: s.want, shape: SHAPE[s.want] });
    if (a !== "agree") wrong.push([s.name, "want " + s.want, "got " + f.best.key, a]);
  }
  assert.ok(wrong.filter((w) => w[3] === "diff").length === 0 && wrong.length <= 2, JSON.stringify(wrong));
});

test("code the counter cannot follow is still timed, and says why there is no count", async () => {
  // a clash with the injected name makes the instrumented version uncompilable while the original is fine
  const src = "(n) => { let s = 0; for (let i = 0; i < n; i++) s += i % __tick; return s; }";
  const out = await runBenchmark({ tasks: [{ custom: true, key: "A", genSrc: "(n) => n", runSrc: "let __tick = 3;\nconst go = " + src }], sizes: [2000, 4000, 8000], trials: 2, seed: 1 }, {});
  const r = out.results[0];
  assert.equal(r.counting, "none");
  assert.ok(r.points.every((p) => p.time > 0), "timing still works");
  assert.match(whyNoFit(r, "ops").note, /can't follow/);
});
