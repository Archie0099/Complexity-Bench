import { makeMatrix } from "../generators.js";

export const matrices = {
  "matmul-naive": {
    name: "Matrix multiply (naive)", category: "Matrices",
    expected: "O(n³)", expectedKey: "n3", spaceExpected: "O(n²)", spaceKey: "n2",
    mutates: false, distAware: false, cells: (n) => 2 * n * n,
    note: "Triple-nested loop over two n×n matrices - exactly n³ multiply-adds and an n² result. (size axis = matrix dimension n).",
    sizes: [16, 32, 48, 64, 96, 128, 160],
    gen(n, dist, rng) { return makeMatrix(n, rng); },
    run(input, { count, alloc, free }) {
      const A = input.A, B = input.B, n = input.n;
      const C = new Array(n); alloc(n * n);
      for (let i = 0; i < n; i++) {
        C[i] = new Array(n).fill(0);
        for (let j = 0; j < n; j++) {
          let s = 0;
          for (let k = 0; k < n; k++) { count(); s += A[i][k] * B[k][j]; }
          C[i][j] = s;
        }
      }
      free(n * n);
      return C;
    }
  }
};
