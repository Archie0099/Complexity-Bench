import { offlineInsight } from "./offline.js";
import { buildInsightPrompt } from "./prompt.js";
import { callClaude } from "./client.js";
import { MODEL_CHOICES, DEFAULT_MODEL } from "../shared/constants.js";

// The AI insight panel. Offline-first: the deterministic explanation always shows immediately; if a
// key is present, "Explain with AI" streams a Claude explanation of the SAME measured result and
// falls back to the offline text on any error. The verdict is never touched by this layer.

let curFacts = null, aiPrefs = null, savePrefsFn = null, abortCtl = null;
let host, card, keyInput, modelSel, explainBtn, badge, textEl, remember;

export function setupAI(opts) {
  aiPrefs = (opts && opts.prefs) || {};
  savePrefsFn = (opts && opts.savePrefs) || (() => {});
  card = document.getElementById("ai-card");
  host = document.getElementById("ai-host");
  if (!card || !host) return;
  card.hidden = false;
  host.innerHTML =
    '<div class="ai-actions">' +
      '<button class="btn btn-ghost btn-sm" id="ai-explain" type="button" disabled>Explain with AI</button>' +
      '<select id="ai-model" class="ai-model" aria-label="AI model"></select>' +
    "</div>" +
    '<span class="ai-badge" id="ai-badge">offline explanation</span>' +
    '<div class="ai-text" id="ai-text" aria-live="polite">Run a benchmark to see an explanation of the measured growth.</div>' +
    '<div class="ai-key-row">' +
      '<input type="password" id="ai-key" autocomplete="off" spellcheck="false" placeholder="Anthropic API key (sk-ant-…) - optional, stays on this device">' +
      '<label class="check" style="margin:0;align-items:center"><input type="checkbox" id="ai-remember"><span>Remember on this device</span></label>' +
    "</div>" +
    '<p class="hint">With no key the offline explanation always works. A key streams a Claude explanation of the <b>same measured result</b> - it never changes the verdict, and the key is never put in a saved run, a share link, or the prompt.</p>';
  badge = document.getElementById("ai-badge"); textEl = document.getElementById("ai-text");
  explainBtn = document.getElementById("ai-explain"); keyInput = document.getElementById("ai-key");
  modelSel = document.getElementById("ai-model"); remember = document.getElementById("ai-remember");

  MODEL_CHOICES.forEach((m) => { const o = document.createElement("option"); o.value = m.id; o.textContent = m.label; modelSel.appendChild(o); });
  modelSel.value = aiPrefs.model || DEFAULT_MODEL;
  if (aiPrefs.apiKey) { keyInput.value = aiPrefs.apiKey; remember.checked = true; }

  modelSel.addEventListener("change", () => { aiPrefs.model = modelSel.value; if (remember.checked) savePrefsFn(aiPrefs); });
  remember.addEventListener("change", () => {
    if (remember.checked) { aiPrefs.apiKey = keyInput.value.trim(); aiPrefs.model = modelSel.value; }
    else { delete aiPrefs.apiKey; }
    savePrefsFn(aiPrefs);
  });
  keyInput.addEventListener("input", () => { if (remember.checked) { aiPrefs.apiKey = keyInput.value.trim(); savePrefsFn(aiPrefs); } });
  explainBtn.addEventListener("click", explain);
}

// Called after every run with the measured facts. Shows the offline explanation instantly.
export function presentInsight(facts) {
  curFacts = facts;
  if (!textEl) return;
  textEl.textContent = offlineInsight(facts);
  badge.textContent = "offline explanation"; badge.className = "ai-badge";
  if (explainBtn) explainBtn.disabled = !facts;
}

async function explain() {
  if (!curFacts) return;
  const key = (keyInput.value || "").trim();
  if (!key) { textEl.textContent = offlineInsight(curFacts) + "\n\n(Add an Anthropic API key above to stream an AI explanation.)"; return; }
  if (abortCtl) abortCtl.abort();
  abortCtl = new AbortController();
  const { system, user } = buildInsightPrompt(curFacts);
  badge.textContent = "AI - generating…"; badge.className = "ai-badge live"; textEl.textContent = "";
  explainBtn.disabled = true;
  let started = false;
  try {
    await callClaude({
      apiKey: key, model: modelSel.value, system, user, signal: abortCtl.signal,
      onDelta: (t) => { if (!started) { textEl.textContent = ""; started = true; } textEl.textContent += t; }
    });
    badge.textContent = "AI-generated · explains the measured result"; badge.className = "ai-badge live";
  } catch (e) {
    textEl.textContent = offlineInsight(curFacts);
    badge.textContent = "offline explanation (AI unavailable)"; badge.className = "ai-badge";
  } finally {
    explainBtn.disabled = false;
  }
}
