import { MODELS, FREE, LABELS, modelByKey } from "./models.js";
import { linreg, mean, t95 } from "./stats.js";

// fitSeries(points, metric) - name the growth class behind a handful of (n, cost) measurements.
//
// 1. For every class, fit the whole formula  cost = c·f(n) + smaller terms  in log space (so each size
//    counts equally, however big its numbers are) for every sensible choice of smaller terms.
// 2. Score each fit by how tightly it hugs the points, minus a charge for every extra knob it used
//    (corrected Akaike criterion), minus a charge for being an exotic class. Best score names the class.
// 3. Turn the scores into honest percentages. TEMPERATURE softens them so that "90% sure" is right about
//    90% of the time; it was set on one set of synthetic data and checked on another (bench/synthetic.mjs).

// Wall-clock time also bends for reasons that are not the algorithm: bigger inputs fall out of the CPU
// cache, the clock speed drifts. Those bends are smooth, not random, so a flexible formula would happily
// "explain" them as extra terms or an exotic class. For time, then: differences under a few percent are
// not evidence, the only smaller term allowed is a fixed start-up cost, and exotic classes and extra
// knobs need far stronger proof. (Checked on ~150 real browser runs; see bench/README.md.)
export const TIME = { floor: 0.1, exoticPrior: 0.1, perKnob: 2, minLead: 0.3 };
export const TUNING = {
  temperature: 1.3,     // softens scores into percentages…
  fourSizes: 2,         // …and twice as much with exactly 4 sizes, where smaller terms cannot be checked for
  floor: 0.0012,        // relative error below which two fits count as equally perfect
  minLead: 0.005,       // the term a class is named after must be at least this share of the cost at the largest size,
  fullLead: 0.6,        // and below THIS share it needs increasingly strong evidence (n behind a million-step set-up is
  leadWeight: 1.5,      // still n; but a wobbly last point must not conjure up an n³)
  maxNegative: 0.6,     // a subtracted term may cancel at most this share of the leading one
  perKnob: 0.6          // strength of the charge for each adjustable coefficient
};

