import test from "node:test";
import assert from "node:assert/strict";
import { makeArray, makeGraph, makeString, makeMatrix } from "../src/engine/generators.js";
import { makeRng } from "../src/engine/rng.js";

test("seeded generators are reproducible (same seed -> identical input)", () => {
  const a = makeArray(200, "random", makeRng(123));
  const b = makeArray(200, "random", makeRng(123));
  assert.deepEqual(a, b);
  const c = makeArray(200, "random", makeRng(124));
  assert.notDeepEqual(a, c);
});

test("array distributions have the right shape", () => {
  const sorted = makeArray(500, "sorted", makeRng(1));
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] >= sorted[i - 1]);

  const rev = makeArray(500, "reversed", makeRng(1));
  for (let i = 1; i < rev.length; i++) assert.ok(rev[i] <= rev[i - 1]);

  const nearly = makeArray(1000, "nearly", makeRng(2));
  let inv = 0; for (let i = 1; i < nearly.length; i++) if (nearly[i] < nearly[i - 1]) inv++;
  assert.ok(inv > 0 && inv < 0.25 * nearly.length, "nearly-sorted has few inversions: " + inv);

  const few = makeArray(2000, "few", makeRng(3));
  const distinct = new Set(few).size;
  assert.ok(distinct <= Math.ceil(Math.sqrt(2000)) + 1, "few-distinct has ~sqrt(n) values: " + distinct);
});

test("graphs are connected and density-controlled", () => {
  const V = 300;
  const sparse = makeGraph(V, { density: "sparse" }, makeRng(5));
  const dense = makeGraph(V, { density: "dense" }, makeRng(5));
  assert.equal(sparse.V, V);

  const reachable = (g) => {
    const seen = new Array(g.V).fill(false); const q = [0]; seen[0] = true; let c = 1;
    while (q.length) { const u = q.pop(); for (const e of g.adj[u]) { const t = g.weighted ? e.to : e; if (!seen[t]) { seen[t] = true; c++; q.push(t); } } }
    return c;
  };
  assert.equal(reachable(sparse), V, "sparse graph is connected (spanning tree)");
  assert.equal(reachable(dense), V, "dense graph is connected");

  const edges = (g) => g.adj.reduce((s, l) => s + l.length, 0) / 2;
  assert.ok(edges(dense) > 5 * edges(sparse), "dense has many more edges than sparse");
});

test("weighted graph carries edge weights for Dijkstra", () => {
  const g = makeGraph(100, { density: "sparse", weighted: true }, makeRng(9));
  assert.ok(g.weighted);
  assert.ok(g.adj[0].every((e) => typeof e.to === "number" && e.w >= 1));
});

test("worst-case string defeats naive substring search", () => {
  const s = makeString(1000, {}, makeRng(0));
  assert.equal(s.text.length, 1000);
  assert.ok(s.pattern.endsWith("b"));
  assert.equal(s.text.indexOf("b"), -1, "text is all 'a' so the pattern's 'b' never matches");
  assert.ok(s.m >= 2);
});

test("matrix generator builds an n x n pair", () => {
  const m = makeMatrix(20, makeRng(4));
  assert.equal(m.n, 20);
  assert.equal(m.A.length, 20);
  assert.equal(m.A[0].length, 20);
  assert.equal(m.B.length, 20);
});
