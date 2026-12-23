import { makeGraph, makeDag } from "../generators.js";
import { rngInt } from "../rng.js";

// Graph traversals (size axis = number of vertices V). For BFS/DFS the input-shape control
// switches graph DENSITY: a sparse graph (E ~ V) reads as O(V); a dense graph (E ~ V²) bends
// toward O(V²) - the same code, two complexity classes, decided by the data. Dijkstra is kept
// sparse so its (V+E)·log V cost reads cleanly as O(n log n).

export const graphs = {
  "bfs": {
    name: "Breadth-first search", category: "Graphs",
    expected: "O(V + E)", expectedKey: "n", spaceExpected: "O(V)", spaceKey: "n",
    mutates: false, distAware: true, dists: ["sparse", "dense"], maxRepeats: 3, cells: (n, dist) => (dist === "dense" ? n * n / 2 : 10 * n),
    note: "Explores level by level from vertex 0 using a queue. On a sparse graph that is O(V); on a dense graph (E ~ V²) the same routine bends to O(V²).",
    sizes: [200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeGraph(n, { density: dist === "dense" ? "dense" : "sparse" }, rng); },
    run(input, { count, alloc, free }) {
      const V = input.V, adj = input.adj;
      const visited = new Array(V).fill(false); alloc(V);
      const queue = new Array(V); let head = 0, tail = 0; alloc(V);
      visited[0] = true; queue[tail++] = 0;
      while (head < tail) {
        const u = queue[head++], nb = adj[u];
        for (let i = 0; i < nb.length; i++) { count(); const v = nb[i]; if (!visited[v]) { visited[v] = true; queue[tail++] = v; } }
      }
      free(V); free(V);
      return tail;
    }
  },

  "dfs": {
    name: "Depth-first search", category: "Graphs",
    expected: "O(V + E)", expectedKey: "n", spaceExpected: "O(V)", spaceKey: "n",
    mutates: false, distAware: true, dists: ["sparse", "dense"], maxRepeats: 3, cells: (n, dist) => (dist === "dense" ? n * n / 2 : 10 * n),
    note: "Explores as deep as possible first, using an explicit stack. O(V) on a sparse graph; bends to O(V²) on a dense one.",
    sizes: [200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeGraph(n, { density: dist === "dense" ? "dense" : "sparse" }, rng); },
    run(input, { count, alloc, free }) {
      const V = input.V, adj = input.adj;
      const visited = new Array(V).fill(false), next = new Array(V).fill(0); alloc(2 * V);
      const stack = [0], order = [0]; alloc(1);
      visited[0] = true;
      while (stack.length) {
        const u = stack[stack.length - 1], nb = adj[u];
        if (next[u] === nb.length) { stack.pop(); free(1); continue; }   // u is finished -> back up
        const v = nb[next[u]++]; count();                                // look at u's next edge
        if (!visited[v]) { visited[v] = true; order.push(v); stack.push(v); alloc(1); }   // go deeper at once
      }
      free(2 * V);
      return order;                              // the order vertices were first reached
    }
  },

  "dijkstra-binheap": {
    name: "Dijkstra (binary heap)", category: "Graphs",
    expected: "O((V+E) log V)", expectedKey: "nlogn", spaceExpected: "O(V)", spaceKey: "n",
    mutates: false, distAware: false, maxRepeats: 3, cells: (n) => 24 * n,
    note: "Shortest paths from vertex 0 on a weighted sparse graph using a binary-heap priority queue - (V+E)·log V, which reads as O(n log n).",
    sizes: [500, 1000, 2000, 4000, 8000, 16000],
    gen(n, dist, rng) { return makeGraph(n, { density: "sparse", weighted: true }, rng); },
    run(input, { count, alloc, free }) {
      const V = input.V, adj = input.adj;
      const dist = new Array(V).fill(Infinity); alloc(V);
      dist[0] = 0;
      const heap = [];                       // array of [d, node]
      function push(d, node) {
        heap.push([d, node]); alloc(1);
        let i = heap.length - 1;
        while (i > 0) { const p = (i - 1) >> 1; count(); if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; }
      }
      function pop() {
        const top = heap[0], last = heap.pop(); free(1);
        if (heap.length > 0) {
          heap[0] = last; let i = 0; const m = heap.length;
          while (true) {
            let l = 2 * i + 1, r = 2 * i + 2, s = i; count();
            if (l < m && heap[l][0] < heap[s][0]) s = l;
            if (r < m && heap[r][0] < heap[s][0]) s = r;
            if (s === i) break;
            const t = heap[s]; heap[s] = heap[i]; heap[i] = t; i = s;
          }
        }
        return top;
      }
      push(0, 0);
      while (heap.length) {
        const top = pop(), d = top[0], u = top[1];
        if (d > dist[u]) continue;
        const nb = adj[u];
        for (let i = 0; i < nb.length; i++) { count(); const e = nb[i], nd = d + e.w; if (nd < dist[e.to]) { dist[e.to] = nd; push(nd, e.to); } }
      }
      free(V);
      return dist;
    }
  },

  "topological-sort": {
    name: "Topological sort (Kahn)", category: "Graphs",
    expected: "O(V + E)", expectedKey: "n", spaceExpected: "O(V)", spaceKey: "n",
    mutates: false, distAware: true, dists: ["sparse", "dense"], maxRepeats: 3, cells: (n, dist) => (dist === "dense" ? n * n / 2 : 10 * n),
    note: "Orders tasks so that every dependency comes first, by repeatedly taking one with nothing left to wait for. Touches each vertex and edge once: O(V) on a sparse graph, O(V²) on a dense one.",
    sizes: [200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeDag(n, dist === "dense" ? "dense" : "sparse", rng); },
    run(input, { count, alloc, free }) {
      const V = input.V, adj = input.adj, waiting = new Array(V).fill(0), order = []; alloc(2 * V);
      for (let u = 0; u < V; u++) for (const v of adj[u]) { count(); waiting[v]++; }
      for (let u = 0; u < V; u++) if (waiting[u] === 0) order.push(u);
      for (let head = 0; head < order.length; head++) {
        for (const v of adj[order[head]]) { count(); if (--waiting[v] === 0) order.push(v); }
      }
      free(2 * V);
      return order;
    }
  },

  "floyd-warshall": {
    name: "Floyd–Warshall (all shortest paths)", category: "Graphs",
    expected: "O(V³)", expectedKey: "n3", spaceExpected: "O(V²)", spaceKey: "n2",
    mutates: false, distAware: false, cells: (n) => n * n + 24 * n,
    note: "Shortest path between every pair of vertices: for each possible stop-over k, try routing every pair through it. Exactly V³ checks, however few edges there are.",
    sizes: [16, 24, 32, 48, 64, 96, 128],
    gen(n, dist, rng) { return makeGraph(n, { density: "sparse", weighted: true }, rng); },
    run(input, { count, alloc, free }) {
      const V = input.V, d = Array.from({ length: V }, (_, i) => { const row = new Array(V).fill(Infinity); row[i] = 0; return row; }); alloc(V * V);
      for (let u = 0; u < V; u++) for (const e of input.adj[u]) if (e.w < d[u][e.to]) d[u][e.to] = e.w;
      for (let k = 0; k < V; k++) for (let i = 0; i < V; i++) for (let j = 0; j < V; j++) { count(); if (d[i][k] + d[k][j] < d[i][j]) d[i][j] = d[i][k] + d[k][j]; }
      free(V * V);
      return d;
    }
  },

  "union-find": {
    name: "Union–find (connected groups)", category: "Graphs",
    expected: "O(n·α(n)) ≈ O(n)", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false, cells: (n) => 6 * n,
    note: "Merges n random pairs into groups, flattening the tree as it goes. The cost per merge is the inverse Ackermann function α(n), which is below 5 for any n that fits in the universe: linear in practice.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000],
    gen(n, dist, rng) { return { n, pairs: Array.from({ length: n }, () => [rngInt(rng, n), rngInt(rng, n)]) }; },
    run(input, { count, alloc, free }) {
      const parent = Array.from({ length: input.n }, (_, i) => i), size = new Array(input.n).fill(1); alloc(2 * input.n); let groups = input.n;
      function find(x) { while (true) { count(); if (parent[x] === x) return x; parent[x] = parent[parent[x]]; x = parent[x]; } }
      for (const [a, b] of input.pairs) {
        let x = find(a), y = find(b); if (x === y) continue;
        if (size[x] < size[y]) { const t = x; x = y; y = t; }
        parent[y] = x; size[x] += size[y]; groups--;
      }
      free(2 * input.n);
      return groups;
    }
  }
};
