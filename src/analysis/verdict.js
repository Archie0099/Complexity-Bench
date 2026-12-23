import { LABELS, ADJ } from "./models.js";
import { evaluate, confidenceBand, growthStep, growthRank, isExponential } from "./fit.js";

// Plain-language layer on top of the fit. Pure functions: take measured points + a fit, return strings
// and small objects the UI renders. None of this decides the class; fitSeries already did.

const NOUN = { ops: "Operations", time: "Time", space: "Memory" };
const PRESORTED = ["sorted", "reversed", "nearly"];     // shapes that defeat a first-element pivot or an unbalanced tree

function expect(key, shape) { return { key, shape, label: key === "nk" ? "O(n^" + shape.toFixed(2) + ")" : key === "bn" ? "O(" + shape.toFixed(2) + "ⁿ)" : LABELS[key] }; }

// Textbook expectation for an algorithm under a given input shape (best/worst cases differ).
export function expectedFor(meta, dist) {
  const id = meta.id || meta.algoId;
  // Bubble sort makes one pass per step the most-displaced item must move left. Random neighbour swaps
  // chain into a displacement of about log n / log log n, so "nearly sorted" is not quite linear for it.
  if (id === "bubble-sort" && dist === "nearly") return expect("nlogn");
  if (id === "insertion-sort" || id === "bubble-sort") return expect(dist === "sorted" || dist === "nearly" ? "n" : "n2");
  if (id === "quicksort-firstpivot" || id === "bst-insert") return expect(PRESORTED.includes(dist) ? "n2" : "nlogn");
  if (id === "bfs" || id === "dfs" || id === "topological-sort") return expect(dist === "dense" ? "n2" : "n");
  return meta.expectedKey ? expect(meta.expectedKey, meta.expectedShape) : null;
}

// Expected AUXILIARY-SPACE class under a given input shape (first-pivot quicksort's stack is O(n) deep
// on presorted input, not O(log n)).
export function expectedSpaceFor(meta, dist) {
  const id = meta.id || meta.algoId;
  if (id === "quicksort-firstpivot" && PRESORTED.includes(dist)) return expect("n");
  return meta.spaceKey ? expect(meta.spaceKey) : null;
}

// Equal, or only a log factor apart (the pairs that really are hard to tell apart by measuring)?
export function isClose(a, b) { return a === b || (!!ADJ[a] && ADJ[a].includes(b)); }

// "agree" | "close" | "diff". Takes class keys, or the richer { key, k | base } / { key, shape } objects.
export function agreement(measured, expected) {
  if (!expected) return null;
  const m = typeof measured === "string" ? { key: measured } : measured, e = typeof expected === "string" ? { key: expected } : expected;
  if (m.key === e.key) {
    const got = m.key === "nk" ? m.k : m.key === "bn" ? m.base : null;
    return got == null || e.shape == null || Math.abs(got - e.shape) < 0.05 ? "agree" : Math.abs(got - e.shape) < 0.15 ? "close" : "diff";
  }
  const EXPONENT = { sqrtn: 0.5, n: 1, nsqrtn: 1.5, n2: 2, n3: 3 };
  const km = m.key === "nk" ? m.k : EXPONENT[m.key], ke = e.key === "nk" ? e.shape : EXPONENT[e.key];
  if ((m.key === "nk" || e.key === "nk") && km != null && ke != null && Math.abs(km - ke) < 0.1) return "close";
  return isClose(m.key, e.key) ? "close" : "diff";
}

// ---- the fitted formula, written out ----
const TERM = { "1": "", loglogn: "log log n", logn: "log n", sqrtn: "√n", n: "n", nloglogn: "n log log n", nlogn: "n log n", nsqrtn: "n√n", n2: "n²", n2logn: "n² log n", n3: "n³", "2n": "2ⁿ", n2n: "n·2ⁿ", fact: "n!" };
const SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
function coefText(v) {
  if (!isFinite(v)) return "∞";
  const a = Math.abs(v);
  if (a >= 1e6 || (a > 0 && a < 1e-3)) { const e = Math.floor(Math.log10(a)); return (a / 10 ** e).toFixed(1) + "×10" + String(e).replace(/./g, (c) => SUP[c]); }
  return String(Number(a.toPrecision(a >= 1000 ? 4 : 3)).toLocaleString("en-US", { maximumFractionDigits: 6 }));
}
// e.g. "0.5·n² − 0.5·n". Smaller terms that never reach 0.5% of the total are left out.
export function formulaText(fit) {
  const b = fit.best, lead = b.key === "nk" ? "n^" + b.k.toFixed(2) : b.key === "bn" ? b.base.toFixed(2) + "ⁿ" : TERM[b.key];
  const c = Math.exp(b.lnC), one = Math.abs(c - 1) < 0.005;
  let s = lead ? (one ? "" : coefText(c) + "·") + lead : coefText(c);
  b.lower.forEach((k, j) => {
    const v = b.coef[j + 1], alone = (n) => Math.abs(evaluate({ ...b, key: k, k: undefined, lnC: Math.log(Math.abs(v)), lower: [] }, n)) / evaluate(b, n);
    if (Math.max(...fit.data.map((d) => alone(d.n))) < 0.005) return;
    s += (v < 0 ? " − " : " + ") + (TERM[k] ? (Math.abs(Math.abs(v) - 1) < 0.005 ? "" : coefText(v) + "·") + TERM[k] : coefText(v));
  });
  return s;
}

