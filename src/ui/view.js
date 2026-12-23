import { fitSeries, whyNoFit, diagnose, agreement, plainReading, formulaText, forecast, perOpSeries, compareSeries, rankSeries, growthStep } from "../analysis/analysis-entry.js";
import { expectationFor, SHAPE_LABEL } from "./config.js";
import { escapeHtml, fmtSI, fmtMs, fmtInt, fmtCount, fmtDuration } from "./format.js";

// Results -> HTML strings. Pure (no DOM), so what the reader is told can be unit-tested directly.
//   run = { series, results, mode, trials, seed }

export const METRIC_WORD = { ops: "operations", time: "time", space: "memory" };
export function valueText(v, metric) { return metric === "time" ? fmtMs(v) : fmtSI(v) + (metric === "ops" ? " ops" : " cells"); }
const pctText = (x) => (x > 0.995 && x < 1 ? ">99" : Math.round(x * 100)) + "%";

export function fitAll(run, metric) { return run.results.map((r) => fitSeries(r.points, metric)); }

function matchLine(fit, key, exp, metric, r) {
  if (!exp) return "";
  const a = agreement(fit ? fit.best : key, exp), row = (cls, mark, text) => '<p class="agree ' + cls + '"><span class="mark" aria-hidden="true">' + mark + "</span><span>" + text + "</span></p>";
  if (a === "agree") return row("ok", "✓", "Matches the expected " + exp.label + ".");
  // Timings of linear work really do creep upwards on real hardware; the operation count settles it.
  const ops = metric === "time" && r ? fitSeries(r.points, "ops") : null;
  if (ops && agreement(ops.best, exp) === "agree") return row("close", "≈", "The operation count is " + ops.best.label + ", as expected. Real time often climbs a little faster than the work, because big inputs no longer fit in the processor's fast memory.");
  if (a === "close") return row("close", "≈", "Next door to the expected " + exp.label + ". These two are hard to tell apart by measuring.");
  return row("diff", "≠", "Not the expected " + exp.label + ". Check the input shape and the range of sizes.");
}

export function verdictHtml(run, i, fit, metric) {
  const s = run.series[i], r = run.results[i], exp = expectationFor(s, metric), color = "var(--s" + (s.slot + 1) + ")";
  const open = '<div class="verdict" style="--accent:' + color + '">', shape = s.dist && s.dist !== "random" && !s.custom ? " · " + escapeHtml(SHAPE_LABEL[s.dist] || s.dist).toLowerCase() + " input" : "";
  const head = '<p class="verdict-label"><span class="tag">' + escapeHtml(s.label) + "</span> · " + METRIC_WORD[metric] + shape + "</p>";
  if (!fit) {
    const why = whyNoFit(r, metric);
    return open + head + '<p class="bigO">' + (why.key ? '<span class="approx">≈</span>' : "") + why.classLabel + '</p><p class="plain">' + capital(escapeHtml(why.note)) + ".</p>" + (why.key ? matchLine(null, why.key, exp, metric) : "") + "</div>";
  }
  const P = [open, '<div class="v-main">', head, '<p class="bigO"><span class="approx">≈</span>' + escapeHtml(fit.best.label) + "</p>"];
  P.push('<p class="plain">' + escapeHtml(plainReading(fit)) + "</p>");
  if (s.amortized && metric === "ops") { const per = fitSeries(perOpSeries(r.points), "ops"); if (per) P.push('<p class="plain">Spread over the n operations, each one costs <b>' + per.best.label + "</b> on average.</p>"); }
  P.push(matchLine(fit, null, exp, metric, r) + '</div><div class="v-side">');
  const unit = metric === "time" ? "ms" : metric === "ops" ? "operations" : "memory", fc = forecast(fit);
  P.push('<dl class="facts"><div><dt>Formula</dt><dd>' + unit + " ≈ " + escapeHtml(formulaText(fit)) + "</dd></div>");
  P.push("<div><dt>At n = " + fmtSI(fc.atN) + "</dt><dd" + (fc.intractable ? ' class="warn"' : "") + ">≈ " + valueText(fc.value, metric) + (fc.intractable ? ", hopeless" : isFinite(fc.rel) && fc.rel > 0.02 ? ' <span class="faint">(' + valueText(fc.lo, metric) + " to " + valueText(fc.hi, metric) + ")</span>" : "") + "</dd></div></dl>");
  P.push('<details class="why"><summary>How sure is this?</summary>' + candidatesHtml(fit) + "</details></div></div>");
  return P.join("");
}
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function candidatesHtml(fit) {
  const rows = fit.ranking.filter((c, i) => i < 4 && (i === 0 || c.weight > 0.005)).map((c, i) => '<li><span class="cand">' + escapeHtml(c.label) + '</span><span class="bar"><i style="width:' + Math.max(1, Math.round(c.weight * 100)) + '%"></i></span><span class="num">' + pctText(c.weight) + "</span></li>").join("");
  const ci = fit.exponentCI, few = fit.n < 5 ? " With only " + fit.n + " sizes, smaller terms can't be ruled out: 5 or more is better." : "";
  return '<ul class="cands">' + rows + '</ul><p class="hint">The chance that each class is the true one, given these ' + fit.n + " points. The curve misses them by " + (fit.typicalMiss < 0.0005 ? "under 0.1%" : (100 * fit.typicalMiss).toFixed(fit.typicalMiss < 0.1 ? 1 : 0) + "%") + " on average. Straight-line slope on log-log axes: " + fit.exponent.toFixed(2) + (isFinite(ci[0]) ? " (95% range " + ci[0].toFixed(2) + " to " + ci[1].toFixed(2) + ")" : "") + "." + few + "</p>";
}

