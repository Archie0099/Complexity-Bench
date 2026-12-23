import { makeArray } from "../generators.js";
import { rngInt } from "../rng.js";

export const searching = {
  "linear-search": {
    name: "Linear search", category: "Searching",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false,
    note: "Scans until the target is found. The worst case (absent target) touches all n.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000],
    gen(n, dist, rng) { return { arr: makeArray(n, "sorted", rng), target: -1 }; }, // -1 absent -> worst case
    run(input, { count }) {
      const a = input.arr, t = input.target;
      for (let i = 0; i < a.length; i++) { count(); if (a[i] === t) return i; }
      return -1;
    }
  },

  "binary-search": {
    name: "Binary search", category: "Searching",
    expected: "O(log n)", expectedKey: "logn", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false,
    note: "Halves a sorted range each step - about log2(n) comparisons wherever the target sits.",
    sizes: [1000, 4000, 16000, 64000, 256000, 1024000],
    gen(n, dist, rng) { return { arr: makeArray(n, "sorted", rng), target: -1 }; },
    run(input, { count }) {
      const a = input.arr; let lo = 0, hi = a.length - 1;
      while (lo <= hi) {
        count();
        const mid = (lo + hi) >> 1;
        if (a[mid] === input.target) return mid;
        else if (a[mid] < input.target) lo = mid + 1;
        else hi = mid - 1;
      }
      return -1;
    }
  },

  "interpolation-search": {
    name: "Interpolation search", category: "Searching",
    expected: "O(log log n)", expectedKey: "loglogn", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false,
    note: "Guesses each target's position from its value, on evenly spread data. Counts a FIXED batch of 500 searches: about log log n probes each, so quadrupling n barely moves the total.",
    sizes: [1000, 4000, 16000, 64000, 256000, 1024000],
    gen(n, dist, rng) {
      const arr = new Array(n); let v = 0;                           // sorted, evenly spread, distinct
      for (let i = 0; i < n; i++) { v += 1 + rngInt(rng, 9); arr[i] = v; }
      const targets = new Array(500);
      for (let i = 0; i < 500; i++) targets[i] = arr[rngInt(rng, n)];  // values that are present
      return { arr, targets };
    },
    run(input, { count }) {
      const a = input.arr; let sum = 0;
      for (const t of input.targets) {
        let lo = 0, hi = a.length - 1, found = -1;
        while (lo <= hi && t >= a[lo] && t <= a[hi]) {
          count();
          const pos = a[hi] === a[lo] ? lo : lo + Math.floor(((t - a[lo]) * (hi - lo)) / (a[hi] - a[lo]));
          if (a[pos] === t) { found = pos; break; }
          if (a[pos] < t) lo = pos + 1; else hi = pos - 1;
        }
        sum += found;
      }
      return sum;
    }
  },

  "quickselect": {
    name: "Quickselect (find the median)", category: "Searching",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(1)", spaceKey: "1",
    mutates: true, distAware: true,
    note: "Quicksort's partition, but only the side holding the answer is kept: n + n/2 + n/4 + … ≈ linear on average. Finds the median without sorting.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count, rng }) {
      const a = input, k = a.length >> 1; let lo = 0, hi = a.length - 1;
      while (lo < hi) {
        const pivot = a[lo + Math.floor(rng() * (hi - lo + 1))]; let i = lo, j = hi;
        while (i <= j) {
          while (a[i] < pivot) { count(); i++; }
          while (a[j] > pivot) { count(); j--; }
          count();
          if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
        }
        if (k <= j) hi = j; else if (k >= i) lo = i; else break;
      }
      return a[k];
    }
  }
};
