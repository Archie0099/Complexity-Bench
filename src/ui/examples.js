// Starting points for "Your code": ordinary functions, no counting calls. Each pairs with an input maker.
export const INPUTS = [
  { id: "numbers", label: "n random numbers", src: "(n) => Array.from({ length: n }, () => Math.floor(Math.random() * n * 4))" },
  { id: "sorted", label: "n numbers, already sorted", src: "(n) => Array.from({ length: n }, (_, i) => i * 2)" },
  { id: "n", label: "just the number n", src: "(n) => n" },
  { id: "text", label: "random text, n letters", src: "(n) => Array.from({ length: n }, () => \"abcdefgh\"[Math.floor(Math.random() * 8)]).join(\"\")" },
  { id: "grid", label: "an n × n grid of numbers", src: "(n) => Array.from({ length: n }, () => Array.from({ length: n }, () => Math.floor(Math.random() * 10)))" },
  { id: "two", label: "two lists of n numbers (two arguments)", src: "(n) => {\n  const list = () => Array.from({ length: n }, () => Math.floor(Math.random() * n));\n  return { args: [list(), list()] };\n}" }
];
const DOUBLING = [100, 200, 400, 800, 1600, 3200], LARGE = [1000, 2000, 4000, 8000, 16000, 32000];
export const EXAMPLES = [
  { id: "twosum", label: "Two-sum with nested loops", input: "numbers", sizes: DOUBLING, src: "function twoSum(nums) {\n  const target = -1;            // never found: worst case\n  for (let i = 0; i < nums.length; i++) {\n    for (let j = i + 1; j < nums.length; j++) {\n      if (nums[i] + nums[j] === target) return [i, j];\n    }\n  }\n  return null;\n}" },
  { id: "twosum-map", label: "Two-sum with a Map", input: "numbers", sizes: LARGE, src: "function twoSum(nums) {\n  const target = -1, seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    if (seen.has(target - nums[i])) return [seen.get(target - nums[i]), i];\n    seen.set(nums[i], i);\n  }\n  return null;\n}" },
  { id: "includes", label: "The hidden loop: includes() inside a loop", input: "sorted", sizes: DOUBLING, src: "// Looks like one loop. It isn't: includes() scans the whole list.\nfunction unique(items) {\n  const out = [];\n  for (const x of items) {\n    if (!out.includes(x)) out.push(x);\n  }\n  return out;\n}" },
  { id: "sort", label: "JavaScript's built-in sort", input: "numbers", sizes: LARGE, src: "(list) => list.sort((a, b) => a - b)" },
  { id: "merge", label: "Merge sort", input: "numbers", sizes: LARGE, src: "function mergeSort(a) {\n  if (a.length < 2) return a;\n  const mid = a.length >> 1;\n  const left = mergeSort(a.slice(0, mid)), right = mergeSort(a.slice(mid));\n  const out = [];\n  let i = 0, j = 0;\n  while (i < left.length && j < right.length) {\n    out.push(left[i] <= right[j] ? left[i++] : right[j++]);\n  }\n  return out.concat(left.slice(i), right.slice(j));\n}" },
  { id: "fib", label: "Naive recursive Fibonacci", input: "n", sizes: [10, 12, 14, 16, 18, 20, 22, 24], src: "const fib = (n) => n < 2 ? n : fib(n - 1) + fib(n - 2)" },
  { id: "prime", label: "Is it prime? (trial division)", input: "n", sizes: [10007, 40009, 160001, 640007, 2560021], src: "function isPrime(n) {\n  for (let d = 2; d * d <= n; d++) {\n    if (n % d === 0) return false;\n  }\n  return true;\n}" },
  { id: "common", label: "Common items of two lists", input: "two", sizes: DOUBLING, src: "function common(a, b) {\n  return a.filter((x) => b.includes(x));\n}" }
];
export const RACES = [
  { id: "sorts", label: "Sorting: the classics", ids: ["bubble-sort", "insertion-sort", "merge-sort", "quicksort", "heap-sort"] },
  { id: "noncompare", label: "Can you beat n log n?", ids: ["merge-sort", "counting-sort", "radix-sort"] },
  { id: "search", label: "Searching", ids: ["linear-search", "binary-search"] },
  { id: "fib", label: "Fibonacci: naive vs memoised", ids: ["fib-naive", "fib-memo"] },
  { id: "pairs", label: "Pair-sum: loops vs hash set", ids: ["pairsum-nested", "pairsum-hash"] },
  { id: "median", label: "Median: sort it all, or quickselect", ids: ["quicksort", "quickselect"] },
  { id: "explode", label: "Exponential and worse", ids: ["subset-sum-bruteforce", "subsets-bitmask", "permutations"] }
];
