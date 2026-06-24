import { makeGraph } from "../generators.js";

// Graph traversals (size axis = number of vertices V). For BFS/DFS the input-shape control
// switches graph DENSITY: a sparse graph (E ~ V) reads as O(V); a dense graph (E ~ V²) bends
// toward O(V²) - the same code, two complexity classes, decided by the data. Dijkstra is kept
// sparse so its (V+E)·log V cost reads cleanly as O(n log n).

export const graphs = {
  "bfs": {
    name: "Breadth-first search", category: "Graphs",
    expected: "O(V + E)", expectedKey: "n", spaceExpected: "O(V)", spaceKey: "n",
    mutates: false, distAware: true, dists: ["sparse", "dense"],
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
    mutates: false, distAware: true, dists: ["sparse", "dense"],
    note: "Explores as deep as possible first, using an explicit stack. O(V) on a sparse graph; bends to O(V²) on a dense one.",
    sizes: [200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeGraph(n, { density: dist === "dense" ? "dense" : "sparse" }, rng); },
    run(input, { count, alloc, free }) {
      const V = input.V, adj = input.adj;
      const visited = new Array(V).fill(false); alloc(V);
      visited[0] = true;                         // guard at PUSH time so each vertex enters the stack once
      const stack = [0]; alloc(1);
      while (stack.length) {
        const u = stack.pop(); free(1);
        const nb = adj[u];
        for (let i = 0; i < nb.length; i++) { count(); const v = nb[i]; if (!visited[v]) { visited[v] = true; stack.push(v); alloc(1); } }
      }
      free(V);
      return 0;
    }
  },

  "dijkstra-binheap": {
    name: "Dijkstra (binary heap)", category: "Graphs",
    expected: "O((V+E) log V)", expectedKey: "nlogn", spaceExpected: "O(V)", spaceKey: "n",
    mutates: false, distAware: false,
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
  }
};
