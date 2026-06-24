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
    note: "Guesses the target's position from its value on uniform data - about log log n probes. A deliberately near-logarithmic case that stress-tests the model selector.",
    sizes: [4000, 16000, 64000, 256000, 1024000, 4096000],
    gen(n, dist, rng) {
      const arr = makeArray(n, "random", rng).sort((x, y) => x - y); // uniform-random, sorted
      return { arr, target: arr[rngInt(rng, n)] };                   // a value that is present
    },
    run(input, { count }) {
      const a = input.arr, t = input.target; let lo = 0, hi = a.length - 1;
      while (lo <= hi && t >= a[lo] && t <= a[hi]) {
        count();
        if (a[hi] === a[lo]) { return a[lo] === t ? lo : -1; }
        const pos = lo + Math.floor(((t - a[lo]) * (hi - lo)) / (a[hi] - a[lo]));
        if (a[pos] === t) return pos;
        else if (a[pos] < t) lo = pos + 1;
        else hi = pos - 1;
      }
      return -1;
    }
  }
};
