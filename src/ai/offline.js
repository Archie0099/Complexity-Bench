// Deterministic, offline insight generator. This is BOTH the default (no API key) AND the safety
// net (no network / refusal / error). It is pure (no DOM, no network), never throws, and never
// names a growth class different from the measured verdict - it only ever reports facts.series[].classLabel
// as THE class. Unit-tested under Node.

function aiNum(v) {
  if (!isFinite(v)) return "∞";
  const a = Math.abs(v);
  if (a >= 1e12) return (v / 1e12).toFixed(1) + "T";
  if (a >= 1e9) return (v / 1e9).toFixed(1) + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(1) + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(1) + "k";
  return String(Math.round(v * 100) / 100);
}
function aiRatio(r) { if (!isFinite(r)) return "∞"; return r >= 10 ? String(Math.round(r)) : r.toFixed(1); }

export function offlineInsight(facts) {
  if (!facts || !facts.series || !facts.series.length) return "Run a benchmark to see an explanation of the measured growth.";
  const noun = facts.metric === "ops" ? "operations" : facts.metric === "time" ? "time" : "memory";
  const lines = [];
  facts.series.forEach((s) => {
    let line = `${s.label}: measured ${noun} grow like ${s.classLabel} (empirical exponent k≈${(s.k ?? 0).toFixed(2)}`;
    if (s.kCI && isFinite(s.kCI[0])) line += `, 95% CI ${s.kCI[0].toFixed(2)}-${s.kCI[1].toFixed(2)}`;
    line += `; ${Math.round((s.confidence || 0) * 100)}% model confidence).`;
    if (s.expected) {
      if (s.agreement === "agree") line += ` That matches the textbook ${s.expected}.`;
      else if (s.agreement === "close") line += ` That is one class away from the textbook ${s.expected} - neighbouring classes are hard to separate empirically.`;
      else line += ` That differs from the textbook ${s.expected}; the input shape or the size range is the likely cause.`;
    }
    if (s.growthRatio && isFinite(s.growthRatio.yRatio)) line += ` Across the range the input grew ${aiRatio(s.growthRatio.nRatio)}× and ${noun} grew ${aiRatio(s.growthRatio.yRatio)}× - the fingerprint of ${s.classLabel}.`;
    if (s.amortizedPerOp) line += ` Spread over the operations, each one is ${s.amortizedPerOp} amortized.`;
    if (s.betweenClasses) line += ` The data actually prefers a free exponent of ${(s.freeK ?? s.k ?? 0).toFixed(2)}, so the true growth may sit between named classes.`;
    if (s.forecast) {
      line += ` At n=${aiNum(s.forecast.atN)} expect ≈ ${aiNum(s.forecast.value)}${facts.metric === "time" ? " ms" : ""}${s.forecast.intractable ? " (intractable)" : ""}`;
      if (s.forecast.usedFree) line += ` (extrapolated with the measured exponent, not the named class)`;
      line += ".";
    }
    lines.push(line);
  });
  if (facts.compare) {
    const c = facts.compare;
    if (c.scalesBetter && c.scalesBetter !== "tie") { const w = c.scalesBetter === "A" ? facts.series[0] : facts.series[1]; if (w) lines.push(`${w.label} scales better - it has the lower measured exponent.`); }
    if (c.crossN) lines.push(`The two series cross over near n=${aiNum(c.crossN)}.`);
  }
  lines.push("This is measured behaviour - strong evidence of the growth class, not a formal proof.");
  return lines.join(" ");
}
