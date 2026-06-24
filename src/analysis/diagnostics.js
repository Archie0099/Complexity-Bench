import { fitSeries } from "./fit.js";
import { modelByKey } from "./models.js";
import { mean, spread } from "./stats.js";

// Honest-caveat detectors. Each is pure and fast, and turns a statistical smell into a plain
// sentence the UI can surface so it is clear when NOT to trust the named class:
//   • curvature   - residuals bend systematically (true growth between classes)
//   • noise       - timing variance grows with n (raise repeats / trust ops)
//   • smalln      - dropping the smallest size flips the class (extend the range)
export function diagnose(points, metric, fit) {
  fit = fit || fitSeries(points, metric);
  if (!fit) return { ok: false, flags: [] };

  const flags = [];
  const data = fit.data, N = data.length;
  const m = modelByKey(fit.best.key);

  // residuals against the best model
  const r = data.map((d) => Math.log(d.y) - m.logBasis(d.n));
  const mr = mean(r);
  const signs = r.map((x) => (x - mr >= 0 ? 1 : -1));
  let runs = 1; for (let i = 1; i < signs.length; i++) if (signs[i] !== signs[i - 1]) runs++;
  // A good fit scatters signs (~ (N+1)/2 runs). Far fewer means systematic curvature.
  if (N >= 5 && runs <= Math.max(2, Math.floor(N / 3))) {
    flags.push({ type: "curvature", msg: "Residuals bend the same way across sizes - the true growth may sit between two named classes." });
  }

  // heteroscedasticity (time only): spread of residuals grows in the larger half
  if (metric === "time" && N >= 6) {
    const half = Math.floor(N / 2);
    const lo = spread(r.slice(0, half)), hi = spread(r.slice(N - half));
    if (hi > 3 * lo + 1e-9) {
      flags.push({ type: "noise", msg: "Timing noise grows with n - raise the repeat count, or read the Operations view, which is noise-free." });
    }
  }

  // smallest-n jackknife: does dropping the smallest size change the class?
  if (N >= 4) {
    const smallest = data[0].n;
    const f2 = fitSeries(points.filter((p) => p.n !== smallest), metric);
    if (f2 && f2.best.key !== fit.best.key) {
      flags.push({ type: "smalln", msg: "The smallest size is load-bearing - dropping it flips the class. Add larger sizes to settle it." });
    }
  }

  return { ok: true, runs, flags };
}
