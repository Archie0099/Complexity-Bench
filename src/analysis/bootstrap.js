import { makeRng } from "../engine/rng.js";
import { MODELS } from "./models.js";
import { linreg, mean, quantileSorted } from "./stats.js";

// Seeded residual bootstrap on the log-space free regression. We resample the fit residuals B
// times, refit, and collect (a) the slope distribution -> a 95% CI for the exponent k, and
// (b) how often each named model wins -> a second, independent confidence estimate that
// cross-checks the AICc weights. Seeded, so the CI band is reproducible across runs and in tests.
export function bootstrapFit(points, metric, opts = {}) {
  const data = points
    .map((p) => ({ n: p.n, y: p[metric] }))
    .filter((d) => d.y > 0 && d.n > 1 && isFinite(d.y));
  if (data.length < 4) return null;

  const B = opts.B || 400;
  const rng = makeRng(opts.seed != null ? opts.seed : 12345);
  const lnN = data.map((d) => Math.log(d.n));
  const lnY = data.map((d) => Math.log(d.y));
  const N = data.length;

  const base = linreg(lnN, lnY);
  const fitted = lnN.map((x) => base.intercept + base.slope * x);
  const resid = lnY.map((y, i) => y - fitted[i]);

  const ks = [];
  const wins = {}; for (const m of MODELS) wins[m.key] = 0;

  for (let b = 0; b < B; b++) {
    const yStar = fitted.map((f) => f + resid[Math.floor(rng() * N)]);   // resample residuals
    ks.push(linreg(lnN, yStar).slope);
    let bestKey = null, bestSpread = Infinity;
    for (const m of MODELS) {
      let s = 0; const rs = new Array(N);
      for (let i = 0; i < N; i++) rs[i] = yStar[i] - m.logBasis(data[i].n);
      const mr = mean(rs);
      for (let i = 0; i < N; i++) { const e = rs[i] - mr; s += e * e; }
      if (s < bestSpread) { bestSpread = s; bestKey = m.key; }
    }
    wins[bestKey]++;
  }

  ks.sort((a, b) => a - b);
  const winFreq = {}; for (const key in wins) winFreq[key] = wins[key] / B;
  return { B, kMean: mean(ks), kCI: [quantileSorted(ks, 0.025), quantileSorted(ks, 0.975)], winFreq };
}
