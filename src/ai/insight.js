import { offlineInsight } from "./offline.js";
import { buildInsightPrompt } from "./prompt.js";
import { askModel } from "./client.js";
import { MODEL_CHOICES, DEFAULT_MODEL } from "../shared/constants.js";

// The AI insight panel. Offline-first: the deterministic explanation always shows immediately; if a
// key is present, "Explain with AI" streams a model's explanation of the SAME measured result and
// falls back to the offline text on any error. The verdict is never touched by this layer.

let curFacts = null, curKey = "", reqId = 0, aiPrefs = null, savePrefsFn = null, abortCtl = null;
let host, card, keyInput, modelSel, explainBtn, badge, textEl, remember;

export function setupAI(opts) {
  aiPrefs = (opts && opts.prefs) || {};
  savePrefsFn = (opts && opts.savePrefs) || (() => {});
  card = document.getElementById("ai-card");
  host = document.getElementById("ai-host");
  if (!card || !host) return;
  host.innerHTML =
    '<p class="ai-text" id="ai-text" aria-live="polite"></p>' +
    '<details class="more" id="ai-more"><summary>Ask AI to explain it (needs your own API key)</summary>' +
      '<div class="ai-form">' +
        '<div><label for="ai-key">API key</label><input type="password" id="ai-key" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"></div>' +
        '<div><label for="ai-model">Model</label><select id="ai-model"></select></div>' +
        '<button class="btn btn-ghost" id="ai-explain" type="button" disabled>Explain</button>' +
      "</div>" +
      '<label class="check"><input type="checkbox" id="ai-remember"><span>Remember the key in this browser</span></label>' +
      '<p class="hint">Only the measured results are sent, never your code. The verdict stays the measured one. Works with an Anthropic API key, which is sent to Anthropic with the request and nowhere else.</p>' +
    "</details>";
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
  // The page re-renders on theme/axis changes too; the same facts must not wipe an AI answer.
  const key = JSON.stringify(facts);
  if (key === curKey && facts) return;
  curKey = key; curFacts = facts;
  // New facts: whatever is still streaming explains the OLD result, so cut it off and ignore its tail.
  reqId++; if (abortCtl) { abortCtl.abort(); abortCtl = null; }
  if (!textEl) return;
  textEl.textContent = offlineInsight(facts);
  badge.textContent = "offline explanation"; badge.className = "ai-badge";
  if (explainBtn) explainBtn.disabled = !facts;
}

async function explain() {
  if (!curFacts) return;
  const key = (keyInput.value || "").trim();
  if (!key) { keyInput.focus(); return; }
  if (abortCtl) abortCtl.abort();
  abortCtl = new AbortController();
  const mine = ++reqId, current = () => mine === reqId;
  const { system, user } = buildInsightPrompt(curFacts);
  badge.textContent = "AI is writing…"; badge.className = "ai-badge live"; textEl.textContent = "";
  explainBtn.disabled = true;
  let started = false;
  try {
    await askModel({
      apiKey: key, model: modelSel.value, system, user, signal: abortCtl.signal,
      onDelta: (t) => { if (!current()) return; if (!started) { textEl.textContent = ""; started = true; } textEl.textContent += t; }
    });
    if (!current()) return;
    badge.textContent = "written by AI"; badge.className = "ai-badge live";
  } catch (e) {
    if (!current()) return;
    textEl.textContent = offlineInsight(curFacts);
    badge.textContent = /401|403/.test(e && e.message) ? "that key was not accepted" : /429/.test(e && e.message) ? "rate limited, try again shortly" : "AI is unavailable, showing the offline text"; badge.className = "ai-badge";
  } finally {
    if (current()) explainBtn.disabled = false;
  }
}
