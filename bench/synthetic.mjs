// Ground-truth benchmark for the classifier: thousands of made-up cost functions whose true growth is
// known by construction, with the constants, lower-order terms, noise and size ranges real code has.
//   node bench/synthetic.mjs [path-to-a-repo-root ...] [--cases 4000] [--seed 1] [--max-term 1.5] [--verbose]
// Scores any version of the analysis layer that exports fitSeries/predictAt, so old and new compare directly.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeRng } from "../src/engine/rng.js";

const L = (n) => Math.log2(n);
const fact = (n) => { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; };
// class -> { f, lower: plausible smaller terms, grid: which size ranges make sense }
const POLY = "poly", EXP = "exp", FACT = "fact";
export const TRUTH = {
  "1": { f: () => 1, lower: [], grid: POLY },
  "logn": { f: L, lower: [() => 1], grid: POLY },
  "sqrtn": { f: Math.sqrt, lower: [() => 1, L], grid: POLY },
  "n": { f: (n) => n, lower: [() => 1, L, Math.sqrt], grid: POLY },
  "nlogn": { f: (n) => n * L(n), lower: [(n) => n, () => 1], grid: POLY },
  "nsqrtn": { f: (n) => n ** 1.5, lower: [(n) => n, () => 1], grid: POLY },
  "n2": { f: (n) => n * n, lower: [(n) => n, (n) => n * L(n), () => 1], grid: POLY },
  "n2logn": { f: (n) => n * n * L(n), lower: [(n) => n * n, (n) => n], grid: POLY },
  "n3": { f: (n) => n ** 3, lower: [(n) => n * n, (n) => n], grid: "cube" },
  "2n": { f: (n) => 2 ** n, lower: [(n) => n, () => 1, (n) => n * n], grid: EXP },
  "bn": { f: null, lower: [(n) => n, () => 1], grid: EXP },
  "fact": { f: fact, lower: [(n) => n, () => 1], grid: FACT }
};
export const V2_CLASSES = ["1", "logn", "n", "nlogn", "n2", "n3", "2n"];     // what v2 can name at all

export function makeCase(rng, maxTerm = 1.5) {
  const keys = Object.keys(TRUTH), key = keys[Math.floor(rng() * keys.length)], T = TRUTH[key];
  const pick = (a) => a[Math.floor(rng() * a.length)], logU = (a, b) => a * Math.pow(b / a, rng());
  const N = pick([3, 4, 5, 6, 6, 7, 8]);
  let ns;
  if (T.grid === POLY) { const a = pick([10, 50, 100, 100, 1000, 1000, 2000]); ns = Array.from({ length: N }, (_, i) => a * 2 ** i); }
  else if (T.grid === "cube") { const a = pick([8, 16, 20]); ns = Array.from({ length: N }, (_, i) => Math.round(a * 1.6 ** i)); }
  else if (T.grid === FACT) ns = Array.from({ length: N }, (_, i) => 4 + i);
  else { const a = pick([8, 10, 12]), s = pick([1, 2, 2]); ns = Array.from({ length: N }, (_, i) => a + s * i); }
  const base = key === "bn" ? pick([1.3, 1.4656, 1.618, 3]) : 2;
  const f = T.f || ((n) => base ** n);
  const c = logU(0.3, 30), mid = ns[Math.floor(N / 2)];
  // each smaller term is 3% to maxTerm (1.5 = 150%) of the leading term at the middle size. Around 1.5 it is
  // dominant early on and beaten later; at 20 or 100 it still dwarfs the leading term at the largest size.
  const terms = T.lower.filter(() => rng() < 0.45).map((g) => ({ g, d: c * f(mid) / g(mid) * logU(0.03, maxTerm) }));
  const truth = (n) => c * f(n) + terms.reduce((s, t) => s + t.d * t.g(n), 0);
  const noise = pick([0, 0, 0.002, 0.01, 0.03, 0.08]);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const points = ns.map((n) => { const y = truth(n) * Math.exp(noise * gauss()); return { n, ops: noise === 0 ? Math.max(1, Math.round(y)) : y }; });
  return { key, base, truth, noise, points, terms: terms.length, nMax: ns[N - 1], step: ns[N - 1] - ns[N - 2], grid: T.grid };
}

