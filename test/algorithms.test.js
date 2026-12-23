// Does every library algorithm compute the RIGHT ANSWER? (v2 only checked operation counts, so an
// algorithm could be wrong, or not be the algorithm it claimed to be, without any test noticing.)
import test from "node:test";
import assert from "node:assert/strict";
import { ALGOS, ORDER, makeRng, makeCounters, getCatalog } from "../src/engine/engine-entry.js";
import { makeTimedRun } from "../src/engine/runner.js";

const NS = { "fib-naive": [1, 2, 10, 18], hanoi: [1, 3, 10], "subset-sum-bruteforce": [1, 4, 10], permutations: [1, 3, 6], "subsets-bitmask": [1, 5, 10], "matmul-naive": [1, 2, 9], "floyd-warshall": [2, 9, 30], karatsuba: [1, 2, 3, 7, 16, 33], "lcs-dp": [1, 2, 9, 40] };
function runOne(id, n, dist, seed = 9) {
  const A = ALGOS[id], c = makeCounters(), input = A.gen(n, dist, makeRng(seed)), pristine = structuredClone(input);
  return { out: A.run(input, { count: c.count, alloc: c.alloc, free: c.free, rng: makeRng(seed + 1) }), input: pristine, after: input, c, n };
}
const sortedCopy = (a) => a.slice().sort((x, y) => x - y);
const dijkstraCheck = (V, adj) => { const d = new Array(V).fill(Infinity); d[0] = 0; for (let r = 0; r < V; r++) for (let u = 0; u < V; u++) for (const e of adj[u]) if (d[u] + e.w < d[e.to]) d[e.to] = d[u] + e.w; return d; };

const CHECK = {
  "array-sum": ({ out, input }) => assert.equal(out, input.reduce((s, x) => s + x, 0)),
  "pairsum-nested": ({ out, input }) => { let k = 0; input.arr.forEach((x, i) => input.arr.forEach((y, j) => { if (j > i && x + y === input.target) k++; })); assert.equal(out, k); },
  "pairsum-hash": ({ out, input }) => { const seen = []; let k = 0; for (const x of input.arr) { if (seen.includes(input.target - x)) k++; seen.push(x); } assert.equal(out, k); },
  "reverse-array": ({ out, input }) => assert.deepEqual(out, input.slice().reverse()),
  "prefix-sum-query": ({ out, input }) => assert.equal(out, input.queries.reduce((s, [a, b]) => s + input.arr.slice(a, b + 1).reduce((t, x) => t + x, 0), 0)),
  "linear-search": ({ out }) => assert.equal(out, -1),
  "binary-search": ({ out }) => assert.equal(out, -1),
  "interpolation-search": ({ out, input }) => assert.equal(out, input.targets.reduce((s, t) => s + input.arr.indexOf(t), 0)),
  "quickselect": ({ out, input }) => assert.equal(out, sortedCopy(input)[input.length >> 1]),
  "hashset-lookup": ({ out, input }) => assert.equal(out, input.queries.filter((q) => input.set.has(q)).length),
  "hashset-build": ({ out, input }) => assert.equal(out, new Set(input).size),
  "fib-naive": ({ out, n }) => { let a = 0, b = 1; for (let i = 0; i < n; i++) [a, b] = [b, a + b]; assert.equal(out, a); },
  "fib-memo": ({ out, n }) => { let a = 0, b = 1; for (let i = 0; i < n; i++) [a, b] = [b, a + b]; assert.equal(out, a); },
  "hanoi": ({ c, n }) => assert.equal(c.ops, 2 ** n - 1),
  "subset-sum-bruteforce": ({ out, c, n }) => { assert.equal(out, false); assert.equal(c.ops, 2 ** (n + 1) - 1); },
  "permutations": ({ out, c, n }) => { let f = 1; for (let i = 2; i <= n; i++) f *= i; assert.equal(out.seen, f); assert.equal(c.ops, f); },
  "subsets-bitmask": ({ out, input, c, n }) => { assert.equal(out, input.reduce((s, x) => s + x, 0)); assert.equal(c.ops, n * 2 ** n); },
  "matmul-naive": ({ out, input }) => input.A.forEach((row, i) => row.forEach((_, j) => assert.equal(out[i][j], row.reduce((s, x, k) => s + x * input.B[k][j], 0)))),
  "bfs": ({ out, input }) => assert.equal(out, input.V),
  "dfs": ({ out, input }) => assert.equal(new Set(out).size, input.V),
  "topological-sort": ({ out, input }) => { assert.equal(out.length, input.V); const at = new Map(out.map((v, i) => [v, i])); input.adj.forEach((list, u) => list.forEach((v) => assert.ok(at.get(u) < at.get(v)))); },
  "dijkstra-binheap": ({ out, input }) => assert.deepEqual(out, dijkstraCheck(input.V, input.adj)),
  "floyd-warshall": ({ out, input }) => { assert.deepEqual(out[0], dijkstraCheck(input.V, input.adj)); out.forEach((row, i) => row.forEach((x, j) => assert.equal(x, out[j][i]))); },
  "union-find": ({ out, input }) => { const label = Array.from({ length: input.n }, (_, i) => i); for (const [a, b] of input.pairs) { const x = label[a], y = label[b]; if (x !== y) label.forEach((l, i) => { if (l === y) label[i] = x; }); } assert.equal(out, new Set(label).size); },
  "substring-naive": ({ out, input }) => assert.equal(out, input.text.indexOf(input.pattern)),
  "kmp-search": ({ out, input }) => assert.equal(out, input.text.indexOf(input.pattern)),
  "lcs-dp": ({ out, input }) => { const memo = new Map(), f = (i, j) => { if (!i || !j) return 0; const k = i * 1000 + j; if (!memo.has(k)) memo.set(k, input.a[i - 1] === input.b[j - 1] ? f(i - 1, j - 1) + 1 : Math.max(f(i - 1, j), f(i, j - 1))); return memo.get(k); }; assert.equal(out, f(input.a.length, input.b.length)); },
  "bst-insert": ({ out, input }) => assert.deepEqual(out, sortedCopy(input)),
  "prime-trial-division": ({ out }) => assert.equal(out, true),
  "fast-power": ({ out, n }) => { let r = 1; for (let i = 0; i < n; i++) r = r * 3 % 1000007; assert.equal(out, r); },
  "sieve": ({ out, n }) => assert.deepEqual(out, Array.from({ length: n + 1 }, (_, x) => x).filter((x) => { if (x < 2) return false; for (let d = 2; d * d <= x; d++) if (x % d === 0) return false; return true; })),
  "karatsuba": ({ out, input }) => { const want = new Array(2 * input.a.length - 1).fill(0); input.a.forEach((x, i) => input.b.forEach((y, j) => { want[i + j] += x * y; })); assert.deepEqual(out, want); },
  "dynamic-array-push": ({ out, n }) => assert.equal(out, n),
  "dynamic-array-push-naive": ({ out, n }) => assert.equal(out, n),
  "binary-counter-increment": ({ out, n }) => assert.equal(out, Math.floor(Math.log2(n)) + 1)
};
for (const [id, A] of Object.entries(ALGOS)) if (A.category === "Sorting") CHECK[id] = ({ out, input }) => assert.deepEqual(out, sortedCopy(input));

