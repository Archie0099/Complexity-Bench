// The candidate complexity models. Each is y = c · f(n); we fit in log space where the residual
// r = ln(y) − ln(f(n)) should be constant (= ln c) if the model is right. v1 shipped 7 keys;
// v2 adds O(log log n) so interpolation search can be named correctly. kp = number of free
// parameters (named models have only c -> 1; the free power-law cross-check has 2).

export const LABELS = {
  "1": "O(1)",
  "loglogn": "O(log log n)",
  "logn": "O(log n)",
  "n": "O(n)",
  "nlogn": "O(n log n)",
  "n2": "O(n²)",
  "n3": "O(n³)",
  "2n": "O(2ⁿ)"
};

export const MODELS = [
  { key: "1",       kp: 1, logBasis: () => 0 },
  { key: "loglogn", kp: 1, logBasis: (n) => Math.log(Math.log2(Math.log2(Math.max(4, n)))) },
  { key: "logn",    kp: 1, logBasis: (n) => Math.log(Math.log2(Math.max(2, n))) },
  { key: "n",       kp: 1, logBasis: (n) => Math.log(n) },
  { key: "nlogn",   kp: 1, logBasis: (n) => Math.log(n) + Math.log(Math.log2(Math.max(2, n))) },
  { key: "n2",      kp: 1, logBasis: (n) => 2 * Math.log(n) },
  { key: "n3",      kp: 1, logBasis: (n) => 3 * Math.log(n) },
  { key: "2n",      kp: 1, logBasis: (n) => n * Math.LN2 }
];

export const MODEL_KEYS = MODELS.map((m) => m.key);   // in ascending growth order

// Adjacency: which classes count as "next door" for close-to-expected messaging.
export const ADJ = {
  "1": ["loglogn"],
  "loglogn": ["1", "logn"],
  "logn": ["loglogn", "n"],
  "n": ["logn", "nlogn"],
  "nlogn": ["n", "n2"],
  "n2": ["nlogn", "n3"],
  "n3": ["n2", "2n"],
  "2n": ["n3"]
};

export function modelByKey(k) {
  for (let i = 0; i < MODELS.length; i++) if (MODELS[i].key === k) return MODELS[i];
  return null;
}
