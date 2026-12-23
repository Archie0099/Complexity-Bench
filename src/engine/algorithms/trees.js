import { makeArray } from "../generators.js";

export const trees = {
  "bst-insert": {
    name: "Binary search tree (build)", category: "Trees",
    expected: "O(n log n)", expectedKey: "nlogn", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: true, sizeCap: 6400,
    note: "Inserts n items into a plain binary search tree. Random order gives a bushy tree (n log n); sorted order gives one long chain, and every insert walks all of it (n²). This is why balanced trees exist.",
    sizes: [100, 200, 400, 800, 1600, 3200],
    gen(n, dist, rng) { return makeArray(n, dist, rng); },
    run(input, { count, alloc, free }) {
      let root = null, size = 0;
      for (const value of input) {
        const node = { value, left: null, right: null }; alloc(1); size++;
        if (root === null) { root = node; continue; }
        let at = root;
        while (true) {
          count();
          if (value < at.value) { if (at.left === null) { at.left = node; break; } at = at.left; }
          else { if (at.right === null) { at.right = node; break; } at = at.right; }
        }
      }
      const inOrder = [], stack = [];                    // read it back sorted, without recursion (chains get deep)
      for (let at = root; at !== null || stack.length > 0;) {
        while (at !== null) { stack.push(at); at = at.left; }
        at = stack.pop(); inOrder.push(at.value); at = at.right;
      }
      free(size);
      return inOrder;
    }
  }
};
