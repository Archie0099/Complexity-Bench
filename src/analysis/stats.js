// Small, pure statistics helpers shared by the fitter, bootstrap, and diagnostics. No DOM, no
// randomness (the bootstrap supplies its own seeded rng) - everything here is deterministic.

export function mean(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length; }

export function median(a) {
  const b = a.slice().sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

// Median absolute deviation - an outlier-resistant spread measure.
export function mad(a) {
  const m = median(a);
  return median(a.map((x) => Math.abs(x - m)));
}

// Two-sided 95% Student-t critical value. With 6 sizes there are only 4 degrees of freedom, where the
// familiar 1.96 is badly optimistic (the true value is 2.78).
const T95 = [NaN, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086];
export function t95(df) { return df < 1 ? Infinity : df < T95.length ? T95[df] : 1.96 + 2.4 / df; }

// Quantile of an already-sorted array (linear interpolation).
export function quantileSorted(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Standard-deviation spread of a sample (population form).
export function spread(a) {
  const m = mean(a);
  let s = 0; for (let i = 0; i < a.length; i++) { const e = a[i] - m; s += e * e; }
  return Math.sqrt(s / a.length);
}

// Ordinary least squares: y = intercept + slope·x. Returns slope, intercept, residual sum of
// squares, the standard error of the slope, and the centered Σ(x-x̄)² (for CI math elsewhere).
export function linreg(x, y) {
  const n = x.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; sxx += x[i] * x[i]; sxy += x[i] * y[i]; }
  const mx = sx / n; let sxxC = 0; for (let i = 0; i < n; i++) { const dx = x[i] - mx; sxxC += dx * dx; }
  const d = n * sxx - sx * sx;
  // Gate on the centered sum of squares (the true degeneracy signal): identical-x input has
  // sxxC === 0 but d may be a tiny non-zero from float cancellation, so `d === 0` is not enough.
  const slope = (sxxC > 0 && isFinite(d) && d !== 0) ? (n * sxy - sx * sy) / d : 0;
  const intercept = (sy - slope * sx) / n;
  let rss = 0; for (let i = 0; i < n; i++) { const e = y[i] - (intercept + slope * x[i]); rss += e * e; }
  const seSlope = (n > 2 && sxxC > 0) ? Math.sqrt((rss / (n - 2)) / sxxC) : 0;
  return { slope, intercept, rss, seSlope, sxxCentered: sxxC, n };
}

// Corrected Akaike Information Criterion for a Gaussian log-space fit. `p` is the count of
// regression COEFFICIENTS only (named models = 1, free power-law = 2); the variance σ² is
// intentionally not counted - it is omitted identically from every model, so the named-vs-named
// ranking and weights are unaffected. A saturated model (N − p − 1 ≤ 0) has an undefined AICc and
// must never be selectable, so we return +Infinity rather than an uncorrected AIC.
export function aicc(N, rss, p) {
  const denom = N - p - 1;
  if (denom <= 0) return Infinity;
  const sigma2 = Math.max(rss / N, 1e-12);          // guard a perfect fit
  return N * Math.log(sigma2) + 2 * p + (2 * p * (p + 1)) / denom;
}
