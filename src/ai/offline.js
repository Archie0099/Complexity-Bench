// The deterministic explanation: always available, no key, no network, never throws. It names only the
// measured class (facts.series[].classLabel) as THE class. This is both the default and the fallback.

const aiWord = { ops: ["operations", "grew"], time: ["the time taken", "grew"], space: ["the memory used", "grew"] };
function aiTimes(r) { if (!isFinite(r)) return "beyond counting"; const v = r >= 100 ? Math.round(r).toLocaleString("en-US") : r >= 10 ? String(Math.round(r)) : String(Number(r.toFixed(1))); return v + "×"; }

function aiAbout(s, metric) {
  if (s.note) return `${s.label}: ${s.classLabel === "—" ? "no growth class yet" : s.classLabel}, because ${s.note}.`;
  const [noun] = aiWord[metric] || aiWord.ops, out = [];
  if (s.about) out.push(s.about);
  if (s.growthRatio && isFinite(s.growthRatio.yRatio)) out.push(`Here n went up ${aiTimes(s.growthRatio.nRatio)} and ${noun} went up ${aiTimes(s.growthRatio.yRatio)}, which is the mark of ${s.classLabel}.`);
  else out.push(`It was measured as ${s.classLabel}.`);
  if (s.amortizedPerOp) out.push(`Shared out over the operations, each costs ${s.amortizedPerOp} on average.`);
  if (s.expected && s.agreement === "diff") out.push(`The textbook says ${s.expected}, so look at the input shape and the range of sizes.`);
  return out.join(" ");
}

export function offlineInsight(facts) {
  if (!facts || !facts.series || !facts.series.length) return "Run something to see it explained.";
  const list = facts.series, sameAlgorithm = list.length > 1 && list.every((s) => s.about && s.about === list[0].about);
  if (sameAlgorithm) return list[0].about + "\n\nSame code, different inputs: " + list.map((s) => `${s.label.toLowerCase()} gives ${s.classLabel}`).join(", ") + ".";
  if (list.length > 1) return list.map((s) => `${s.label} (${s.classLabel}). ${s.about || s.note || ""}`.trim()).join("\n\n");
  return aiAbout(list[0], facts.metric);
}