const norm = (fit) => { const k = fit.best.key; return k === "nk" ? "nk" : k; };
export function score(A, { cases = 4000, seed = 1, only = null, maxTerm = 1.5 } = {}) {
  const rng = makeRng("synthetic-" + seed), rows = [];
  for (let i = 0; i < cases; i++) {
    const cs = makeCase(rng, maxTerm); if (only && !only.includes(cs.key)) continue;
    const fit = A.fitSeries(cs.points, "ops");
    const farN = cs.grid === POLY || cs.grid === "cube" ? cs.nMax * 4 : cs.nMax + 2 * cs.step;
    const pred = fit ? A.predictAt(fit, farN) : NaN;
    rows.push({ N: cs.points.length, key: cs.key, got: fit ? norm(fit) : null, conf: fit ? fit.confidence : 0, ok: !!fit && norm(fit) === cs.key, noise: cs.noise, terms: cs.terms, err: Math.abs(Math.log(pred / cs.truth(farN))) });
  }
  return rows;
}
export function summary(rows) {
  const acc = (r) => r.length ? r.filter((x) => x.ok).length / r.length : NaN;
  const med = (a) => { const b = a.filter((x) => x === x).sort((x, y) => x - y); return b[b.length >> 1]; };
  let ece = 0; const bins = [];
  for (let b = 0; b < 10; b++) { const r = rows.filter((x) => Math.min(9, Math.floor(x.conf * 10)) === b); if (!r.length) continue; const c = r.reduce((s, x) => s + x.conf, 0) / r.length; ece += r.length / rows.length * Math.abs(c - acc(r)); bins.push([c, acc(r), r.length]); }
  const sure = rows.filter((x) => x.conf >= 0.9);
  return { n: rows.length, accuracy: acc(rows), pure: acc(rows.filter((r) => !r.terms)), withTerms: acc(rows.filter((r) => r.terms)), quiet: acc(rows.filter((r) => r.noise <= 0.002)), noisy: acc(rows.filter((r) => r.noise >= 0.03)),
    calibrationError: ece, sureShare: sure.length / rows.length, wrongWhenSure: 1 - acc(sure), forecastWithin10: rows.filter((r) => r.err < Math.log(1.1)).length / rows.length, medianForecastErr: Math.exp(med(rows.map((r) => r.err))) - 1, bins };
}

if (path.resolve(process.argv[1] || "") === path.resolve(import.meta.filename)) {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i < 0 ? d : Number(args[i + 1]); };
  const roots = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] || "").match(/^--(cases|seed|max-term)$/)); if (!roots.length) roots.push(path.join(import.meta.dirname, ".."));
  const pct = (x) => (100 * x).toFixed(1) + "%";
  for (const root of roots) {
    const A = await import(pathToFileURL(path.join(path.resolve(root), "src/analysis/analysis-entry.js")).href);
    console.log("\n### " + root);
    for (const [name, only] of [["all classes", null], ["only classes v2 can name", V2_CLASSES]]) {
      const rows = score(A, { cases: opt("cases", 4000), seed: opt("seed", 1), only, maxTerm: opt("max-term", 1.5) }), s = summary(rows);
      console.log(`${name} (${s.n} cases): right ${pct(s.accuracy)} | pure ${pct(s.pure)} | with smaller terms ${pct(s.withTerms)} | quiet ${pct(s.quiet)} | noisy ${pct(s.noisy)}`);
      console.log(`   says >=90% sure in ${pct(s.sureShare)}, and is wrong ${pct(s.wrongWhenSure)} of those | calibration error ${pct(s.calibrationError)} | forecast (4x out) within 10%: ${pct(s.forecastWithin10)}, median miss ${pct(s.medianForecastErr)}`);
      if (args.includes("--verbose")) { const by = {}; for (const r of rows) { (by[r.key] = by[r.key] || { n: 0, ok: 0, got: {} }).n++; if (r.ok) by[r.key].ok++; else by[r.key].got[r.got] = (by[r.key].got[r.got] || 0) + 1; } for (const [k, v] of Object.entries(by)) console.log("     " + k.padEnd(8), pct(v.ok / v.n).padStart(7), "misread as", JSON.stringify(v.got)); console.log("     calibration [said, was, count]:", s.bins.map((b) => `${b[0].toFixed(2)}→${b[1].toFixed(2)} (${b[2]})`).join("  ")); }
    }
  }
}
