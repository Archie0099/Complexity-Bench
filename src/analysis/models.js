// The growth classes the bench can name. Real cost is rarely a bare curve: it is a leading term plus
// smaller ones (n²/2 + 200n + 1000). So a class here is a LEADING term plus the lower-order terms that
// may ride along with it; fit.js fits the whole formula and names the class by its leading term.
//
//   log(n)   ln f(n), the leading term (logs keep 2ⁿ and n! finite)
//   lower    smaller terms allowed alongside, biggest first; "-" marks the ones that may be subtracted, as
//            in n(n-1)/2 = n²/2 - n/2 (allowing any term to go negative lets one class imitate another)
//   prior    how common the class is in practice (a rare class needs more evidence to be named)
//   order    ascending growth order, used to say which of two algorithms scales better

const LN2 = Math.LN2;
const lg = (n) => Math.log2(Math.max(2, n));
// ln n!, smooth between whole numbers (Stirling's series, shifted up to where it is accurate to 1e-10).
function lnFactorial(n) {
  let x = n + 1, shift = 0; while (x < 10) { shift += Math.log(x); x++; }
  return (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI) + 1 / (12 * x) - 1 / (360 * x ** 3) + 1 / (1260 * x ** 5) - shift;
}

export const MODELS = [
  { key: "1",       label: "O(1)",          order: 0,   prior: 1,    lower: [],                      log: () => 0 },
  { key: "loglogn", label: "O(log log n)",  order: 1,   prior: 0.02, lower: ["1"],                   log: (n) => Math.log(Math.log2(Math.max(2, lg(n)))) },
  { key: "logn",    label: "O(log n)",      order: 2,   prior: 1,    lower: ["-1"],                  log: (n) => Math.log(lg(n)) },
  { key: "sqrtn",   label: "O(√n)",         order: 3,   prior: 0.3,  lower: ["logn", "1"],           log: (n) => 0.5 * Math.log(n) },
  { key: "n",       label: "O(n)",          order: 4,   prior: 1,    lower: ["sqrtn", "logn", "-1"], log: (n) => Math.log(n) },
  { key: "nloglogn", label: "O(n log log n)", order: 4.5, prior: 0.05, lower: ["-n", "1"],          log: (n) => Math.log(n) + Math.log(Math.log2(Math.max(2, lg(n)))) },
  { key: "nlogn",   label: "O(n log n)",    order: 5,   prior: 1,    lower: ["-n", "1"],             log: (n) => Math.log(n) + Math.log(lg(n)) },
  { key: "nsqrtn",  label: "O(n√n)",        order: 6,   prior: 0.3,  lower: ["-n", "1"],             log: (n) => 1.5 * Math.log(n) },
  { key: "n2",      label: "O(n²)",         order: 7,   prior: 1,    lower: ["-nlogn", "-n", "1"],   log: (n) => 2 * Math.log(n) },
  { key: "n2logn",  label: "O(n² log n)",   order: 8,   prior: 0.3,  lower: ["-n2", "n"],            log: (n) => 2 * Math.log(n) + Math.log(lg(n)) },
  { key: "n3",      label: "O(n³)",         order: 9,   prior: 1,    lower: ["-n2", "n", "1"],       log: (n) => 3 * Math.log(n) },
  { key: "2n",      label: "O(2ⁿ)",         order: 20,  prior: 1,    lower: ["n2", "n", "-1"],       log: (n) => n * LN2 },
  { key: "n2n",     label: "O(n·2ⁿ)",       order: 21,  prior: 0.2,  lower: ["1"],                   log: (n) => Math.log(n) + n * LN2 },
  { key: "fact",    label: "O(n!)",         order: 30,  prior: 0.5,  lower: ["n", "1"],              log: lnFactorial }
];

// Two families whose shape is itself measured: n^k (Karatsuba's n^1.585) and bⁿ (naive Fibonacci's 1.618ⁿ).
// The extra parameter costs them, so they win only when no fixed class explains the data.
export const FREE = { nk: { prior: 0.03 }, bn: { prior: 0.5, lower: ["n", "-1"] } };

export const LABELS = Object.fromEntries(MODELS.map((m) => [m.key, m.label]));
export const MODEL_KEYS = MODELS.map((m) => m.key);
const BY_KEY = new Map(MODELS.map((m) => [m.key, m]));
export function modelByKey(k) { return BY_KEY.get(k) || null; }

// Pure reference curve for a fixed class, as ln f(n).
export function logBasis(key, n) { return BY_KEY.get(key).log(n); }

// Which classes are a log factor (or less) apart: genuinely hard to separate by measurement, so a near
// miss is reported as "close". O(n log n) vs O(n²) is NOT close: over a 32x range they differ ~6x.
export const ADJ = { "1": ["loglogn"], "loglogn": ["1", "logn"], "logn": ["loglogn"], "n": ["nlogn", "nloglogn"], "nloglogn": ["n", "nlogn"], "nlogn": ["n", "nloglogn"], "n2": ["n2logn"], "n2logn": ["n2"], "2n": ["bn", "n2n"], "bn": ["2n", "n2n"], "n2n": ["2n", "bn"] };