export function plainReading(fit) {
  if (!fit) return "Not enough measured points yet: add a few more sizes and run again.";
  const noun = NOUN[fit.metric] || fit.metric, verb = fit.metric === "ops" ? "grow" : "grows", g = growthStep(fit);
  const x = g.factor >= 100 ? Math.round(g.factor).toLocaleString("en-US") : g.factor.toFixed(g.factor < 1.095 ? 2 : 1);
  let s = `${noun} ${verb} like ${fit.best.label}: `;
  if (fit.best.key === "1") s += "the cost stays flat however big n gets.";
  else if (g.exponential) s += `every +1 on n multiplies the cost by about ${x}.`;
  else s += `doubling n makes it cost about ${x}× as much.`;
  const c = fit.confidence, r = fit.runnerUp;
  if (fit.misfit) s += " But no curve fits these points well, so take that as a rough guide only.";
  else if (c >= 0.9) s += " The evidence for this class is strong.";
  else s += ` ${Math.round(c * 100)}% sure` + (r && r.weight > 0.05 ? `; ${r.label} is the other candidate at ${Math.round(r.weight * 100)}%.` : ".");
  return s;
}

// Forecast past the largest measured n, with its 95% range: 10x further out, or a few steps for
// exponential classes (where 10x is a number with hundreds of digits and helps nobody).
export function forecast(fit) {
  if (!fit) return null;
  const maxN = fit.data[fit.n - 1].n, exp = isExponential(fit.best.key), atN = exp ? maxN * 2 : maxN * 10;
  const value = evaluate(fit.best, atN), band = confidenceBand(fit), half = band.half(atN);
  return { fromN: maxN, atN, value, lo: value * Math.exp(-half), hi: value * Math.exp(half), rel: half, intractable: value > (fit.metric === "time" ? 3.6e6 : 1e12), metric: fit.metric };
}

// Per-operation series from an amortized run (total ÷ n), so the flat amortized cost can be fitted too.
export function perOpSeries(points) { return points.map((p) => ({ ...p, ops: p.opsPerN != null ? p.opsPerN : p.ops / p.n })); }

// ---- comparisons ----
// Rank any number of fitted series from best to worst scaling. Series whose growth is the same class
// (or the same measured exponent, within error) share a rank.
export function rankSeries(fits) {
  const rows = fits.map((fit, i) => ({ i, fit, g: fit ? growthRank(fit.best) : null })).filter((r) => r.fit).sort((a, b) => a.g - b.g);
  let rank = 0; rows.forEach((r, j) => { if (!j || !sameGrowth(rows[j - 1].fit, r.fit)) rank = j + 1; r.rank = rank; });
  return rows;
}
export function sameGrowth(a, b) {
  if (a.best.key === b.best.key && a.best.key !== "nk" && a.best.key !== "bn") return true;
  const close = (x, y, tol) => Math.abs(x - y) < tol;
  if (a.best.key === "bn" && b.best.key === "bn") return close(a.best.base, b.best.base, 0.03);
  if (a.best.key === "nk" || b.best.key === "nk") return !isExponential(a.best.key) && !isExponential(b.best.key) && close(a.exponent, b.exponent, 0.04);
  return false;
}

// Head-to-head of two series: who scales better, who is cheaper at the largest shared size, and where
// the lead changes hands (inside the measured range, or beyond it according to the fitted formulas).
export function compareSeries(fitA, fitB, ptsA, ptsB, metric) {
  if (!fitA || !fitB) return null;
  const scalesBetter = sameGrowth(fitA, fitB) ? "tie" : growthRank(fitA.best) < growthRank(fitB.best) ? "A" : "B";
  const at = (pts, n) => pts.find((p) => p.n === n)[metric];
  const shared = ptsA.map((p) => p.n).filter((n) => ptsB.some((q) => q.n === n)).sort((x, y) => x - y);
  let fasterAtMax = null, crossN = null, crossBeyond = null;
  if (shared.length) {
    const maxN = shared[shared.length - 1], a = at(ptsA, maxN), b = at(ptsB, maxN);
    fasterAtMax = a < b ? "A" : (b < a ? "B" : "tie");
    let prev = null;
    for (const n of shared) {
      const d = at(ptsA, n) - at(ptsB, n);
      if (d === 0) continue;                    // level is not a crossover; only a change of leader is
      if (prev !== null && Math.sign(d) !== Math.sign(prev)) { crossN = n; break; }
      prev = d;
    }
    if (scalesBetter !== "tie" && fasterAtMax !== "tie" && fasterAtMax !== scalesBetter) {
      const slow = scalesBetter === "A" ? fitA : fitB, fast = scalesBetter === "A" ? fitB : fitA;       // slow today, wins eventually
      for (let n = maxN * 1.1, i = 0; i < 150; i++, n *= 1.1) if (evaluate(slow.best, n) < evaluate(fast.best, n)) { crossBeyond = Number(n.toPrecision(2)); break; }
    }
  }
  return { scalesBetter, fasterAtMax, crossN, crossBeyond };
}