// ---- fitting one formula -------------------------------------------------------------------------
// Solve the small symmetric system A x = b (at most 4x4) by Gaussian elimination.
function solve(A, b) {
  const p = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < p; i++) {
    let piv = i; for (let r = i + 1; r < p; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    if (Math.abs(M[piv][i]) < 1e-14) return null;
    [M[i], M[piv]] = [M[piv], M[i]];
    for (let r = i + 1; r < p; r++) { const f = M[r][i] / M[i][i]; for (let k = i; k <= p; k++) M[r][k] -= f * M[i][k]; }
  }
  const x = new Array(p);
  for (let i = p - 1; i >= 0; i--) { let s = M[i][p]; for (let k = i + 1; k < p; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; }
  return x;
}

// Least squares of ln(cost) against ln(Σ xj·fj(n)), by Gauss–Newton from a relative-error start.
// `logF[j][i]` is ln fj(n_i); returns { x, rss, pred: ln ŷ } or null if no valid (positive) fit exists.
function fitTerms(logF, lnY) {
  const p = logF.length, N = lnY.length;
  if (p === 1) {
    const r = lnY.map((y, i) => y - logF[0][i]), m = mean(r);
    return { x: [Math.exp(m)], lnC: m, rss: r.reduce((s, e) => s + (e - m) ** 2, 0), pred: logF[0].map((f) => f + m) };
  }
  // work in units of the data: phi = fj(n)/y, each column scaled to max 1
  const scale = logF.map((row) => Math.max(...row.map((f, i) => f - lnY[i])));
  const phi = logF.map((row, j) => row.map((f, i) => Math.exp(f - lnY[i] - scale[j])));
  const normal = (w, target) => {
    const A = [], b = [];
    for (let j = 0; j < p; j++) {
      A.push([]); let s = 0; for (let i = 0; i < N; i++) s += phi[j][i] * w[i] * target[i]; b.push(s);
      for (let k = 0; k < p; k++) { let t = 0; for (let i = 0; i < N; i++) t += phi[j][i] * phi[k][i] * w[i]; A[j].push(t); }
    }
    return solve(A, b);
  };
  const ratio = (x) => { const g = new Array(N).fill(0); for (let j = 0; j < p; j++) for (let i = 0; i < N; i++) g[i] += x[j] * phi[j][i]; return g; };
  const cost = (g) => { let s = 0; for (const v of g) { if (!(v > 0)) return Infinity; s += Math.log(v) ** 2; } return s; };
  let x = normal(new Array(N).fill(1), new Array(N).fill(1)); if (!x) return null;
  let g = ratio(x), rss = cost(g); if (!isFinite(rss)) return null;
  for (let it = 0; it < 12; it++) {
    const w = g.map((v) => 1 / (v * v)), step = normal(w, g.map((v) => -v * Math.log(v))); if (!step) break;
    let t = 1, next = null;
    for (; t > 1e-3; t /= 2) { const cand = x.map((v, j) => v + t * step[j]), gg = ratio(cand), c = cost(gg); if (c < rss) { next = [cand, gg, c]; break; } }
    if (!next) break;
    const gain = rss - next[2]; [x, g, rss] = next; if (gain < 1e-13 * (1 + rss)) break;
  }
  return { x: x.map((v, j) => v * Math.exp(-scale[j])), rss, pred: g.map((v, i) => lnY[i] + Math.log(v)), share: x.map((v, j) => phi[j].map((f, i) => v * f / g[i])) };
}

// A formula may only be named after its leading term if that term is positive and really matters by the
// largest size, and any negative smaller term stays a correction rather than the thing doing the work.
function valid(f, p, signs, minLead) {
  if (p === 1) return true;
  const last = f.share[0].length - 1;
  if (!(f.x[0] > 0) || f.share[0][last] < minLead) return false;
  for (let j = 1; j < p; j++) for (let i = 0; i <= last; i++) if (f.share[j][i] < 0 && (!signs[j - 1] || -f.share[j][i] > TUNING.maxNegative * f.share[0][i])) return false;
  return true;
}

function subsets(list, max) {
  const out = [[]];
  for (const t of list) for (const s of out.slice()) if (s.length < max) out.push([...s, t]);
  return out;
}

// ---- scoring -------------------------------------------------------------------------------------
// `knobs` = everything the formula could adjust, plus 1 for the noise level itself.
function score(N, rss, varFloor, knobs, prior, perKnob) {
  const p = knobs + 1, room = N - p - 1;
  const penalty = room > 0 ? 2 * p + (2 * p * (p + 1)) / room : knobs === 1 ? 2 * p : Infinity;     // 3 sizes: only one-knob curves compete
  return (N - 1) * Math.log(rss / N + varFloor) + perKnob * penalty - 2 * Math.log(prior);
}

export function fitSeries(points, metric) {
  const data = points.map((p) => ({ n: p.n, y: p[metric], se: Math.min(p[metric + "Se"] || 0, p[metric]) })).filter((d) => d.y > 0 && d.n > 1 && isFinite(d.y));
  if (data.length < 3) return null;
  data.sort((a, b) => a.n - b.n);
  const N = data.length, ns = data.map((d) => d.n), lnN = ns.map(Math.log), lnY = data.map((d) => Math.log(d.y));
  if (ns[0] === ns[N - 1]) return null;

  // The least error worth believing in: a small model-error floor, plus rounding when counts are tiny,
  // plus how much each measurement is known to wobble (its standard error over the repeats).
  const whole = data.every((d) => Number.isInteger(d.y));
  const isTime = metric === "time", floor = isTime ? TIME.floor : TUNING.floor, perKnob = isTime ? TIME.perKnob : TUNING.perKnob;
  const priorOf = (p) => (isTime && p < 1 ? p * TIME.exoticPrior : p), lowerOf = (l) => (isTime ? l.filter((k) => k.endsWith("1")) : l);
  const varFloor = floor ** 2 + (whole && lnY.some((v) => v !== lnY[0]) ? mean(data.map((d) => 1 / (100 * d.y * d.y))) : 0) + mean(data.map((d) => (d.se / d.y) ** 2));

  const best = new Map();                                             // class key -> its best formula
  const offer = (key, cand) => { const b = best.get(key); if (!b || cand.score < b.score) best.set(key, cand); };
  const tryClass = (key, lead, lower, knobs, prior, extra) => {
    const pure = fitTerms([lead], lnY);
    if (Math.max(...pure.pred.map((v, i) => Math.abs(v - lnY[i]))) > 60) return Infinity;           // hopeless, and would overflow below
    let top = Infinity;
    for (const signed of subsets(lower, 2)) {
      const signs = signed.map((s) => s[0] === "-" && !isTime), set = signed.map((s) => s.replace("-", ""));
      if (N - (knobs + set.length) - 2 <= 0 && set.length) continue;
      const f = set.length ? fitTerms([lead, ...set.map((k) => ns.map(modelByKey(k).log))], lnY) : pure;
      if (!f || !valid(f, 1 + set.length, signs, isTime ? TIME.minLead : TUNING.minLead)) continue;
      const atEnd = set.length ? f.share[0][N - 1] : 1;                       // how much of the cost the leading term makes up at the largest size
      const s = score(N, f.rss, varFloor, knobs + set.length, prior, perKnob) - 2 * TUNING.leadWeight * Math.log(Math.min(1, atEnd / TUNING.fullLead));
      if (s < top) top = s;
      offer(key, Object.assign({ key, score: s, rss: f.rss, coef: f.x, lnC: f.lnC == null ? Math.log(f.x[0]) : f.lnC, lower: set, knobs: knobs + set.length, lead: atEnd }, extra));
    }
    return top;
  };

  for (const m of MODELS) tryClass(m.key, ns.map(m.log), lowerOf(m.lower), 1, priorOf(m.prior));

  // n^k: the slope of the straight line on log-log axes
  const free = linreg(lnN, lnY), k = free.slope;
  if (N >= 5 && k > 0.1 && k < 8) {
    offer("nk", { key: "nk", score: score(N, free.rss, varFloor, 2, priorOf(FREE.nk.prior), perKnob), rss: free.rss, coef: [Math.exp(free.intercept)], lnC: free.intercept, lower: [], knobs: 2, k });
  }
  // bⁿ: search the base, coarse to fine
  if (N >= 5 && ns[N - 1] <= 1000) {
    let lo = Math.log(1.12), hi = Math.log(12), at = NaN;
    const rssAt = (lnB) => { const save = best.get("bn"); const s = tryClass("bn", ns.map((n) => n * lnB), lowerOf(FREE.bn.lower), 2, FREE.bn.prior, { base: Math.exp(lnB) }); if (save && best.get("bn").score > save.score) best.set("bn", save); return s; };
    for (let round = 0; round < 5; round++) {
      let top = Infinity; const step = (hi - lo) / 24;
      for (let i = 0; i <= 24; i++) { const v = lo + i * step, s = rssAt(v); if (s < top) { top = s; at = v; } }
      if (!isFinite(top)) break;
      lo = Math.max(Math.log(1.05), at - step); hi = at + step;
    }
  }

  const label = (b) => b.key === "nk" ? "O(n^" + b.k.toFixed(2) + ")" : b.key === "bn" ? "O(" + b.base.toFixed(2) + "ⁿ)" : LABELS[b.key];
  const ranking = [...best.values()].filter((b) => isFinite(b.score)).sort((a, b) => a.score - b.score);
  const T = 2 * TUNING.temperature * (N === 4 ? TUNING.fourSizes : 1);
  if (!ranking.length) return null;
  let z = 0; for (const b of ranking) z += (b.weight = Math.exp(-(b.score - ranking[0].score) / T));
  const weights = {};
  for (const b of ranking) { b.weight /= z; weights[b.key] = b.weight; b.label = label(b); b.c = b.coef[0]; b.rmseLog = Math.sqrt(b.rss / N); }
  const top = ranking[0]; if (!top) return null;

  const tCrit = t95(N - 2);
  const my = mean(lnY), tot = Math.sqrt(mean(lnY.map((v) => (v - my) ** 2)));
  // quality: how much of the spread the curve explains; flat data has none, so judge it on closeness instead
  const quality = Math.max(0, Math.min(1, Math.max(tot > 1e-9 ? 1 - top.rmseLog / tot : 1, 1 - top.rmseLog / 0.5)));
  return {
    best: top, runnerUp: ranking[1] || null, ranking, weights, confidence: top.weight,
    exponent: k, exponentCI: [k - tCrit * free.seSlope, k + tCrit * free.seSlope], seExponent: free.seSlope,
    free: { k, c: Math.exp(free.intercept) },
    // Does even the best curve miss by more than chance? (A count that is random by nature scatters too.)
    typicalMiss: Math.exp(top.rmseLog) - 1, misfit: top.rmseLog > Math.max(0.14, 2.5 * Math.sqrt(mean(data.map((d) => (d.se / d.y) ** 2)))), varFloor, quality, data, n: N, metric
  };
}

// ln of a formula's leading term at n
function lnLead(b, n) { return b.key === "nk" ? b.k * Math.log(n) : b.key === "bn" ? n * Math.log(b.base) : modelByKey(b.key).log(n); }

// Evaluate a fitted formula (leading term + smaller terms) at any n. Infinity when it overflows.
export function evaluate(b, n) {
  let y = Math.exp(b.lnC + lnLead(b, n));
  for (let j = 0; j < b.lower.length; j++) y += b.coef[j + 1] * Math.exp(modelByKey(b.lower[j]).log(n));
  return y;
}
// How much each knob of the formula moves ln(cost) at size n: every term's share of the total, plus the
// measured exponent or base for the two free-shape families.
function tangent(b, n) {
  const y = evaluate(b, n), t = [Math.exp(b.lnC + lnLead(b, n)) / y];
  for (let j = 0; j < b.lower.length; j++) t.push(b.coef[j + 1] * Math.exp(modelByKey(b.lower[j]).log(n)) / y);
  if (b.key === "nk") t.push(Math.log(n)); else if (b.key === "bn") t.push(t[0] * n);
  return t;
}

// 95% band for the true curve around the fitted one, from the fit's own geometry. Always contains the
// curve, is tightest where the data is, and widens honestly as you extrapolate.
export function confidenceBand(fit) {
  const b = fit.best, rows = fit.data.map((d) => tangent(b, d.n)), p = rows[0].length, dof = fit.n - p;
  const A = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)));
  const s2 = dof > 0 ? Math.max(b.rss / dof, fit.varFloor) : NaN, tq = t95(dof);
  const half = (n) => {
    const v = tangent(b, n); if (!(dof > 0) || !v.every(isFinite)) return NaN;
    const w = solve(A, v); if (!w) return NaN;
    return tq * Math.sqrt(Math.max(0, s2 * v.reduce((s, x, i) => s + x * w[i], 0)));
  };
  return { half, lo: (n) => evaluate(b, n) * Math.exp(-half(n)), hi: (n) => evaluate(b, n) * Math.exp(half(n)) };
}

