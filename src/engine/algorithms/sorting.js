import { makeArray } from "../generators.js";

// Comparison and non-comparison sorts. The input-shape control (dist) makes best/worst cases
// visible: insertion/bubble go O(n) on sorted input, first-pivot quicksort degrades to O(n²),
// while merge/heap stay O(n log n) regardless. Space classes contrast too (merge O(n) scratch
// vs heap O(1) in place).

export const sorting = {
  "bubble-sort": {
    name: "Bubble sort", category: "Sorting",
    expected: "O(n²)", expectedKey: "n2", spaceExpected: "O(1)", spaceKey: "1",
    mutates: true, distAware: true,
    note: "Swaps adjacent out-of-order pairs. The early-exit flag makes it O(n) on already-sorted input.",
    sizes: [100, 200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count }) {
      const a = input, n = a.length;
      for (let i = 0; i < n - 1; i++) {
        let swapped = false;
        for (let j = 0; j < n - 1 - i; j++) { count(); if (a[j] > a[j + 1]) { const t = a[j]; a[j] = a[j + 1]; a[j + 1] = t; swapped = true; } }
        if (!swapped) break;                 // already sorted -> stop early
      }
      return a;
    }
  },

  "insertion-sort": {
    name: "Insertion sort", category: "Sorting",
    expected: "O(n²)", expectedKey: "n2", spaceExpected: "O(1)", spaceKey: "1",
    mutates: true, distAware: true,
    note: "Grows a sorted prefix. O(n) on sorted input, O(n²) on reversed - a textbook best/worst gap.",
    sizes: [100, 200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count }) {
      const a = input, n = a.length;
      for (let i = 1; i < n; i++) {
        const key = a[i]; let j = i - 1;
        while (j >= 0) { count(); if (a[j] > key) { a[j + 1] = a[j]; j--; } else break; }
        a[j + 1] = key;
      }
      return a;
    }
  },

  "selection-sort": {
    name: "Selection sort", category: "Sorting",
    expected: "O(n²)", expectedKey: "n2", spaceExpected: "O(1)", spaceKey: "1",
    mutates: true, distAware: true,
    note: "Repeatedly selects the minimum of the unsorted suffix. Input-insensitive - always exactly n(n-1)/2 comparisons.",
    sizes: [100, 200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count }) {
      const a = input, n = a.length;
      for (let i = 0; i < n - 1; i++) {
        let minI = i;
        for (let j = i + 1; j < n; j++) { count(); if (a[j] < a[minI]) minI = j; }
        if (minI !== i) { const t = a[i]; a[i] = a[minI]; a[minI] = t; }
      }
      return a;
    }
  },

  "merge-sort": {
    name: "Merge sort", category: "Sorting",
    expected: "O(n log n)", expectedKey: "nlogn", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: true,
    note: "Divide and conquer; merges sorted halves. n log n regardless of input, with O(n) scratch space.",
    sizes: [1000, 2000, 4000, 8000, 16000, 32000],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count, alloc, free }) {
      function ms(arr) {
        const n = arr.length;
        if (n <= 1) return arr;
        const mid = n >> 1, L = ms(arr.slice(0, mid)), R = ms(arr.slice(mid));
        const out = new Array(n); alloc(n);          // scratch for this merge
        let i = 0, j = 0, k = 0;
        while (i < L.length && j < R.length) { count(); out[k++] = (L[i] <= R[j]) ? L[i++] : R[j++]; }
        while (i < L.length) out[k++] = L[i++];
        while (j < R.length) out[k++] = R[j++];
        free(n);
        return out;
      }
      return ms(input);
    }
  },

  "quicksort": {
    name: "Quicksort (random pivot)", category: "Sorting",
    expected: "O(n log n)", expectedKey: "nlogn", spaceExpected: "O(log n)", spaceKey: "logn",
    mutates: true, distAware: true,
    note: "Partition around a RANDOM (seeded) pivot, then recurse. Randomisation keeps it ~n log n on any input.",
    sizes: [1000, 2000, 4000, 8000, 16000, 32000],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count, alloc, free, rng }) {
      const a = input;
      function qs(lo, hi) {
        if (lo >= hi) return;
        alloc(1);                                    // recursion frame (stack-depth proxy)
        const p = lo + Math.floor(rng() * (hi - lo + 1));
        let t = a[p]; a[p] = a[hi]; a[hi] = t;
        const piv = a[hi]; let store = lo;
        for (let i = lo; i < hi; i++) { count(); if (a[i] < piv) { const tm = a[i]; a[i] = a[store]; a[store] = tm; store++; } }
        t = a[store]; a[store] = a[hi]; a[hi] = t;
        qs(lo, store - 1); qs(store + 1, hi);
        free(1);
      }
      qs(0, a.length - 1);
      return a;
    }
  },

  "quicksort-firstpivot": {
    name: "Quicksort (first-element pivot)", category: "Sorting",
    expected: "O(n log n)", expectedKey: "nlogn", spaceExpected: "O(log n)", spaceKey: "logn",
    mutates: true, distAware: true, sizeCap: 3200,
    note: "Naive pivot = first element. Degenerates to O(n²) time and O(n) stack depth on sorted/reversed input.",
    sizes: [100, 200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count, alloc, free }) {
      const a = input;
      function qs(lo, hi) {
        if (lo >= hi) return;
        alloc(1);                                    // depth blows up to O(n) on sorted input
        const piv = a[lo]; let store = lo + 1;
        for (let i = lo + 1; i <= hi; i++) { count(); if (a[i] < piv) { const t = a[i]; a[i] = a[store]; a[store] = t; store++; } }
        const t2 = a[lo]; a[lo] = a[store - 1]; a[store - 1] = t2;
        qs(lo, store - 2); qs(store, hi);
        free(1);
      }
      qs(0, a.length - 1);
      return a;
    }
  },

  "heap-sort": {
    name: "Heap sort", category: "Sorting",
    expected: "O(n log n)", expectedKey: "nlogn", spaceExpected: "O(1)", spaceKey: "1",
    mutates: true, distAware: true,
    note: "Builds a max-heap in place, then repeatedly extracts the max. Input-insensitive n log n with O(1) space - the contrast to merge sort's O(n) scratch.",
    sizes: [1000, 2000, 4000, 8000, 16000, 32000],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count }) {
      const a = input, n = a.length;
      function siftDown(start, end) {
        let root = start;
        while (true) {
          let child = 2 * root + 1;
          if (child > end) break;
          count();
          if (child + 1 <= end && a[child] < a[child + 1]) child++;
          if (a[root] < a[child]) { const t = a[root]; a[root] = a[child]; a[child] = t; root = child; }
          else break;
        }
      }
      for (let i = (n >> 1) - 1; i >= 0; i--) siftDown(i, n - 1);
      for (let end = n - 1; end > 0; end--) { const t = a[0]; a[0] = a[end]; a[end] = t; siftDown(0, end - 1); }
      return a;
    }
  },

  "counting-sort": {
    name: "Counting sort", category: "Sorting",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: true,
    note: "Non-comparison sort: tally each value, then emit in order. O(n + k) - beats the n log n comparison-sort 'limit' by changing the model.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count, alloc, free }) {
      const a = input, n = a.length;
      let max = 0;
      for (let i = 0; i < n; i++) { count(); if (a[i] > max) max = a[i]; }
      const k = max + 1, cnt = new Array(k).fill(0); alloc(k);
      for (let i = 0; i < n; i++) { count(); cnt[a[i]]++; }
      const out = new Array(n); alloc(n);
      let idx = 0;
      for (let v = 0; v < k; v++) { while (cnt[v]-- > 0) { count(); out[idx++] = v; } }
      free(k); free(n);
      return out;
    }
  },

  "radix-sort": {
    name: "Radix sort (LSD, base 256)", category: "Sorting",
    expected: "O(n)", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: true,
    note: "Sorts by one byte at a time, least significant first: four counting passes over 32-bit integers, whatever n is. Linear, because it never compares two items.",
    sizes: [2000, 4000, 8000, 16000, 32000, 64000, 128000],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count, alloc, free }) {
      const n = input.length; let from = input.slice(), to = new Array(n); alloc(2 * n + 256);
      for (let shift = 0; shift < 32; shift += 8) {
        const start = new Array(257).fill(0);
        for (let i = 0; i < n; i++) { count(); start[((from[i] >>> shift) & 255) + 1]++; }
        for (let b = 0; b < 256; b++) start[b + 1] += start[b];
        for (let i = 0; i < n; i++) { count(); to[start[(from[i] >>> shift) & 255]++] = from[i]; }
        const t = from; from = to; to = t;
      }
      free(2 * n + 256);
      return from;
    }
  }
};
