import { fitSeries, evaluate, isExponential } from "./fit.js";
import { mean, spread } from "./stats.js";

// Honest-caveat detectors: each turns a statistical smell into one plain sentence, and says what to do
// about it. A warning that fires on healthy runs teaches people to ignore warnings, so every one of
// these stays silent across the whole built-in library (test/analysis.test.js checks that).
//   unsure    two different classes explain the data about equally well
//   misfit    nothing fits: the cost probably depends on more than n
//   smallterm the smaller terms still outweigh the leading one at the largest size
//   noise     timing scatter is large enough to matter
//   smalln    the verdict hangs on the smallest size alone
export function diagnose(points, metric, fit) {
  fit = fit || fitSeries(points, metric);
  if (!fit) return { ok: false, flags: [] };
  const flags = [], b = fit.best, last = fit.data[fit.n - 1].n, rival = fit.runnerUp;
  const flag = (type, msg, extra) => flags.push({ type, msg, ...extra });

  if (fit.misfit) flag("misfit", "No growth curve fits these points well (typical miss " + pct(fit.typicalMiss) + "). The cost probably depends on something besides n, or changes character partway.");
  else if (fit.confidence < 0.75 && rival) {
    const at = separatingSize(fit), swap = at ? " Adding n = " + at.toLocaleString("en-US") + " should settle it." : " More sizes, or a wider range, would help.";
    flag("unsure", b.label + " and " + rival.label + " both explain these points." + swap, { suggest: at });
  }

  const lead = leadShare(b, last);
  if (b.lower.length && lead < 0.4) flag("smallterm", "Smaller terms still make up " + pct(1 - lead) + " of the cost at n = " + last.toLocaleString("en-US") + ", so the " + b.label + " part has not taken over yet. Larger sizes will show it more clearly.");

  if (metric === "time") {
    const rel = fit.data.map((d) => { const p = points.find((q) => q.n === d.n); return p && p.samples && p.samples.length > 2 ? spread(p.samples) / (mean(p.samples) || 1) : 0; });
    if (mean(rel) > 0.25) flag("noise", "The timings jump around a lot (about ±" + pct(mean(rel)) + " between repeats). Close other tabs, raise the repeats, or trust the operation count.");
  }

  if (fit.n >= 5 && fit.confidence >= 0.75) {
    const smallest = fit.data[0].n, f2 = fitSeries(points.filter((p) => p.n !== smallest), metric);
    if (f2 && f2.best.key !== b.key && f2.confidence > 0.75) flag("smalln", "Without the smallest size this would read as " + f2.best.label + ". Add larger sizes to be sure.");
  }
  return { ok: true, flags };
}

function pct(x) { return Math.round(x * 100) + "%"; }

// What fraction of the fitted cost at n comes from the leading term?
function leadShare(b, n) {
  if (!b.lower.length) return 1;
  return evaluate({ ...b, lower: [], coef: [b.coef[0]] }, n) / evaluate(b, n);
}

// The smallest doubling of n at which the top two explanations would visibly disagree.
export function separatingSize(fit) {
  const [a, b] = fit.ranking, last = fit.data[fit.n - 1].n, need = Math.max(0.05, 5 * a.rmseLog);
  const next = isExponential(a.key) || isExponential(b.key) ? (n) => n + 2 : (n) => n * 2;
  for (let n = next(last), i = 0; i < 6; i++, n = next(n)) if (Math.abs(Math.log(evaluate(a, n) / evaluate(b, n))) > need) return n;
  return null;
}
