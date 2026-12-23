// Amortized-cost demos (size axis = number of operations performed). These mark themselves
// amortized:true so the analysis layer shows BOTH the total-cost curve and the per-operation
// curve (total ÷ n). The headline pair: a doubling dynamic array (total O(n) -> flat O(1) per
// push) against a naive +1-growth array (total O(n²)) makes the amortized win legible.

export const amortized = {
  "dynamic-array-push": {
    name: "Dynamic array push (doubling)", category: "Amortized",
    expected: "O(1) amortized", expectedKey: "n", spaceExpected: "O(n)", spaceKey: "n",
    mutates: true, distAware: false, amortized: true,
    note: "Pushes n items; capacity doubles when full. Each doubling copies everything, but doublings are rare - total work is O(n), so the per-push cost is a flat O(1).",
    sizes: [10000, 20000, 40000, 80000, 160000, 320000, 640000],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc, free }) {
      const n = input;
      let cap = 1, size = 0, arr = new Array(cap); alloc(cap);
      for (let i = 0; i < n; i++) {
        if (size === cap) {
          const oldCap = cap; cap = cap * 2;
          const na = new Array(cap); alloc(cap);
          for (let j = 0; j < size; j++) { count(); na[j] = arr[j]; }   // copy on growth
          arr = na; free(oldCap);
        }
        arr[size++] = i; count();                                       // the push itself
      }
      return size;
    }
  },

  "dynamic-array-push-naive": {
    name: "Dynamic array push (+1 growth)", category: "Amortized",
    expected: "O(n) amortized", expectedKey: "n2", spaceExpected: "O(n)", spaceKey: "n",
    mutates: true, distAware: false, amortized: true,
    note: "Same pushes, but capacity grows by ONE each time it fills - so every push recopies the whole array. Total work is O(n²): the foil that makes doubling's O(1) obvious.",
    sizes: [250, 500, 1000, 2000, 4000, 8000],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc, free }) {
      const n = input;
      let cap = 0, size = 0, arr = new Array(0);
      for (let i = 0; i < n; i++) {
        if (size === cap) {
          const oldCap = cap; cap = cap + 1;
          const na = new Array(cap); alloc(cap);
          for (let j = 0; j < size; j++) { count(); na[j] = arr[j]; }   // copies EVERY push
          arr = na; free(oldCap);
        }
        arr[size++] = i; count();
      }
      return size;
    }
  },

  "binary-counter-increment": {
    name: "Binary counter increment", category: "Amortized",
    expected: "O(1) amortized", expectedKey: "n", spaceExpected: "O(log n)", spaceKey: "logn",
    mutates: true, distAware: false, amortized: true,
    note: "Increments a binary counter n times. A single increment can flip O(log n) bits, but the total flips over n increments stay under 2n - so each increment is O(1) amortized.",
    sizes: [10000, 20000, 40000, 80000, 160000, 320000, 640000],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc }) {
      const n = input, bits = []; let nb = 0;
      for (let i = 0; i < n; i++) {
        let j = 0;
        while (j < nb && bits[j] === 1) { bits[j] = 0; count(); j++; }    // carry: flip 1s to 0
        if (j === nb) { bits[nb] = 1; nb++; alloc(1); count(); }          // grow by one bit
        else { bits[j] = 1; count(); }                                    // set the stopping 0 to 1
      }
      return nb;
    }
  }
};
