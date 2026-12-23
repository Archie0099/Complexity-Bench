// Builds the AI request from MEASURED FACTS ONLY. By construction it never includes the user's source
// code or the API key (it copies a fixed allow-list of fields), and the system prompt pins the model to
// EXPLAIN, never to recompute or contradict, the measured verdict. Pure; unit-tested.

export const SYSTEM_PROMPT =
  "You are an assistant embedded in \"Complexity Bench\", an empirical algorithmic-complexity benchmark. " +
  "The numbers you are given are MEASURED ground truth, produced by running the algorithm on growing inputs and fitting growth formulas. " +
  "Your job is to EXPLAIN, in 2 to 4 short sentences for a curious learner, WHY the measured growth class makes sense. " +
  "Do NOT recompute, second-guess, or contradict the measured class; treat it as correct. " +
  "Be concrete and plain; skip hedging and jargon. This is empirical evidence, not a formal proof, so never claim more certainty than \"measured\".";

// Only these measured fields are ever sent: no source code, no key, nothing executable.
function stripFacts(facts) {
  const pick = (s) => ({
    name: s.label,
    measuredClass: s.classLabel,
    fittedFormula: s.formula || null,
    costMultiplier: s.step && isFinite(s.step.factor) ? { whenever: s.step.exponential ? "n increases by 1" : "n doubles", times: Number(s.step.factor.toPrecision(3)) } : null,
    confidence: Math.round((s.confidence || 0) * 100) + "%",
    runnerUp: s.runnerUp ? s.runnerUp.label : null,
    textbookExpectation: s.expected || null,
    agreement: s.agreement || null,
    amortizedPerOp: s.amortizedPerOp || null,
    inputShape: s.inputShape || null
  });
  const out = { metric: facts.metric, series: (facts.series || []).map(pick) };
  if (facts.compare) out.comparison = facts.compare;
  return out;
}

export function buildInsightPrompt(facts) {
  const user =
    "Here are the measured results to explain (JSON):\n\n" +
    JSON.stringify(stripFacts(facts), null, 2) +
    "\n\nExplain the measured growth in 2 to 4 short sentences for a learner. Do not restate the JSON.";
  return { system: SYSTEM_PROMPT, user };
}
