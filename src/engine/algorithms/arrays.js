import { makeArray } from "../generators.js";
import { rngInt } from "../rng.js";

// Each entry: a descriptor with gen(n, dist, rng) -> input and run(input, ctx) -> result,
// where ctx = { count, alloc, free, rng }. run() calls count() on every key operation and
// alloc()/free() to track auxiliary space; that instrumentation is what makes growth measurable.

export const arrays = {
  "array-sum": {
    name: "Array sum", category: "Arrays",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false,
    note: "Adds every element once - the cleanest linear baseline.",
    sizes: [10000, 20000, 40000, 80000, 160000, 320000, 640000],
    gen(n, dist, rng) { return makeArray(n, "random", rng); },
    run(input, { count }) {
      let s = 0;
      for (let i = 0; i < input.length; i++) { count(); s += input[i]; }
      return s;
    }
  },

  "pairsum-nested": {
    name: "Pair-sum (nested loops)", category: "Arrays",
    expected: "O(n²)", expectedKey: "n2", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false,
    note: "Counts pairs hitting a target with two nested loops - about n²/2 iterations.",
    sizes: [200, 400, 800, 1600, 3200, 6400],
    gen(n, dist, rng) { return { arr: makeArray(n, "random", rng), target: n }; },
    run(input, { count }) {
      const a = input.arr, t = input.target; let c = 0;
      for (let i = 0; i < a.length; i++)
        for (let j = i + 1; j < a.length; j++) { count(); if (a[i] + a[j] === t) c++; }
      return c;
    }
  },

  "pairsum-hash": {
    name: "Pair-sum (hash set)", category: "Arrays",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false,
    note: "Same problem in one pass with a Set of seen values - trades O(n) memory for O(n) time.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000],
    gen(n, dist, rng) { return { arr: makeArray(n, "random", rng), target: n }; },
    run(input, { count, alloc, free }) {
      const a = input.arr, t = input.target, seen = new Set(); let c = 0;
      for (let i = 0; i < a.length; i++) {
        count();
        if (seen.has(t - a[i])) c++;
        seen.add(a[i]); alloc(1);
      }
      free(a.length);
      return c;
    }
  },

  "reverse-array": {
    name: "Reverse array (in place)", category: "Arrays",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(1)", spaceKey: "1",
    mutates: true, distAware: false,
    note: "Two-pointer swap inward from both ends - a clean in-place O(n) mutation.",
    sizes: [10000, 20000, 40000, 80000, 160000, 320000, 640000],
    gen(n, dist, rng) { return makeArray(n, "random", rng); },
    run(input, { count }) {
      const a = input; let i = 0, j = a.length - 1;
      while (i < j) { count(); const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
      return a;
    }
  },

  "prefix-sum-query": {
    name: "Prefix-sum range queries", category: "Arrays",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false,
    note: "Build a prefix-sum array once (O(n)), then answer a FIXED 2000 range queries in O(1) each - the linear build dominates as n grows.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000],
    gen(n, dist, rng) {
      const arr = makeArray(n, "random", rng);
      const queries = new Array(2000);
      for (let i = 0; i < 2000; i++) {
        const lo = rngInt(rng, n), hi = rngInt(rng, n);
        queries[i] = lo <= hi ? [lo, hi] : [hi, lo];
      }
      return { arr, queries };
    },
    run(input, { count, alloc, free }) {
      const a = input.arr, n = a.length;
      const pre = new Array(n + 1); alloc(n + 1); pre[0] = 0;
      for (let i = 0; i < n; i++) { count(); pre[i + 1] = pre[i] + a[i]; }   // O(n) build
      let s = 0; const q = input.queries;
      for (let i = 0; i < q.length; i++) s += pre[q[i][1] + 1] - pre[q[i][0]]; // fixed 2000 O(1) queries
      free(n + 1);
      return s;
    }
  }
};
