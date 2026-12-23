import { rngInt } from "../rng.js";

export const hashing = {
  "hashset-lookup": {
    name: "Hash-set lookup", category: "Hashing",
    expected: "O(1) per op", expectedKey: "1", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false, cells: (n) => 5 * n,
    note: "Builds a Set of n items, then does a FIXED 2000 lookups. Cost per lookup stays flat as n grows - the signature of O(1).",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000],
    gen(n, dist, rng) {
      const set = new Set();
      for (let i = 0; i < n; i++) set.add(i);
      const queries = new Array(2000);
      for (let j = 0; j < 2000; j++) queries[j] = rngInt(rng, n * 2);
      return { set, queries };
    },
    run(input, { count }) {
      const s = input.set, q = input.queries; let hits = 0;
      for (let i = 0; i < q.length; i++) { count(); if (s.has(q[i])) hits++; }
      return hits;
    }
  },

  "hashset-build": {
    name: "Hash-set build", category: "Hashing",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false, cells: (n) => 5 * n,
    note: "Inserts n items into a Set - one amortised O(1) insert each, O(n) total time and space. The linear counterpart to the flat lookup.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000],
    gen(n, dist, rng) { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = rngInt(rng, n * 2); return a; },
    run(input, { count, alloc, free }) {
      const s = new Set();
      for (let i = 0; i < input.length; i++) { count(); s.add(input[i]); }
      alloc(s.size); free(s.size);     // balanced + deterministic: peak = distinct count, cur returns to 0
      return s.size;
    }
  }
};