// How much the cost multiplies when n doubles, read off the fitted formula at the largest measured size.
// For exponential classes doubling is meaningless (it squares the cost), so step n by 1 instead.
export function growthStep(fit) {
  const n = fit.data[fit.n - 1].n, exp = isExponential(fit.best.key);
  return { exponential: exp, factor: evaluate(fit.best, exp ? n + 1 : 2 * n) / evaluate(fit.best, n), n };
}
export function isExponential(key) { return key === "2n" || key === "bn" || key === "n2n" || key === "fact"; }

// Growth as one comparable number: ln of the leading term far out. Bigger = scales worse.
export function growthRank(b) { return lnLead(b, 1e9); }

export function predictAt(fit, n) { return fit ? evaluate(fit.best, n) : NaN; }

// Why is there no fit? Distinguishes "really O(1)" from "nothing usable was measured", so the readout
// never claims O(1) - or a mismatch with the textbook - on the strength of missing data.
export function whyNoFit(series, metric) {
  const pts = (series && series.points) || [], unknown = (note) => ({ key: null, classLabel: "—", note });
  if (pts.length < 3) return unknown("needs at least 3 sizes (got " + pts.length + ")");
  if (pts.every((p) => !(p[metric] > 0))) {
    if (metric === "space") return series.tracksSpace === false ? unknown("memory isn't tracked automatically: call alloc(k) and free(k) in the code to measure it") : { key: "1", classLabel: "O(1)", note: "no auxiliary space was used" };
    if (metric === "ops") return unknown(series.counting === "none" ? "this code uses syntax the automatic counter can't follow: use the Time view, or call count() yourself" : "no operations were counted: check that count() is reached");
    return unknown("every run was too fast for this browser's clock");
  }
  return unknown("fewer than 3 sizes gave a usable value");
}
