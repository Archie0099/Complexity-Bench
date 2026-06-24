import { MODELS, LABELS, modelByKey } from "./models.js";
import { linreg, mean, aicc } from "./stats.js";

// fitSeries(points, metric) - the heart of the readout.
//
// 1. Log-space residual fit (v1's spine): for each model the residual r = ln y − ln f(n) should
//    be constant; the model whose r has the smallest spread wins, with c = exp(mean r).
// 2. AICc + Akaike weights turn that ranking into calibrated class probabilities ("O(n log n): 92%").
// 3. A free power-law cross-check (y = c·n^k by OLS) gives the empirical exponent k, its 95% CI,
//    and - if it beats every named class even after its extra-parameter penalty - a flag that the
//    true growth sits between named classes.
export function fitSeries(points, metric) {
  const data = points
    .map((p) => ({ n: p.n, y: p[metric] }))
    .filter((d) => d.y > 0 && d.n > 1 && isFinite(d.y));
  if (data.length < 3) return null;
  data.sort((a, b) => a.n - b.n);     // canonical ascending order for downstream diagnostics/jackknife

  const lnY = data.map((d) => Math.log(d.y));
  const lnN = data.map((d) => Math.log(d.n));
  const N = data.length;

  // (1) residual-spread fit per named model
  const ranking = MODELS.map((m) => {
    const r = data.map((d, i) => lnY[i] - m.logBasis(d.n));
    const mr = mean(r);
    let rss = 0; for (let i = 0; i < r.length; i++) { const e = r[i] - mr; rss += e * e; }
    return { key: m.key, label: LABELS[m.key], c: Math.exp(mr), rmseLog: Math.sqrt(rss / N), rss, aicc: aicc(N, rss, m.kp), kp: m.kp };
  });
  ranking.sort((a, b) => a.rmseLog - b.rmseLog);
  const best = ranking[0], runnerUp = ranking[1];

  // (2) Akaike weights across the named models -> class probabilities
  const minAicc = Math.min(...ranking.map((r) => r.aicc));
  let z = 0; const w = ranking.map((r) => { const e = Math.exp(-0.5 * (r.aicc - minAicc)); z += e; return e; });
  const weights = {};
  ranking.forEach((r, i) => { r.weight = w[i] / z; weights[r.key] = r.weight; });

  // (3) free power-law cross-check: ln y = ln c + k·ln n
  const free = linreg(lnN, lnY);
  const k = free.slope, seK = free.seSlope;
  const exponentCI = [k - 1.96 * seK, k + 1.96 * seK];
  const freeAicc = aicc(N, free.rss, 2);
  const freeEvaluable = N - 2 - 1 > 0;     // the 2-param AICc is only defined for N >= 4
  const nearInteger = Math.abs(k - Math.round(k)) < 0.15;
  const freePreferred = freeEvaluable && freeAicc < best.aicc - 2 && !nearInteger && best.key !== "2n";

  // quality: log-space pseudo-R² (fraction of ln y's spread the best model removes) - v1 compatible
  const my = mean(lnY);
  let tss = 0; for (let i = 0; i < N; i++) { const e = lnY[i] - my; tss += e * e; }
  const tot = Math.sqrt(tss / N);
  const quality = tot > 1e-9 ? Math.max(0, Math.min(1, 1 - best.rmseLog / tot)) : 1;

  return {
    ranking, best, runnerUp,
    exponent: k, exponentCI, seExponent: seK,
    weights, confidence: best.weight,
    free: { k, c: Math.exp(free.intercept), aicc: freeAicc, preferred: freePreferred, evaluable: freeEvaluable },
    quality, data, n: N, metric
  };
}

// Predict y at a target n from the best model. Re-exported helper kept here so callers don't
// reach into models.js directly.
export function predictAt(fit, n) {
  if (!fit) return NaN;
  if (fit.free && fit.free.preferred) return fit.free.c * Math.pow(n, fit.free.k);  // honour the between-classes verdict
  const m = modelByKey(fit.best.key);
  return fit.best.c * Math.exp(m.logBasis(n));
}
