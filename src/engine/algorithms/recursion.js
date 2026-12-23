import { rngInt } from "../rng.js";

// Recursion / exponential growth. Two clean exponentials (Hanoi gives exactly 2^n-1 moves,
// subset-sum brute force explores ~2^n branches) anchor the O(2^n) curve with more than one
// data series; memoisation collapses Fibonacci back to O(n). Sizes are capped because the work
// roughly doubles per step.

export const recursion = {
  "fib-naive": {
    name: "Fibonacci (naive recursion)", category: "Recursion",
    expected: "O(φⁿ) ≈ O(1.62ⁿ)", expectedKey: "bn", expectedShape: 1.618, spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false, sizeCap: 32,
    note: "fib(n) = fib(n-1) + fib(n-2) with no memo. Usually quoted as O(2ⁿ), but the calls really multiply by φ ≈ 1.618 per step, the golden ratio. (size axis = n itself).",
    sizes: [14, 16, 18, 20, 22, 24, 26, 28, 30],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc, free }) {
      function fib(k) {
        count(); alloc(1);                   // peak alloc = max recursion depth = n
        const r = (k < 2) ? k : fib(k - 1) + fib(k - 2);
        free(1);
        return r;
      }
      return fib(input);
    }
  },

  "fib-memo": {
    name: "Fibonacci (memoised / DP)", category: "Recursion",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false,
    note: "Bottom-up table; each value computed once. O(n) time, O(n) table. (Big values overflow - irrelevant to growth.)",
    sizes: [1000, 2000, 4000, 8000, 16000, 32000],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc, free }) {
      const n = input, dp = new Array(n + 1); alloc(n + 1);
      dp[0] = 0; if (n >= 1) dp[1] = 1;
      for (let i = 2; i <= n; i++) { count(); dp[i] = dp[i - 1] + dp[i - 2]; }
      free(n + 1);
      return dp[n];
    }
  },

  "hanoi": {
    name: "Towers of Hanoi", category: "Recursion",
    expected: "O(2ⁿ)", expectedKey: "2n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false, sizeCap: 24,
    note: "Moves n disks between pegs - exactly 2ⁿ-1 moves, a tighter exponential fit than Fibonacci's φⁿ. (size axis = disk count).",
    sizes: [8, 10, 12, 14, 16, 18, 20, 22],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc, free }) {
      function h(k, from, to, via) {
        if (k === 0) return;
        alloc(1);                            // recursion depth = number of disks
        h(k - 1, from, via, to);
        count();                             // one move
        h(k - 1, via, to, from);
        free(1);
      }
      h(input, 0, 2, 1);
      return true;
    }
  },

  "subset-sum-bruteforce": {
    name: "Subset-sum (brute force)", category: "Recursion",
    expected: "O(2ⁿ)", expectedKey: "2n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false, sizeCap: 24,
    note: "Tries every include/exclude choice for n items. Target is set just above the total sum, so it must explore all ~2ⁿ branches. (size axis = item count).",
    sizes: [8, 10, 12, 14, 16, 18, 20, 22],
    gen(n, dist, rng) {
      const arr = new Array(n); let s = 0;
      for (let i = 0; i < n; i++) { arr[i] = 1 + rngInt(rng, 50); s += arr[i]; }
      return { arr, target: s + 1 };          // unreachable -> full exploration (worst case)
    },
    run(input, { count, alloc, free }) {
      const a = input.arr, t = input.target, n = a.length;
      function rec(i, sum) {
        count(); alloc(1);
        let found = false;
        if (sum === t) found = true;
        else if (i < n) found = rec(i + 1, sum + a[i]) || rec(i + 1, sum);
        free(1);
        return found;
      }
      return rec(0, 0);
    }
  },

  "permutations": {
    name: "All permutations (Heap's algorithm)", category: "Recursion",
    expected: "O(n!)", expectedKey: "fact", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false, sizeCap: 10,
    note: "Visits every ordering of n items: exactly n! of them. 10 items take 3.6 million steps; 20 would take 2.4 quintillion. (size axis = item count).",
    sizes: [3, 4, 5, 6, 7, 8, 9],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc, free }) {
      const a = Array.from({ length: input }, (_, i) => i); let seen = 0, check = 0;
      function permute(k) {
        if (k <= 1) { count(); seen++; check += a[0] * seen % 7; return; }
        alloc(1);
        for (let i = 0; i < k; i++) {
          permute(k - 1);
          if (i < k - 1) { const j = k % 2 === 0 ? i : 0, t = a[j]; a[j] = a[k - 1]; a[k - 1] = t; }
        }
        free(1);
      }
      permute(input);
      return { seen, check };
    }
  },

  "subsets-bitmask": {
    name: "All subset sums (bitmask)", category: "Recursion",
    expected: "O(n·2ⁿ)", expectedKey: "n2n", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false, sizeCap: 20,
    note: "Walks all 2ⁿ bitmasks and adds up the chosen items by checking all n bits of each: n·2ⁿ steps, a factor n more than the recursive version. (size axis = item count).",
    sizes: [6, 8, 10, 12, 14, 16, 18],
    gen(n, dist, rng) { return Array.from({ length: n }, () => 1 + rngInt(rng, 50)); },
    run(input, { count }) {
      const n = input.length; let best = 0;
      for (let mask = 0; mask < 2 ** n; mask++) {
        let sum = 0;
        for (let i = 0; i < n; i++) { count(); if ((mask >> i) & 1) sum += input[i]; }
        if (sum > best) best = sum;
      }
      return best;
    }
  }
};
