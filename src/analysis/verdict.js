import { LABELS, ADJ, modelByKey } from "./models.js";

// Plain-language layer on top of the fit. Pure functions: take measured points + a fit, return
// strings / small objects the UI renders. None of this decides the class - fitSeries already did.

const NOUN = { ops: "operations", time: "time", space: "memory" };

// Textbook expectation for an algorithm under a given input shape (best/worst cases differ).
export function expectedFor(meta, dist) {
  const id = meta.id || meta.algoId;
  const K = (k) => ({ key: k, label: LABELS[k] });
  if (id === "insertion-sort" || id === "bubble-sort") return (dist === "sorted" || dist === "nearly") ? K("n") : K("n2");
  if (id === "quicksort-firstpivot") return (dist === "sorted" || dist === "reversed") ? K("n2") : K("nlogn");
  if (id === "bfs" || id === "dfs") return dist === "dense" ? K("n2") : K("n");
  return K(meta.expectedKey);
}

// Are two classes equal or adjacent (one notch apart)?
export function isClose(a, b) { return a === b || (!!ADJ[a] && ADJ[a].includes(b)); }

// Expected AUXILIARY-SPACE class for an algorithm under a given input shape. Like expectedFor for
// time, the worst-case shapes change the space class too (first-pivot quicksort's stack is O(n)
// deep on sorted/reversed input, not O(log n)).
export function expectedSpaceFor(meta, dist) {
  const id = meta.id || meta.algoId;
  const K = (k) => ({ key: k, label: LABELS[k] });
  if (id === "quicksort-firstpivot" && (dist === "sorted" || dist === "reversed")) return K("n");
  return meta.spaceKey ? K(meta.spaceKey) : null;
}

// "agree" | "close" | "diff" between the measured class and an expectation.
export function agreement(measuredKey, expectedKey) {
  if (!expectedKey) return null;
  if (measuredKey === expectedKey) return "agree";
  if (isClose(measuredKey, expectedKey)) return "close";
  return "diff";
}

export function plainReading(fit) {
  if (!fit) return "Not enough measured points yet - add a few more sizes and run again.";
  const noun = NOUN[fit.metric] || fit.metric;
  const cls = fit.best.label;
  const conf = Math.round((fit.confidence || 0) * 100);
  const k = fit.exponent;
  let s = `Measured ${noun} grows like ${cls} - empirical exponent k≈${k.toFixed(2)}`;
  if (isFinite(fit.exponentCI[0]) && isFinite(fit.exponentCI[1])) {
    s += ` (95% CI ${fit.exponentCI[0].toFixed(2)}-${fit.exponentCI[1].toFixed(2)})`;
  }
  s += `. The model selector is ${conf}% confident in ${cls}`;
  if (fit.runnerUp && fit.runnerUp.weight > 0.05) {
    s += `, with ${fit.runnerUp.label} the runner-up at ${Math.round(fit.runnerUp.weight * 100)}%`;
  }
  s += ".";
  if (fit.free && fit.free.preferred) {
    s += ` The data actually prefers a free exponent of ${fit.free.k.toFixed(2)}, so the true growth may sit between named classes - try changing the input shape or extending n.`;
  }
  return s;
}

// Forecast the cost at 10x the largest measured n using the best model.
export function forecast(fit) {
  if (!fit) return null;
  const maxN = Math.max(...fit.data.map((d) => d.n));
  const atN = maxN * 10;
  const useFree = !!(fit.free && fit.free.preferred);   // between named classes -> extrapolate with the free exponent
  const value = useFree
    ? fit.free.c * Math.pow(atN, fit.free.k)
    : fit.best.c * Math.exp(modelByKey(fit.best.key).logBasis(atN));
  return { fromN: maxN, atN, value, usedFree: useFree, intractable: fit.best.key === "2n", metric: fit.metric };
}

// Build a per-operation series from an amortized run (total ÷ n) so the flat amortized cost can
// be fit and plotted alongside the total.
export function perOpSeries(points) {
  return points.map((p) => ({ ...p, ops: p.opsPerN != null ? p.opsPerN : p.ops / p.n }));
}

export function amortizedReading(totalFit, perOpFit) {
  if (!totalFit) return "";
  const per = perOpFit ? perOpFit.best.label : "O(1)";
  return `Total cost over n operations is ${totalFit.best.label}; spread across the operations, each one is ${per} amortized.`;
}

// Head-to-head: which series scales better (by exponent), which is faster at the largest shared
// size, and whether they cross over within the measured range.
export function compareSeries(fitA, fitB, ptsA, ptsB, metric) {
  if (!fitA || !fitB) return null;
  const scalesBetter = fitA.exponent < fitB.exponent - 0.05 ? "A" : (fitB.exponent < fitA.exponent - 0.05 ? "B" : "tie");
  const sharedNs = ptsA.map((p) => p.n).filter((n) => ptsB.some((q) => q.n === n)).sort((x, y) => x - y);
  let fasterAtMax = null, crossN = null;
  if (sharedNs.length) {
    const at = (pts, n) => pts.find((p) => p.n === n)[metric];
    const maxN = sharedNs[sharedNs.length - 1];
    const a = at(ptsA, maxN), b = at(ptsB, maxN);
    fasterAtMax = a < b ? "A" : (b < a ? "B" : "tie");
    let prev = null;
    for (const n of sharedNs) {
      const d = at(ptsA, n) - at(ptsB, n);
      if (prev !== null && Math.sign(d) !== Math.sign(prev) && d !== 0) { crossN = n; break; }
      prev = d;
    }
  }
  return { scalesBetter, fasterAtMax, crossN };
}
