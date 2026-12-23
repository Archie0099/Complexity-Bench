import { makeString } from "../generators.js";

// Substring search on a pathological input (text = "aaaa…", pattern = "aaa…b" with m ~ n/2).
// The naive scan re-checks far into every alignment before failing -> O(n²); KMP's failure
// table lets it never backtrack -> O(n). A clean naive-vs-KMP head-to-head. (size axis = text
// length n; the pattern grows with it, which is what makes the gap a complexity-class gap.)

export const strings = {
  "substring-naive": {
    name: "Substring search (naive)", category: "Strings",
    expected: "O(n·m) → O(n²)", expectedKey: "n2", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false,
    note: "Tries the pattern at every position, re-scanning on each mismatch. On the worst-case string it is O(n²).",
    sizes: [200, 400, 800, 1600, 3200, 6400],
    gen(n, dist, rng) { return makeString(n, {}, rng); },
    run(input, { count }) {
      const t = input.text, p = input.pattern, n = t.length, m = p.length;
      for (let i = 0; i + m <= n; i++) {
        let j = 0;
        while (j < m) { count(); if (t[i + j] !== p[j]) break; j++; }
        if (j === m) return i;
      }
      return -1;
    }
  },

  "kmp-search": {
    name: "KMP substring search", category: "Strings",
    expected: "O(n + m) → O(n)", expectedKey: "n", spaceExpected: "O(m)", spaceKey: "n",
    mutates: false, distAware: false,
    note: "Precomputes a failure table so the text pointer never moves backward - O(n + m) even on the worst-case string that defeats the naive scan.",
    sizes: [200, 400, 800, 1600, 3200, 6400],
    gen(n, dist, rng) { return makeString(n, {}, rng); },
    run(input, { count, alloc, free }) {
      const t = input.text, p = input.pattern, n = t.length, m = p.length;
      const lps = new Array(m).fill(0); alloc(m);
      let len = 0, i = 1;
      while (i < m) {
        count();
        if (p[i] === p[len]) { lps[i++] = ++len; }
        else if (len > 0) { len = lps[len - 1]; }
        else { lps[i++] = 0; }
      }
      let q = 0;
      for (let k = 0; k < n; k++) {
        count();
        while (q > 0 && t[k] !== p[q]) { count(); q = lps[q - 1]; }
        if (t[k] === p[q]) q++;
        if (q === m) { free(m); return k - m + 1; }
      }
      free(m);
      return -1;
    }
  },

  "lcs-dp": {
    name: "Longest common subsequence", category: "Strings",
    expected: "O(n²)", expectedKey: "n2", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false,
    note: "Fills an n×n table comparing two random strings, keeping only two rows in memory: exactly n² cells of work, O(n) space. This is what a diff tool does.",
    sizes: [50, 100, 200, 400, 800, 1600],
    gen(n, dist, rng) { const word = () => Array.from({ length: n }, () => "abcd"[Math.floor(rng() * 4)]).join(""); return { a: word(), b: word() }; },
    run(input, { count, alloc, free }) {
      const a = input.a, b = input.b, m = b.length; let prev = new Array(m + 1).fill(0), row = new Array(m + 1).fill(0); alloc(2 * m + 2);
      for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= m; j++) { count(); row[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]); }
        const t = prev; prev = row; row = t;
      }
      free(2 * m + 2);
      return prev[m];
    }
  }
};
