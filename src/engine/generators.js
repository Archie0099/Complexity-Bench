// Seeded input generators. Every algorithm's gen() builds its input from one of these so the
// whole library shares reproducible, shape-controllable data. All randomness flows through the
// passed-in rng (never Math.random), so the same seed reproduces the same input exactly.

import { rngInt } from "./rng.js";

// Array of n integers in a chosen shape.
//   random   uniform in [0, 2n)         (default)
//   sorted   0,1,2,...,n-1
//   reversed n-1,...,1,0
//   nearly   sorted with ~3% random swaps
//   few      few distinct values (~sqrt(n) buckets)
export function makeArray(n, dist, rng) {
  const a = new Array(n);
  let i;
  if (dist === "sorted") { for (i = 0; i < n; i++) a[i] = i; return a; }
  if (dist === "reversed") { for (i = 0; i < n; i++) a[i] = n - 1 - i; return a; }
  if (dist === "nearly") {
    for (i = 0; i < n; i++) a[i] = i;
    // ~3% LOCAL adjacent swaps: each creates one small inversion, so the input is genuinely
    // nearly-sorted and insertion/bubble run O(n). (Long-range swaps would make them O(n²).)
    // (n < 2 has no adjacent pair to swap - doing it anyway grew a 1-element array to [undefined, 0].)
    const swaps = n < 2 ? 0 : Math.max(1, Math.floor(n * 0.03));
    for (i = 0; i < swaps; i++) { const x = rngInt(rng, n - 1); const t = a[x]; a[x] = a[x + 1]; a[x + 1] = t; }
    return a;
  }
  if (dist === "few") { const k = Math.max(2, Math.floor(Math.sqrt(n))); for (i = 0; i < n; i++) a[i] = rngInt(rng, k); return a; }
  for (i = 0; i < n; i++) a[i] = rngInt(rng, n * 2);          // random (default)
  return a;
}

// Two n x n integer matrices for matrix multiply.
export function makeMatrix(n, rng) {
  const A = new Array(n), B = new Array(n);
  for (let i = 0; i < n; i++) { A[i] = makeArray(n, "random", rng); B[i] = makeArray(n, "random", rng); }
  return { A, B, n };
}

// Connected undirected graph as an adjacency list (size axis = V vertices).
//   density: "sparse" (E ~ 4V -> traversal is O(V))  or  "dense" (E ~ V^2/4 -> bends to O(V^2))
//   weighted: edges carry {to, w} (for Dijkstra); otherwise edges are plain target indices.
// A random spanning tree guarantees connectivity, so BFS/DFS reach every vertex from root 0.
export function makeGraph(V, opts, rng) {
  opts = opts || {};
  const weighted = !!opts.weighted;
  const dense = opts.density === "dense";
  const adj = new Array(V);
  for (let i = 0; i < V; i++) adj[i] = [];
  const add = (u, v) => {
    if (u === v) return;
    if (weighted) { const w = 1 + rngInt(rng, 100); adj[u].push({ to: v, w }); adj[v].push({ to: u, w }); }
    else { adj[u].push(v); adj[v].push(u); }
  };
  for (let i = 1; i < V; i++) add(i, rngInt(rng, i));         // spanning tree -> connected
  const extra = dense ? Math.floor((V * V) / 4) : V * 3;      // extra edges set the density
  for (let k = 0; k < extra; k++) add(rngInt(rng, V), rngInt(rng, V));
  return { V, adj, weighted };
}

// {text, pattern} engineered so naive substring search hits its O(n*m) worst case:
// text is n 'a's; pattern is (m-1) 'a's then a 'b', so every alignment scans far before failing.
// With m ~ n/2 the naive cost is ~n^2 while KMP stays ~n. (rng kept for signature symmetry.)
export function makeString(n, opts, rng) {     // eslint-disable-line no-unused-vars
  const m = Math.max(2, Math.floor(n / 2));
  const text = "a".repeat(n);
  const pattern = "a".repeat(m - 1) + "b";
  return { text, pattern, n, m };
}

// Random dependency graph with no cycles: edges only ever point from an earlier to a later vertex in a
// hidden random order. Densities match makeGraph.
export function makeDag(V, density, rng) {
  const label = Array.from({ length: V }, (_, i) => i);
  for (let i = V - 1; i > 0; i--) { const j = rngInt(rng, i + 1), t = label[i]; label[i] = label[j]; label[j] = t; }
  const adj = Array.from({ length: V }, () => []), edges = V < 2 ? 0 : density === "dense" ? Math.floor((V * V) / 4) : V * 4;
  for (let k = 0; k < edges; k++) {
    let a = rngInt(rng, V), b = rngInt(rng, V - 1); if (b >= a) b++;
    if (a > b) { const t = a; a = b; b = t; }
    adj[label[a]].push(label[b]);
  }
  return { V, adj };
}