const shapes = (A) => A.dists || (A.distAware ? ["random", "sorted", "reversed", "nearly", "few"] : ["random"]);
test("every algorithm returns the right answer, on every input shape, down to n = 1", () => {
  for (const id of ORDER) {
    assert.ok(CHECK[id], "no correctness check for " + id);
    for (const dist of shapes(ALGOS[id])) for (const n of NS[id] || [1, 2, 3, 10, 61]) {
      if ((id === "floyd-warshall" || id === "dijkstra-binheap") && n < 2) continue;
      try { CHECK[id](runOne(id, n, dist)); } catch (e) { e.message = `${id} (${dist}, n=${n}): ${e.message}`; throw e; }
    }
  }
});

test("the timed copy (counters stripped) is the same algorithm", () => {
  for (const id of ORDER) for (const dist of shapes(ALGOS[id])) {
    const A = ALGOS[id], n = (NS[id] || [61]).at(-1), src = A.run.toString();
    const timed = makeTimedRun({ algo: A }, makeRng(10));
    assert.deepEqual(timed(A.gen(n, dist, makeRng(9))), runOne(id, n, dist, 9).out, id + " " + dist);
    assert.ok(/\bcount\(/.test(src), id + " never counts anything");
  }
});

test("algorithms marked read-only really leave their input alone, and free what they allocate", () => {
  for (const id of ORDER) if (!ALGOS[id].mutates) for (const dist of shapes(ALGOS[id])) {
    const r = runOne(id, (NS[id] || [61]).at(-1), dist);
    assert.deepEqual(r.after, r.input, id + " changed its input");
    assert.equal(r.c.cur, 0, id + " leaks alloc()");
  }
});

test("the catalogue describes every algorithm completely", () => {
  const cat = getCatalog();
  assert.equal(cat.length, ORDER.length); assert.equal(new Set(ORDER).size, ORDER.length);
  for (const c of cat) { assert.ok(c.note.length > 30, c.id); assert.ok(c.sizes.every((n) => !c.sizeCap || n <= c.sizeCap), c.id + " default sizes exceed its own cap"); if (c.expectedKey === "nk" || c.expectedKey === "bn") assert.ok(c.expectedShape > 1, c.id); }
});
