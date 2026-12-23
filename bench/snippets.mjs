// Ordinary JavaScript, exactly as someone would paste it: no count() calls, assorted styles, hidden
// costs in library methods. Each has a growth class you can check by hand.
const nums = "(n) => Array.from({ length: n }, () => Math.floor(Math.random() * n * 4))";
const sorted = "(n) => Array.from({ length: n }, (_, i) => i * 2)";
const text = "(n) => Array.from({ length: n }, () => 'abcdefgh'[Math.floor(Math.random() * 8)]).join('')";
const self = "(n) => n";
const S = [200, 400, 800, 1600, 3200], BIG = [1000, 2000, 4000, 8000, 16000, 32000], TINY = [8, 10, 12, 14, 16, 18], CUBE = [16, 24, 36, 54, 80, 120];
export const SNIPPETS = [
  ["max with for…of", "n", BIG, nums, "(a) => { let m = -Infinity; for (const x of a) if (x > m) m = x; return m; }"],
  ["sum with reduce", "n", BIG, nums, "(a) => a.reduce((s, x) => s + x, 0)"],
  ["map / filter / length chain", "n", BIG, nums, "a => a.map(x => x * 2).filter(x => x % 3 === 0).length"],
  ["while two-pointer reverse", "n", BIG, nums, "function rev(a) {\n  let i = 0, j = a.length - 1\n  while (i < j) {\n    [a[i], a[j]] = [a[j], a[i]]\n    i++; j--\n  }\n  return a\n}"],
  ["duplicates with a Set", "n", BIG, nums, "(a) => new Set(a).size !== a.length"],
  ["character counts in an object", "n", BIG, text, "(s) => { const f = {}; for (const c of s) f[c] = (f[c] || 0) + 1; return Object.keys(f).length; }"],
  ["first element", "1", BIG, nums, "(a) => a[0]"],
  ["gauss formula", "1", BIG, self, "n => n * (n + 1) / 2"],
  ["binary search, iterative", "logn", [1000, 4000, 16000, 64000, 256000], sorted, "(a) => { let lo = 0, hi = a.length - 1; const t = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] === t) return m; if (a[m] < t) lo = m + 1; else hi = m - 1; } return -1; }"],
  ["binary search, recursive", "logn", [1000, 4000, 16000, 64000, 256000], sorted, "function find(a) { const go = (lo, hi) => lo > hi ? -1 : ((m) => a[m] === -1 ? m : a[m] < -1 ? go(m + 1, hi) : go(lo, m - 1))((lo + hi) >> 1); return go(0, a.length - 1); }"],
  ["fast power", "logn", [1000, 4000, 16000, 64000, 256000, 1024000], self, "function pow(n) { let r = 1, b = 3; while (n > 0) { if (n & 1) r = r * b % 1000007; b = b * b % 1000007; n >>= 1; } return r; }"],
  ["is prime by trial division", "sqrtn", [10007, 40009, 160001, 640007, 2560021, 10240033], self, "(n) => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; }"],
  ["two-sum, nested loops", "n2", S, nums, "function twoSum(a) {\n  for (let i = 0; i < a.length; i++)\n    for (let j = i + 1; j < a.length; j++)\n      if (a[i] + a[j] === -1) return [i, j];\n  return null;\n}"],
  ["two-sum, Map", "n", BIG, nums, "var twoSum = function(a) {\n  const seen = new Map();\n  for (let i = 0; i < a.length; i++) {\n    if (seen.has(-1 - a[i])) return [seen.get(-1 - a[i]), i];\n    seen.set(a[i], i);\n  }\n};"],
  ["duplicates with includes in a loop", "n2", S, sorted, "(a) => { const out = []; for (const x of a) if (!out.includes(x)) out.push(x); return out.length; }"],
  ["indexOf inside filter", "n2", S, sorted, "a => a.filter((x, i) => a.indexOf(x) === i).length"],
  ["queue with shift()", "n2", S, nums, "(a) => { let s = 0; while (a.length) s += a.shift(); return s; }"],
  ["copying with spread in a loop", "n2", S, nums, "(a) => { let out = []; for (const x of a) out = [...out, x]; return out; }"],
  ["slice in recursion (sum)", "n2", [100, 200, 400, 800, 1600], nums, "function sum(a) { return a.length === 0 ? 0 : a[0] + sum(a.slice(1)); }"],
  ["built-in sort, no comparator", "nlogn", BIG, nums, "(a) => a.sort()"],
  ["built-in sort, comparator", "nlogn", BIG, nums, "(a) => [...a].sort((x, y) => x - y)"],
  ["merge sort, functional", "nlogn", BIG, nums, "const mergeSort = (a) => {\n  if (a.length < 2) return a\n  const mid = a.length >> 1\n  const l = mergeSort(a.slice(0, mid)), r = mergeSort(a.slice(mid))\n  const out = []\n  let i = 0, j = 0\n  while (i < l.length && j < r.length) out.push(l[i] <= r[j] ? l[i++] : r[j++])\n  return out.concat(l.slice(i), r.slice(j))\n}"],
  ["quicksort with filter", "nlogn", BIG, nums, "function qs(a) { if (a.length < 2) return a; const p = a[a.length >> 1]; return [...qs(a.filter(x => x < p)), ...a.filter(x => x === p), ...qs(a.filter(x => x > p))]; }"],
  ["bubble sort, do…while", "n2", S, nums, "function bubble(a) { let swapped; do { swapped = false; for (let i = 1; i < a.length; i++) { if (a[i - 1] > a[i]) { const t = a[i]; a[i] = a[i - 1]; a[i - 1] = t; swapped = true; } } } while (swapped); return a; }"],
  ["helpers, last one runs", "nlogn", BIG, nums, "function cmp(x, y) { return x - y }\nfunction uniqueSorted(a) {\n  const s = a.slice().sort(cmp)\n  return s.filter((x, i) => i === 0 || x !== s[i - 1])\n}"],
  ["fibonacci, naive", "bn", [10, 12, 14, 16, 18, 20, 22], self, "const fib = n => n < 2 ? n : fib(n - 1) + fib(n - 2)"],
  ["fibonacci, memo object", "n", [100, 200, 400, 800, 1600], self, "(n) => { const memo = {}; const f = (k) => k < 2 ? k : k in memo ? memo[k] : (memo[k] = f(k - 1) + f(k - 2)); return f(n); }"],
  ["all subsets, bitmask", "n2n", [6, 8, 10, 12, 14, 16], self, "(n) => { let c = 0; for (let m = 0; m < 1 << n; m++) for (let i = 0; i < n; i++) if (m >> i & 1) c++; return c; }"],
  ["all subsets, recursion", "2n", TINY, self, "(n) => { const go = (i) => { if (i === n) return 1; return go(i + 1) + go(i + 1); }; return go(0); }"],
  ["permutations", "fact", [3, 4, 5, 6, 7, 8, 9], self, "(n) => { const used = new Array(n).fill(false); let c = 0; (function go(k) { if (k === n) { c++; return; } for (let i = 0; i < n; i++) { if (used[i]) continue; used[i] = true; go(k + 1); used[i] = false; } })(0); return c; }"],
  ["matrix multiply, map style", "n3", CUBE, "(n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i ^ j))", "(m) => m.map(row => m[0].map((_, j) => row.reduce((s, x, k) => s + x * m[k][j], 0)))"],
  ["three nested loops", "n3", CUBE, self, "(n) => { let c = 0; for (let i = 0; i < n; i++) for (let j = i; j < n; j++) for (let k = j; k < n; k++) c++; return c; }"],
  ["sieve of Eratosthenes", "nloglogn", BIG, self, "(n) => { const p = new Uint8Array(n + 1).fill(1); for (let i = 2; i * i <= n; i++) if (p[i]) for (let j = i * i; j <= n; j += i) p[j] = 0; let c = 0; for (let i = 2; i <= n; i++) c += p[i]; return c; }"],
  ["doubling inner loop", "nlogn", BIG, self, "(n) => { let c = 0; for (let i = 0; i < n; i++) for (let j = 1; j < n; j *= 2) c++; return c; }"],
  ["halving outer loop (sums to 2n)", "n", BIG, self, "(n) => { let c = 0; for (let i = n; i > 0; i >>= 1) for (let j = 0; j < i; j++) c++; return c; }"],
  ["palindrome with split/reverse/join", "n", BIG, text, "s => s.split('').reverse().join('') === s"],
  ["longest common subsequence", "n2", S, "(n) => ({ args: [Array.from({ length: n }, () => Math.floor(Math.random() * 4)), Array.from({ length: n }, () => Math.floor(Math.random() * 4))] })", "function lcs(a, b) {\n  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));\n  for (let i = 1; i <= a.length; i++)\n    for (let j = 1; j <= b.length; j++)\n      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);\n  return dp[a.length][b.length];\n}"],
  ["class with a method", "n", BIG, nums, "(a) => { class Acc { constructor() { this.t = 0; } add(x) { this.t += x; return this; } } const acc = new Acc(); for (let i = 0; i < a.length; i += 1) acc.add(a[i]); return acc.t; }"],
  ["regex, template, comment soup", "n", BIG, nums, "(a) => {\n  // for (;;) {} while (true)\n  const re = /for\\s*\\(.*\\)/g, label = `while(${a.length}) { x }`; /* do { } while */\n  let k = 0; for (const x of a) { if (x / 2 > 1 / 3) k++ }\n  return label + re.source + k;\n}"],
  ["generator function", "n", BIG, nums, "(a) => { function* evens(xs) { for (const x of xs) if (x % 2 === 0) yield x; } let s = 0; for (const e of evens(a)) s += e; return s; }"]
].map(([name, want, sizes, gen, src]) => ({ name, want, sizes, gen, src }));
export const SHAPE = { bn: 1.618 };
