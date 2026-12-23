import test from "node:test";
import assert from "node:assert/strict";
import { getCatalog, runBenchmark, ORDER } from "../src/engine/engine-entry.js";

const catalog = getCatalog();
const byId = Object.fromEntries(catalog.map((c) => [c.id, c]));

async function bench(id, { dist = "random", sizes, trials = 1, seed = 42, timing = false } = {}) {
  const meta = byId[id];
  if (!meta) throw new Error("no such algorithm: " + id);
  const out = await runBenchmark(
    { tasks: [{ algoId: id, key: "A" }], sizes: sizes || meta.sizes, dist, trials, seed, timing },
    { yield: () => Promise.resolve() }
  );
  return out.results[0].points;
}
const ops1 = async (id, n, o = {}) => (await bench(id, { sizes: [n], ...o }))[0].ops;

test("catalogue exposes all 44 algorithms with required metadata", () => {
  assert.equal(catalog.length, 44);
  assert.equal(ORDER.length, 44);
  for (const c of catalog) {
    for (const k of ["id", "name", "category", "expected", "expectedKey", "spaceExpected", "spaceKey", "sizes", "genSrc", "runSrc"]) {
      assert.ok(c[k] !== undefined && c[k] !== null, `${c.id} missing ${k}`);
    }
    assert.ok(Array.isArray(c.sizes) && c.sizes.length >= 3, `${c.id} needs >= 3 sizes`);
  }
});

test("measured points carry the full shape", async () => {
  const pts = await bench("merge-sort", { sizes: [1000, 2000], trials: 2, timing: true });
  for (const p of pts) for (const k of ["n", "time", "tMed", "tLo", "tHi", "ops", "space", "samples"]) assert.ok(k in p, "missing " + k);
  assert.ok(pts[0].tLo <= pts[0].tHi);
  assert.ok(pts[0].samples.length >= 2);
});

test("closed-form exact operation counts (the strongest correctness check)", async () => {
  assert.equal(await ops1("matmul-naive", 16), 16 ** 3);           // n^3
  assert.equal(await ops1("matmul-naive", 32), 32 ** 3);
  assert.equal(await ops1("hanoi", 10), 2 ** 10 - 1);              // 2^n - 1
  assert.equal(await ops1("hanoi", 16), 2 ** 16 - 1);
  assert.equal(await ops1("selection-sort", 200), (200 * 199) / 2); // n(n-1)/2, input-insensitive
  assert.equal(await ops1("selection-sort", 400), (400 * 399) / 2);
  assert.equal(await ops1("array-sum", 1000), 1000);              // exactly n
  assert.equal(await ops1("reverse-array", 1000), 500);          // n/2 swaps
  let n = 1000, exp = 0; for (let p = 1; p <= n; p *= 2) exp += Math.floor(n / p);
  assert.equal(await ops1("binary-counter-increment", n), exp);  // sum floor(n/2^i) = 1994 < 2n
  assert.ok(exp < 2 * n);
});

test("engineering size caps are enforced", async () => {
  const qf = await bench("quicksort-firstpivot", { sizes: [100, 800, 3200, 6400, 12800] });
  assert.ok(Math.max(...qf.map((p) => p.n)) <= 3200, "first-pivot quicksort caps at 3200");
  const f = await bench("fib-naive", { sizes: [16, 24, 32, 40, 64] });
  assert.ok(Math.max(...f.map((p) => p.n)) <= 32, "fib-naive caps at 32");
  const h = await bench("hanoi", { sizes: [10, 20, 24, 30] });
  assert.ok(Math.max(...h.map((p) => p.n)) <= 24, "hanoi caps at 24");
});

test("runs are reproducible for a fixed seed (incl. random-pivot quicksort)", async () => {
  const a = await bench("quicksort", { sizes: [2000, 4000], seed: 7 });
  const b = await bench("quicksort", { sizes: [2000, 4000], seed: 7 });
  assert.deepEqual(a.map((p) => p.ops), b.map((p) => p.ops));
  const diff = await bench("quicksort", { sizes: [2000, 4000], seed: 999 });
  assert.notDeepEqual(a.map((p) => p.ops), diff.map((p) => p.ops));
});

test("input shape changes the work done (best vs worst case)", async () => {
  const insSorted = await ops1("insertion-sort", 1600, { dist: "sorted" });
  const insRev = await ops1("insertion-sort", 1600, { dist: "reversed" });
  assert.ok(insSorted < 2 * 1600, "sorted insertion is ~linear");
  assert.ok(insRev > 100 * insSorted, "reversed insertion is ~quadratic");

  const bubSorted = await ops1("bubble-sort", 1600, { dist: "sorted" });
  assert.ok(bubSorted < 2 * 1600, "bubble early-exits on sorted input");

  const qfSorted = await ops1("quicksort-firstpivot", 1600, { dist: "sorted" });
  const qfRandom = await ops1("quicksort-firstpivot", 1600, { dist: "random" });
  assert.ok(qfSorted > 10 * qfRandom, "first-pivot quicksort degrades on sorted input");
});

test("graph density (sparse vs dense) changes BFS growth", async () => {
  const sparse = await bench("bfs", { sizes: [400, 1600], dist: "sparse" });
  const dense = await bench("bfs", { sizes: [400, 1600], dist: "dense" });
  const rSparse = sparse[1].ops / sparse[0].ops;   // ~4x  (linear in V, 4x V)
  const rDense = dense[1].ops / dense[0].ops;       // ~16x (quadratic in V)
  assert.ok(rDense > 2.2 * rSparse, `dense BFS grows faster (sparse ${rSparse.toFixed(1)}x vs dense ${rDense.toFixed(1)}x)`);
});

test("amortized algorithms expose flat per-operation cost", async () => {
  const dbl = await bench("dynamic-array-push", { sizes: [10000, 20000, 40000] });
  assert.ok(Math.abs(dbl[2].ops / dbl[1].ops - 2) < 0.15, "doubling: total work is linear");
  for (const p of dbl) assert.ok("opsPerN" in p, "amortized points expose opsPerN");
  assert.ok(Math.abs(dbl[2].opsPerN / dbl[0].opsPerN - 1) < 0.1, "doubling: per-push cost is flat (O(1) amortized)");

  const naive = await bench("dynamic-array-push-naive", { sizes: [1000, 2000, 4000] });
  assert.ok(naive[2].ops / naive[1].ops > 3.5, "naive +1 growth is quadratic (4x per doubling of n)");

  const bc = await bench("binary-counter-increment", { sizes: [10000, 20000, 40000] });
  for (const p of bc) assert.ok(p.opsPerN < 2, "binary counter is O(1) amortized per increment");
});