// Several series: a ranked table instead of a wall of cards.
export function rankingHtml(run, fits, metric) {
  const order = rankSeries(fits), missing = run.series.map((_, i) => i).filter((i) => !fits[i]);
  const row = (i, rank) => {
    const s = run.series[i], r = run.results[i], f = fits[i], why = f ? null : whyNoFit(r, metric), last = r.points[r.points.length - 1], exp = expectationFor(s, metric);
    const a = f ? (exp ? agreement(f.best, exp) : null) : why.key && exp ? agreement(why.key, exp) : null, g = f ? growthStep(f) : null;
    return '<tr class="verdict" style="--accent:var(--s' + (s.slot + 1) + ')"><td class="rank">' + (rank || "–") + '</td><th scope="row"><span class="swatch dot"></span>' + escapeHtml(s.label) + '</th><td class="cls">' + escapeHtml(f ? f.best.label : why.classLabel) + "</td><td>" +
      (a === "agree" ? '<span class="agree ok">✓<span class="sr-only"> matches</span></span>' : a ? '<span class="agree ' + (a === "close" ? "close" : "diff") + '">' + escapeHtml(exp.label) + "</span>" : "") + "</td><td>" +
      (f ? pctText(f.confidence) : "") + "</td><td>" + (g ? (f.best.key === "1" ? "flat" : "×" + (g.factor >= 100 ? fmtSI(g.factor) : g.factor.toFixed(g.factor < 10 ? 1 : 0)) + (g.exponential ? " per +1" : "")) : escapeHtml(why.note)) + "</td><td>" + (last ? valueText(last[metric], metric) + ' <span class="faint">at ' + fmtSI(last.n) + "</span>" : "—") + "</td></tr>";
  };
  return '<div class="table-scroll"><table class="data ranking"><thead><tr><th>#</th><th>' + (run.dist === "all" ? "Input shape" : "Algorithm") + "</th><th>Grows like</th><th>Textbook</th><th>Sure</th><th>When n doubles</th><th>Largest run</th></tr></thead><tbody>" + order.map((o) => row(o.i, o.rank)).join("") + missing.map((i) => row(i, 0)).join("") + "</tbody></table></div>";
}

// One or two sentences on who wins, and where.
export function compareText(run, fits, metric) {
  const order = rankSeries(fits); if (order.length < 2) return "";
  const name = (i) => "<b>" + escapeHtml(run.series[i].label) + "</b>", top = order.filter((o) => o.rank === order[0].rank);
  const better = metric === "time" ? "is faster" : metric === "space" ? "uses less memory" : "does fewer operations";
  if (run.series.length === 2) {
    const c = compareSeries(fits[0], fits[1], run.results[0].points, run.results[1].points, metric), w = (x) => (x === "A" ? 0 : 1);
    let s = c.scalesBetter === "tie" ? "Both scale the same way (" + escapeHtml(fits[0].best.label) + ")." : name(w(c.scalesBetter)) + " scales better.";
    if (c.fasterAtMax === "tie") s += " They are level at the largest shared size.";
    else if (c.fasterAtMax) s += " At the largest shared size " + (c.fasterAtMax === c.scalesBetter ? "it" : name(w(c.fasterAtMax))) + " " + better + ".";
    if (c.crossN) s += " The lead changes hands around n = " + fmtInt(c.crossN) + ".";
    else if (c.crossBeyond) s += " By these formulas, " + name(w(c.scalesBetter)) + " overtakes near n = " + fmtSI(c.crossBeyond) + ".";
    return s;
  }
  if (top.length === order.length) return "All of them scale the same way (" + escapeHtml(order[0].fit.best.label) + "), so only the constant factor separates them.";
  const say = (group, word) => { const l = group.map((o) => name(o.i)); return (l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l[l.length - 1] + " scale " : l[0] + " scales ") + word + " (" + escapeHtml(group[0].fit.best.label) + ")"; };
  return say(top, "best") + "; " + say(order.filter((o) => o.rank === order[order.length - 1].rank), "worst") + ".";
}

export function diagnosticsHtml(run, fits, metric) {
  if (run.series.length > 1) return "";
  const r = run.results[0], flags = fits[0] ? diagnose(r.points, metric, fits[0]).flags : [];
  if (r.countStopped) flags.unshift({ msg: "Counting ran out of stack at n = " + fmtInt(r.countStopped) + ", because it makes every call a little bigger. The count stops there; the times are complete." });
  if (r.fellBack) flags.unshift({ msg: "Your code never reached its count() call, so its operations were counted automatically instead." });
  // Work the counter knows nothing about shows up on the clock: warn when time clearly outgrows the count.
  const clock = metric === "ops" && r.counting === "auto" && fits[0] ? fitSeries(r.points, "time") : null;
  if (clock && clock.exponent > fits[0].exponent + 0.3 && agreement(clock.best, fits[0].best) === "diff") flags.unshift({ msg: "The clock tells a different story: time grows like " + clock.best.label + ", faster than the counted operations. Some built-in probably does work the counter does not know about, so trust the Time view here." });
  return flags.map((f) => '<div class="diag"><span class="diag-ic" aria-hidden="true">!</span><span>' + escapeHtml(f.msg) + (f.suggest ? ' <button type="button" class="linkbtn" data-suggest="' + f.suggest + '">Add it and re-run</button>' : "") + "</span></div>").join("");
}

export function tableHtml(run) {
  const many = run.series.length > 1, ns = [...new Set(run.results.flatMap((r) => r.points.map((p) => p.n)))].sort((a, b) => a - b), cell = (p, k) => (!p || !(p[k] > 0) ? "—" : k === "time" ? fmtMs(p.time) : fmtCount(p[k]));
  const cols = many ? ["ops", "time"] : ["ops", "time", "space"], word = { ops: "operations", time: "time", space: "memory" };
  const head = many ? '<tr><td></td>' + run.series.map((s) => '<th scope="col" colspan="2"><span class="swatch dot" style="--accent:var(--s' + (s.slot + 1) + ')"></span>' + escapeHtml(s.label) + "</th>").join("") + "</tr><tr><th>n</th>" + run.series.map(() => cols.map((c) => "<th>" + word[c] + "</th>").join("")).join("") + "</tr>" : "<tr><th>n</th>" + cols.map((c) => "<th>" + word[c] + "</th>").join("") + "</tr>";
  const body = ns.map((n) => "<tr><td>" + fmtInt(n) + "</td>" + run.results.map((r) => { const p = r.points.find((q) => q.n === n); return cols.map((c) => "<td>" + cell(p, c) + "</td>").join(""); }).join("") + "</tr>").join("");
  return '<table class="data"><caption>Average operation count' + (many ? "" : ", peak extra memory") + " and fastest time at each n.</caption><thead>" + head + "</thead><tbody>" + body + "</tbody></table>";
}

// What was left out, and why. Never drop a size silently.
export function skippedText(run) {
  return run.results.map((r, i) => {
    const s = r.skipped || [], who = run.series.length > 1 ? run.series[i].label + ": " : "", cap = s.filter((x) => x.why === "cap"), slow = s.filter((x) => x.why === "slow"), mem = s.filter((x) => x.why === "memory"), list = (a) => a.map((x) => fmtInt(x.n)).join(", "), out = [];
    if (mem.length) out.push(who + "n = " + list(mem) + " skipped (an input that size would not fit in a browser tab's memory)");
    if (cap.length) out.push(who + "n = " + list(cap) + " skipped (this one explodes, so it is capped)");
    if (slow.length) out.push(who + "n = " + list(slow) + " skipped (one run would take " + (slow[0].ms > 0 ? "about " + fmtDuration(slow[0].ms) : "too long") + ")");
    return out.join("; ");
  }).filter(Boolean).join("; ");
}

// The measured facts the explanation layer works from. Never includes source code.
export function buildFacts(run, fits, metric) {
  const series = run.series.map((s, i) => {
    const f = fits[i], r = run.results[i], exp = expectationFor(s, metric);
    if (!f) { const why = whyNoFit(r, metric); return { label: s.label, classLabel: why.classLabel, note: why.note }; }
    const a = f.data[0], b = f.data[f.n - 1], fc = forecast(f), per = s.amortized && metric === "ops" ? fitSeries(perOpSeries(r.points), "ops") : null, g = growthStep(f);
    return { label: s.label, classLabel: f.best.label, about: s.note || null, inputShape: s.custom ? null : s.dist, formula: formulaText(f), step: { factor: g.factor, exponential: g.exponential }, k: f.exponent, confidence: f.confidence, runnerUp: f.runnerUp ? { label: f.runnerUp.label, weight: f.runnerUp.weight } : null,
      expected: exp ? exp.label : null, agreement: exp ? agreement(f.best, exp) : null, growthRatio: { nRatio: b.n / a.n, yRatio: b.y / a.y }, amortizedPerOp: per ? per.best.label : null, forecast: { atN: fc.atN, value: fc.value, intractable: fc.intractable } };
  });
  const cmp = run.series.length === 2 && fits[0] && fits[1] ? compareSeries(fits[0], fits[1], run.results[0].points, run.results[1].points, metric) : null;
  return { metric, dist: run.dist, mode: run.mode, series, compare: cmp };
}
