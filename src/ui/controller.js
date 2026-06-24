import { getCatalog, runBenchmark } from "../engine/engine-entry.js";
import { fitSeries, bootstrapFit, diagnose, expectedFor, expectedSpaceFor, agreement, plainReading, forecast, perOpSeries, compareSeries, modelByKey, LABELS } from "../analysis/analysis-entry.js";
import { setupAI, presentInsight } from "../ai/insight.js";
import { Chart } from "./chart.js";
import { fmtSI, fmtMs, fmtInt, fmtRatio } from "./format.js";
import { applyTheme, initialTheme, THEMES, THEME_LABELS } from "./theme.js";
import { wireSegGroup, setSegOptions, cssVar } from "./a11y.js";
import { encodeRun, decodeRun, validateShared } from "./share.js";
import { createStore, pickBackend, loadPrefs, savePrefs } from "./persistence.js";
import { DEFAULT_SEED } from "../shared/constants.js";

"use strict";
const REDUCED = (() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();

// ---- engine: catalogue + main-thread fallback runner ----
const CATALOG = getCatalog();
const CAT_BY_ID = {}; CATALOG.forEach((c) => { CAT_BY_ID[c.id] = c; });
const KNOWN_IDS = CATALOG.map((c) => c.id);
const DIST_DEFAULT = [{ value: "random", label: "Random" }, { value: "sorted", label: "Sorted" }, { value: "reversed", label: "Reversed" }, { value: "nearly", label: "Nearly" }];
const DIST_LABEL = { random: "Random", sorted: "Sorted", reversed: "Reversed", nearly: "Nearly", sparse: "Sparse", dense: "Dense" };

// ---- worker: built from the inlined engine bundle; falls back to the main thread ----
let worker = null, workerOK = false;
(function bootWorker() {
  const block = document.getElementById("worker-src");
  const src = block ? block.textContent : "";
  if (!src || !src.trim() || src.indexOf("{{WORKER_SRC}}") >= 0) return;     // dev: no bundle -> main-thread fallback
  try {
    const blob = new Blob([src], { type: "application/javascript" });
    worker = new Worker(URL.createObjectURL(blob));
  } catch { worker = null; }
})();

const byId = (id) => document.getElementById(id);
const el = {
  modeGroup: byId("mode-group"), libControls: byId("lib-controls"), cmpControls: byId("cmp-controls"), cusControls: byId("cus-controls"),
  algoSelect: byId("algo-select"), expectedTag: byId("expected-tag"), algoA: byId("algo-a"), algoB: byId("algo-b"),
  genSrc: byId("gen-src"), algoSrc: byId("algo-src"), mutatesCheck: byId("mutates-check"), expectedSelect: byId("expected-select"),
  distField: byId("dist-field"), distGroup: byId("dist-group"),
  sizesInput: byId("sizes-input"), seedInput: byId("seed-input"), trialsRange: byId("trials-range"), trialsVal: byId("trials-val"),
  runBtn: byId("run-btn"), stopBtn: byId("stop-btn"), progressBar: byId("progress-bar"), status: byId("status"),
  metricGroup: byId("metric-group"), scaleGroup: byId("scale-group"),
  chart: byId("chart"), tooltip: byId("tooltip"), legend: byId("legend"), figCap: byId("fig-cap"),
  verdicts: byId("verdicts"), compareNote: byId("compare-note"), diagnostics: byId("diagnostics"), fitOnLabel: byId("fit-on-label"),
  tableHost: byId("table-host"), measSub: byId("meas-sub"),
  sourceCard: byId("source-card"), sourceHost: byId("source-host"), sourceNote: byId("source-note"),
  exportCsv: byId("export-csv"), exportPng: byId("export-png"),
  themeBtn: byId("theme-btn"), shareBtn: byId("share-btn"), saveBtn: byId("save-btn"),
  savedList: byId("saved-list"), savedEmpty: byId("saved-empty"), exportRuns: byId("export-runs"), importRuns: byId("import-runs"), importFile: byId("import-file"),
  aiCard: byId("ai-card")
};

const chart = new Chart(el.chart, el.tooltip);
const store = createStore(pickBackend());
let prefs = loadPrefs();
let theme = applyTheme(initialTheme(prefs));

const state = {
  mode: "library", metric: "ops", scale: "linear", dist: "random", runDist: "random",
  results: null, seriesMeta: null, partial: {}, running: false, runId: 0, cancelFallback: false
};

// ---- worker dispatch + health check ----
// workerReady resolves once the ping/pong handshake settles (or the worker errors / is absent), so
// the very first auto-run can wait for it instead of falling back to the main thread prematurely.
let resolveWorkerReady;
const workerReady = new Promise((res) => { resolveWorkerReady = res; });
if (worker) {
  worker.onmessage = (ev) => {
    const m = ev.data || {};
    if (m.type === "pong") { workerOK = true; resolveWorkerReady(true); return; }
    if (m.id !== state.runId) return;
    if (m.type === "progress") onProgress(m);
    else if (m.type === "done") onDone(m.results, m.cancelled);
    else if (m.type === "error") onError(m.message);
  };
  worker.onerror = () => { workerOK = false; resolveWorkerReady(false); };
  worker.postMessage({ type: "ping" });
} else {
  resolveWorkerReady(false);
}

// ---- small utilities ----
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
function setStatus(t, cls) { el.status.textContent = t; el.status.className = "status" + (cls ? " " + cls : ""); }
function setProgress(pct) { el.progressBar.classList.toggle("reduced", REDUCED); el.progressBar.style.width = Math.max(0, Math.min(100, pct)) + "%"; }
function currentTrials() { return parseInt(el.trialsRange.value, 10) || 7; }
function currentSeed() { const v = parseInt(el.seedInput.value, 10); return Number.isFinite(v) ? v : DEFAULT_SEED; }
function scaleX() { return state.scale === "loglog"; }
function scaleY() { return state.scale === "logy" || state.scale === "loglog"; }
function metaByKey(key) { for (const m of state.seriesMeta) if (m.key === key) return m; return state.seriesMeta[0]; }
function metricNoun(m) { return m === "ops" ? "operations" : m === "time" ? "time" : "memory"; }
function stamp() { const d = new Date(); const p = (x) => (x < 10 ? "0" : "") + x; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
function downloadText(text, name, mime) {
  const blob = new Blob([text], { type: mime }), url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- populate selects ----
function fillSelect(sel) {
  const byCat = {}, cats = [];
  CATALOG.forEach((c) => { if (!byCat[c.category]) { byCat[c.category] = []; cats.push(c.category); } byCat[c.category].push(c); });
  sel.innerHTML = "";
  cats.forEach((cat) => {
    const og = document.createElement("optgroup"); og.label = cat;
    byCat[cat].forEach((c) => { const o = document.createElement("option"); o.value = c.id; o.textContent = c.name + "  -  " + c.expected; og.appendChild(o); });
    sel.appendChild(og);
  });
}
fillSelect(el.algoSelect); fillSelect(el.algoA); fillSelect(el.algoB);
el.algoSelect.value = "bubble-sort"; el.algoA.value = "merge-sort"; el.algoB.value = "bubble-sort";
el.genSrc.value = "(n) => {\n  // build an input of size n\n  const a = [];\n  for (let i = 0; i < n; i++) a.push((Math.random() * n) | 0);\n  return a;\n}";
el.algoSrc.value = "(input) => {\n  // call count() on each key operation so growth can be measured\n  let max = -Infinity;\n  for (let i = 0; i < input.length; i++) {\n    count();                 // one comparison\n    if (input[i] > max) max = input[i];\n  }\n  return max;\n}";

// ---- segmented controls ----
wireSegGroup(el.modeGroup, "mode", (b) => { state.mode = b.dataset.mode; updateModeUI(); });
wireSegGroup(el.metricGroup, "metric", (b) => { state.metric = b.dataset.metric; applyView(); });
wireSegGroup(el.scaleGroup, "scale", (b) => { state.scale = b.dataset.scale; applyView(); });
// dist group uses delegated handlers so its buttons can be rebuilt per-algorithm (graphs differ)
el.distGroup.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) selectDist(b.dataset.dist); });
el.distGroup.addEventListener("keydown", (e) => {
  const btns = Array.from(el.distGroup.querySelectorAll("button")); const i = btns.indexOf(document.activeElement); if (i < 0) return;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); const n = btns[(i + 1) % btns.length]; n.focus(); selectDist(n.dataset.dist); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); const p = btns[(i - 1 + btns.length) % btns.length]; p.focus(); selectDist(p.dataset.dist); }
});
function selectDist(v) { state.dist = v; Array.from(el.distGroup.querySelectorAll("button")).forEach((b) => b.setAttribute("aria-pressed", b.dataset.dist === v ? "true" : "false")); }

el.trialsRange.addEventListener("input", () => { el.trialsVal.textContent = el.trialsRange.value; });
el.algoSelect.addEventListener("change", () => { updateExpectedTag(); updateDistOptions(); prefillSizes(); renderSource(); });
el.algoA.addEventListener("change", () => { updateDistOptions(); prefillSizes(); renderSource(); });
el.algoB.addEventListener("change", () => { updateDistOptions(); prefillSizes(); renderSource(); });
el.runBtn.addEventListener("click", startRun);
el.stopBtn.addEventListener("click", stopRun);
el.exportCsv.addEventListener("click", exportCSV);
el.exportPng.addEventListener("click", () => chart.exportPNG("complexity-bench-" + stamp() + ".png"));
el.themeBtn.addEventListener("click", cycleTheme);
el.shareBtn.addEventListener("click", doShare);
el.saveBtn.addEventListener("click", doSave);
el.exportRuns.addEventListener("click", async () => downloadText(await store.exportAll(), "complexity-bench-runs-" + stamp() + ".json", "application/json"));
el.importRuns.addEventListener("click", () => el.importFile.click());
el.importFile.addEventListener("change", onImportFile);

// ---- theme ----
function cycleTheme() {
  const i = THEMES.indexOf(theme); theme = applyTheme(THEMES[(i + 1) % THEMES.length]);
  el.themeBtn.textContent = "Theme: " + THEME_LABELS[theme];
  prefs.theme = theme; savePrefs(prefs);
  if (state.results) renderAll(); else chart.draw();
}
el.themeBtn.textContent = "Theme: " + THEME_LABELS[theme];

// ---- dist options (per algorithm) + visibility ----
function activeMetas() {
  if (state.mode === "library") return [CAT_BY_ID[el.algoSelect.value]];
  if (state.mode === "compare") return [CAT_BY_ID[el.algoA.value], CAT_BY_ID[el.algoB.value]];
  return [];
}
function distVisible() { return activeMetas().some((c) => c && c.distAware); }
function distOptionsFor() {
  const metas = activeMetas().filter(Boolean);
  const custom = metas.find((m) => m.dists);
  if (custom) return custom.dists.map((d) => ({ value: d, label: DIST_LABEL[d] || d }));
  return DIST_DEFAULT;
}
function updateDistOptions() {
  el.distField.hidden = !distVisible();
  if (!distVisible()) return;
  const opts = distOptionsFor();
  if (!opts.some((o) => o.value === state.dist)) state.dist = opts[0].value;
  setSegOptions(el.distGroup, "dist", opts);
  selectDist(state.dist);
}
function updateExpectedTag() { const c = CAT_BY_ID[el.algoSelect.value]; if (c) el.expectedTag.textContent = c.expected; }
function prefillSizes() {
  let arr;
  if (state.mode === "library") arr = CAT_BY_ID[el.algoSelect.value].sizes;
  else if (state.mode === "compare") {
    const a = CAT_BY_ID[el.algoA.value], b = CAT_BY_ID[el.algoB.value];
    arr = (a.sizes[a.sizes.length - 1] <= b.sizes[b.sizes.length - 1]) ? a.sizes : b.sizes;
  } else arr = [10000, 20000, 40000, 80000, 160000, 320000];
  el.sizesInput.value = arr.join(", ");
}
function updateModeUI() {
  el.libControls.hidden = state.mode !== "library";
  el.cmpControls.hidden = state.mode !== "compare";
  el.cusControls.hidden = state.mode !== "custom";
  updateExpectedTag(); updateDistOptions(); prefillSizes(); renderSource();
}

// ---- build config + run ----
function parseSizes(str) {
  const seen = {}, out = [];
  (str || "").split(/[\s,]+/).forEach((tok) => { if (!tok) return; const v = parseInt(tok, 10); if (isFinite(v) && v > 0 && !seen[v]) { seen[v] = 1; out.push(v); } });
  out.sort((a, b) => a - b); return out;
}
function buildConfig() {
  const sizes = parseSizes(el.sizesInput.value);
  if (sizes.length < 2) throw new Error("Enter at least 2 input sizes (3 or more gives a real fit).");
  const trials = currentTrials(), seed = currentSeed();
  const dist = distVisible() ? state.dist : "random";
  if (state.mode === "library") {
    const c = CAT_BY_ID[el.algoSelect.value];
    return {
      engineConfig: { tasks: [{ algoId: c.id, key: "A" }], sizes, dist, trials, seed },
      seriesMeta: [{ key: "A", id: c.id, label: c.name, color: cssVar("--signal", "#FFB44C"), marker: "dot", expectedKey: c.expectedKey, spaceKey: c.spaceKey, amortized: c.amortized, custom: false }],
      shareConfig: { mode: "library", tasks: [{ algoId: c.id, key: "A" }], sizes, dist, trials, seed, theme }
    };
  }
  if (state.mode === "compare") {
    const a = CAT_BY_ID[el.algoA.value], b = CAT_BY_ID[el.algoB.value];
    return {
      engineConfig: { tasks: [{ algoId: a.id, key: "A" }, { algoId: b.id, key: "B" }], sizes, dist, trials, seed },
      seriesMeta: [
        { key: "A", id: a.id, label: a.name, color: cssVar("--signal", "#FFB44C"), marker: "dot", expectedKey: a.expectedKey, spaceKey: a.spaceKey, amortized: a.amortized, custom: false },
        { key: "B", id: b.id, label: b.name, color: cssVar("--signal-2", "#46D6C9"), marker: "sq", expectedKey: b.expectedKey, spaceKey: b.spaceKey, amortized: b.amortized, custom: false }
      ],
      shareConfig: { mode: "compare", tasks: [{ algoId: a.id, key: "A" }, { algoId: b.id, key: "B" }], sizes, dist, trials, seed, theme }
    };
  }
  const gen = el.genSrc.value.trim(), run = el.algoSrc.value.trim();
  if (!gen || !run) throw new Error("Provide both a generator and an algorithm.");
  try { new Function("return (" + gen + ");"); new Function("return (" + run + ");"); }
  catch (e) { throw new Error("Syntax error in your code: " + e.message); }
  return {
    engineConfig: { tasks: [{ custom: true, genSrc: gen, runSrc: run, mutates: el.mutatesCheck.checked, key: "A", label: "Your function" }], sizes, dist: "random", trials, seed },
    seriesMeta: [{ key: "A", custom: true, label: "Your function", color: cssVar("--signal", "#FFB44C"), marker: "dot", expectedKey: el.expectedSelect.value || "", spaceKey: "" }],
    shareConfig: { mode: "custom", tasks: [{ custom: true, genSrc: gen, runSrc: run, mutates: el.mutatesCheck.checked }], expectedKey: el.expectedSelect.value || "", sizes, dist: "random", trials, seed, theme }
  };
}
let lastShareConfig = null;

function startRun() {
  if (state.running) return;
  let cfg;
  try { cfg = buildConfig(); } catch (err) { setStatus(err.message, "err"); return; }
  state.running = true; state.runId++; const id = state.runId;
  state.results = null; state.partial = {}; state.runDist = cfg.engineConfig.dist; state.seriesMeta = cfg.seriesMeta;
  lastShareConfig = cfg.shareConfig;
  el.runBtn.disabled = true; el.stopBtn.hidden = false;
  setStatus("Measuring…", ""); setProgress(0); drawPartial();
  if (workerOK) { state.cancelFallback = false; worker.postMessage({ type: "run", id, config: cfg.engineConfig }); }
  else {
    state.cancelFallback = false;
    runBenchmark(cfg.engineConfig, {
      yield: () => new Promise((r) => (window.requestAnimationFrame || window.setTimeout)(r)),
      progress: (p) => { if (id === state.runId) onProgress(p); },
      shouldCancel: () => state.cancelFallback
    }).then((out) => { if (id === state.runId) onDone(out.results, out.cancelled); })
      .catch((err) => { if (id === state.runId) onError(err && err.message ? err.message : String(err)); });
  }
}
function stopRun() { if (!state.running) return; if (workerOK) worker.postMessage({ type: "cancel" }); state.cancelFallback = true; setStatus("Stopping…", ""); }
function onProgress(p) {
  setProgress(p.done / p.total * 100);
  setStatus("n = " + fmtInt(p.n) + "  ·  " + p.label + "  (" + p.done + "/" + p.total + ")", "");
  if (p.point && p.key) { (state.partial[p.key] = state.partial[p.key] || []).push(p.point); drawPartial(); }
}
function onDone(results, cancelled) {
  state.running = false; el.runBtn.disabled = false; el.stopBtn.hidden = true;
  state.results = results; state.partial = {}; setProgress(100);
  const n = (results[0] && results[0].points.length) || 0;
  setStatus(cancelled ? "Stopped - showing partial results." : "Done - " + n + " sizes × " + currentTrials() + " repeats.", cancelled ? "" : "ok");
  renderAll();
}
function onError(msg) { state.running = false; el.runBtn.disabled = false; el.stopBtn.hidden = true; setStatus(msg, "err"); }

// ---- results -> chart ----
function seriesForMetric(metric) {
  return state.results.map((r) => {
    const m = metaByKey(r.key);
    return { key: r.key, label: r.label, color: m.color, marker: m.marker, points: r.points.map((p) => ({ n: p.n, y: p[metric], tLo: p.tLo, tHi: p.tHi, time: p.time, ops: p.ops, space: p.space })) };
  });
}
function refsSingle(fit, points, metric) {
  if (!fit) return [];
  const want = ["1", "logn", "n", "nlogn", "n2"];
  if (fit.best.key === "n3" || fit.best.key === "2n" || fit.best.key === "loglogn") want.unshift(fit.best.key);
  const cByKey = {}; fit.ranking.forEach((rr) => { cByKey[rr.key] = rr.c; });
  const uniq = [...new Set(want)];
  const refs = uniq.map((k) => { const m = modelByKey(k), c = cByKey[k]; return { key: k, label: LABELS[k], color: null, best: k === fit.best.key, fn: (n) => c * Math.exp(m.logBasis(n)) }; });
  // confidence band around the best fit from the bootstrap exponent CI
  const boot = bootstrapFit(points, metric, { seed: currentSeed(), B: 300 });
  if (boot && fit.free && isFinite(boot.kCI[0]) && isFinite(boot.kCI[1])) {
    const c = fit.free.c, lo = boot.kCI[0], hi = boot.kCI[1];
    const bestRef = refs.find((r) => r.best);
    if (bestRef) bestRef.band = { lo: (n) => c * Math.exp(lo * Math.log(n)), hi: (n) => c * Math.exp(hi * Math.log(n)) };
  }
  return refs;
}
function refsCompare(fits) {
  const out = [];
  state.results.forEach((r, i) => {
    const fit = fits[i]; if (!fit) return; const m = metaByKey(r.key), mm = modelByKey(fit.best.key), c = fit.best.c;
    out.push({ key: r.key + "-fit", label: m.label + " fit", color: m.color, best: false, fn: (n) => c * Math.exp(mm.logBasis(n)) });
  });
  return out;
}
let _refAnim = null;
function animateRefs() {
  if (_refAnim) cancelAnimationFrame(_refAnim);
  const t0 = performance.now(), dur = 450;
  (function step(t) { const k = Math.min(1, (t - t0) / dur); chart.setState({ refAlpha: k }); chart.draw(); if (k < 1) _refAnim = requestAnimationFrame(step); })(t0);
}
function drawPartial() {
  const series = state.seriesMeta.map((m) => ({ key: m.key, label: m.label, color: m.color, marker: m.marker, points: (state.partial[m.key] || []).map((p) => ({ n: p.n, y: p[state.metric], tLo: p.tLo, tHi: p.tHi, time: p.time, ops: p.ops, space: p.space })) }));
  chart.setState({ series, refs: [], metric: state.metric, xlog: scaleX(), ylog: scaleY(), refAlpha: 1, emptyMsg: null });
  chart.draw();
}
function applyView() { if (state.results) renderAll(); else { chart.setState({ metric: state.metric, xlog: scaleX(), ylog: scaleY() }); chart.draw(); } }
function renderAll() {
  if (!state.results || !state.results.length) return;
  const metric = state.metric;
  const fits = state.results.map((r) => fitSeries(r.points, metric));
  const series = seriesForMetric(metric);
  const refs = (state.mode === "compare") ? refsCompare(fits) : refsSingle(fits[0], state.results[0].points, metric);
  chart.setState({ series, refs, metric, xlog: scaleX(), ylog: scaleY(), refAlpha: REDUCED ? 1 : 0, emptyMsg: null });
  chart.draw();
  if (!REDUCED && refs.length) animateRefs();
  renderVerdicts(fits);
  renderDiagnostics(fits[0]);
  renderTable();
  renderSource();
  renderLegend(series, refs);
  updateAria(fits);
  el.measSub.textContent = "median of " + currentTrials() + " repeats · seed " + currentSeed();
  presentInsight(buildFacts(fits));
}

// Build the measured-facts payload the AI/offline insight layer explains (no source code, no key).
function buildFacts(fits) {
  const series = state.results.map((r, i) => {
    const fit = fits[i], meta = metaByKey(r.key);
    if (!fit) return { label: r.label, classLabel: state.metric === "space" ? "O(1)" : "-", k: 0, confidence: 1 };
    const exp = currentExpected(meta);
    const ds = fit.data, a = ds[0], b = ds[ds.length - 1];
    let amort = null;
    if (meta.amortized && state.metric === "ops") { const po = fitSeries(perOpSeries(r.points), "ops"); if (po) amort = LABELS[po.best.key]; }
    const fc = forecast(fit);
    return {
      label: r.label, classLabel: LABELS[fit.best.key], k: fit.exponent, kCI: fit.exponentCI,
      confidence: fit.confidence, runnerUp: { label: LABELS[fit.runnerUp.key], weight: fit.runnerUp.weight },
      expected: exp ? exp.label : null, agreement: exp ? agreement(fit.best.key, exp.key) : null,
      quality: fit.quality, growthRatio: { nRatio: b.n / a.n, yRatio: b.y / a.y }, amortizedPerOp: amort,
      betweenClasses: !!(fit.free && fit.free.preferred), freeK: fit.free && fit.free.preferred ? fit.free.k : null,
      forecast: fc ? { atN: fc.atN, value: fc.value, intractable: fc.intractable, usedFree: fc.usedFree } : null
    };
  });
  let compare = null;
  if (state.results.length > 1 && fits[0] && fits[1]) compare = compareSeries(fits[0], fits[1], state.results[0].points, state.results[1].points, state.metric);
  return { metric: state.metric, dist: state.runDist, mode: state.mode, series, compare };
}

// ---- verdict ----
function currentExpected(meta) {
  if (state.metric === "space") {
    if (meta.custom) return meta.spaceKey ? { key: meta.spaceKey, label: LABELS[meta.spaceKey] } : null;
    return expectedSpaceFor({ id: meta.id, spaceKey: meta.spaceKey }, state.runDist);
  }
  if (meta.custom) return meta.expectedKey ? { key: meta.expectedKey, label: LABELS[meta.expectedKey] } : null;
  return expectedFor({ id: meta.id, expectedKey: meta.expectedKey }, state.runDist);
}
function agreeUI(fitKey, exp) {
  if (!exp) return null;
  const a = agreement(fitKey, exp.key);
  if (a === "agree") return { cls: "ok", mark: "✓", text: "Matches the expected " + exp.label + "." };
  if (a === "close") return { cls: "close", mark: "≈", text: "Close to the expected " + exp.label + " - neighbouring classes are hard to separate empirically." };
  return { cls: "diff", mark: "≠", text: "Differs from the expected " + exp.label + ". Check the input shape and the size range." };
}
function buildVerdictBlock(r, fit, meta, two) {
  const div = document.createElement("div"); div.className = "verdict"; div.style.setProperty("--accent", meta.color);
  const exp = currentExpected(meta);
  const fitKey = fit ? fit.best.key : "1";
  const classLabel = fit ? LABELS[fit.best.key] : (state.metric === "space" ? "O(1)" : "-");
  const ag = agreeUI(fitKey, exp);
  const P = [];
  P.push('<div class="verdict-label"><span class="tag">' + (two ? escapeHtml(meta.label) : "Empirical best fit") + "</span>" + (two ? "" : " · " + metricNoun(state.metric)) + "</div>");
  P.push('<div class="bigO"><span class="approx">≈</span>' + classLabel + "</div>");
  let g = '<dl class="verdict-grid">';
  if (fit) {
    const ci = isFinite(fit.exponentCI[0]) ? " <span style=\"color:var(--faint)\">±</span> " : "";
    g += "<dt>Exponent k</dt><dd>" + fit.exponent.toFixed(2) + (isFinite(fit.exponentCI[0]) ? " <span style=\"color:var(--faint);font-size:.85em\">(" + fit.exponentCI[0].toFixed(2) + "-" + fit.exponentCI[1].toFixed(2) + ")</span>" : "") + "</dd>";
    g += "<dt>Confidence</dt><dd>" + Math.round((fit.confidence || 0) * 100) + "%</dd>";
    g += "<dt>Runner-up</dt><dd>" + LABELS[fit.runnerUp.key] + " · " + Math.round((fit.runnerUp.weight || 0) * 100) + "%</dd>";
    if (exp) g += "<dt>Expected</dt><dd>" + exp.label + "</dd>";
    g += "<dt>Data points</dt><dd>" + fit.n + "</dd>";
  } else {
    g += '<dt>Note</dt><dd style="text-align:left">' + (state.metric === "space" ? "no aux space measured (O(1))" : "need ≥3 sizes") + "</dd>";
    if (exp) g += "<dt>Expected</dt><dd>" + exp.label + "</dd>";
  }
  g += "</dl>"; P.push(g);
  if (fit) {
    const q = Math.round(fit.quality * 100);
    P.push('<div class="quality"><div class="qrow"><span>fit quality (log-space)</span><span>' + q + '%</span></div><div class="quality-track"><div class="quality-bar" style="width:' + q + '%"></div></div></div>');
    const pr = plainReading(fit); if (pr) P.push('<p class="plain">' + escapeHtml(pr).replace(/O\([^)]*\)/g, (s) => "<b>" + s + "</b>") + "</p>");
    if (meta.amortized && state.metric === "ops") {
      const perOp = fitSeries(perOpSeries(r.points), "ops");
      if (perOp) P.push('<p class="plain" style="color:var(--muted)">Per operation (total ÷ n): <b>' + LABELS[perOp.best.key] + "</b> amortized.</p>");
    }
    const fc = forecast(fit);
    if (fc) {
      let warn = false, valStr;
      if (state.metric === "time") { valStr = fmtMs(fc.value); warn = fc.value > 60000; }
      else { valStr = fmtSI(fc.value) + (state.metric === "ops" ? " ops" : " units"); warn = fc.value > 1e15; }
      const freeNote = fc.usedFree && fit.free ? " · empirical k≈" + fit.free.k.toFixed(2) : "";
      P.push('<div class="forecast' + (warn || fc.intractable ? " warn" : "") + '"><span>Forecast @ n=' + fmtSI(fc.atN) + freeNote + '</span><span class="fval">≈ ' + valStr + (warn || fc.intractable ? "  (intractable)" : "") + "</span></div>");
    }
  }
  if (ag) P.push('<div class="agree ' + ag.cls + '"><span class="mark">' + ag.mark + "</span><span>" + ag.text + "</span></div>");
  if (state.metric !== "ops") P.push('<div class="verdict-foot">The operation count is the cleanest signal - try the Operations view for the steadiest fit.</div>');
  div.innerHTML = P.join("");
  return div;
}
function compareNote(fits) {
  if (fits.length < 2 || !fits[0] || !fits[1]) { el.compareNote.hidden = true; return; }
  const A = state.results[0], B = state.results[1], mA = metaByKey(A.key), mB = metaByKey(B.key);
  const maxN = Math.min(A.points[A.points.length - 1].n, B.points[B.points.length - 1].n);
  const valAt = (r, n) => { let v = null; r.points.forEach((p) => { if (p.n === n) v = p[state.metric]; }); return v; };
  const va = valAt(A, maxN), vb = valAt(B, maxN);
  const better = fits[0].exponent <= fits[1].exponent ? mA : mB;
  let s = "<b>" + escapeHtml(better.label) + "</b> scales better - lower measured exponent (" + fits[0].exponent.toFixed(2) + " vs " + fits[1].exponent.toFixed(2) + ").";
  if (va != null && vb != null) { const faster = va < vb ? mA : mB; s += " At n=" + fmtSI(maxN) + ", <b>" + escapeHtml(faster.label) + "</b> is faster on " + metricNoun(state.metric) + "."; }
  el.compareNote.hidden = false; el.compareNote.innerHTML = s;
}
function renderVerdicts(fits) {
  const host = el.verdicts; host.innerHTML = "";
  el.fitOnLabel.textContent = "fit on " + metricNoun(state.metric);
  const two = state.results.length > 1; host.className = "verdicts" + (two ? " two" : "");
  state.results.forEach((r, i) => host.appendChild(buildVerdictBlock(r, fits[i], metaByKey(r.key), two)));
  if (two) compareNote(fits); else el.compareNote.hidden = true;
}

// ---- diagnostics ----
function renderDiagnostics(fit) {
  if (!el.diagnostics) return;
  el.diagnostics.innerHTML = "";
  if (!fit || state.results.length > 1) { el.diagnostics.hidden = true; return; }
  const d = diagnose(state.results[0].points, state.metric, fit);
  if (!d.ok || !d.flags.length) { el.diagnostics.hidden = true; return; }
  el.diagnostics.hidden = false;
  el.diagnostics.innerHTML = d.flags.map((f) => '<div class="diag"><span class="diag-ic">!</span><span>' + escapeHtml(f.msg) + "</span></div>").join("");
}

// ---- table ----
function renderTable() {
  if (!state.results || !state.results.length) { el.tableHost.innerHTML = '<p class="empty-note">No data.</p>'; return; }
  const two = state.results.length > 1;
  const capDist = (state.runDist !== "random") ? "  ·  " + (DIST_LABEL[state.runDist] || state.runDist) + " input" : "";
  let thead, body;
  if (!two) {
    const r = state.results[0];
    thead = "<tr><th>n</th><th>time</th><th>operations</th><th>aux space</th></tr>";
    body = r.points.map((p) => "<tr><td>" + fmtInt(p.n) + "</td><td>" + fmtMs(p.time) + "</td><td>" + fmtSI(p.ops) + "</td><td>" + (p.space > 0 ? fmtSI(p.space) : "-") + "</td></tr>").join("");
  } else {
    const A = state.results[0], B = state.results[1], mA = metaByKey(A.key), mB = metaByKey(B.key);
    thead = '<tr><th>n</th><th style="color:' + mA.color + '">A · time</th><th style="color:' + mA.color + '">A · ops</th><th style="color:' + mB.color + '">B · time</th><th style="color:' + mB.color + '">B · ops</th></tr>';
    const na = {}, nb = {}, all = {};
    A.points.forEach((p) => { na[p.n] = p; all[p.n] = 1; }); B.points.forEach((p) => { nb[p.n] = p; all[p.n] = 1; });
    body = Object.keys(all).map(Number).sort((a, b) => a - b).map((n) => {
      const a = na[n], b = nb[n];
      return "<tr><td>" + fmtInt(n) + "</td><td>" + (a ? fmtMs(a.time) : "-") + "</td><td>" + (a ? fmtSI(a.ops) : "-") + "</td><td>" + (b ? fmtMs(b.time) : "-") + "</td><td>" + (b ? fmtSI(b.ops) : "-") + "</td></tr>";
    }).join("");
  }
  el.tableHost.innerHTML = '<table class="data"><caption>Median time, mean operation count' + (two ? "" : " and peak auxiliary space") + " at each n" + capDist + ".</caption><thead>" + thead + "</thead><tbody>" + body + "</tbody></table>";
}

// ---- source ----
function addSrc(host, label, src) {
  const l = document.createElement("p"); l.className = "src-label"; l.textContent = label; host.appendChild(l);
  const pre = document.createElement("pre"); pre.className = "src"; pre.textContent = src; host.appendChild(pre);
}
function renderSource() {
  if (state.mode === "custom") { el.sourceCard.hidden = true; return; }
  el.sourceCard.hidden = false;
  const host = el.sourceHost; host.innerHTML = "";
  if (state.mode === "library") {
    const c = CAT_BY_ID[el.algoSelect.value]; el.sourceNote.textContent = c.note;
    addSrc(host, "generator  (n) → input", c.genSrc);
    addSrc(host, "algorithm  (input, { count, alloc, free }) → result", c.runSrc);
  } else {
    const a = CAT_BY_ID[el.algoA.value], b = CAT_BY_ID[el.algoB.value]; el.sourceNote.textContent = a.name + "   vs   " + b.name;
    [a, b].forEach((m) => {
      const h = document.createElement("p"); h.className = "src-label"; h.style.color = (m === a ? cssVar("--signal", "#FFB44C") : cssVar("--signal-2", "#46D6C9")); h.textContent = m.name; host.appendChild(h);
      const pre = document.createElement("pre"); pre.className = "src"; pre.textContent = m.runSrc; host.appendChild(pre);
    });
  }
}

// ---- legend + aria ----
function legItem(swatchHtml, text) { const d = document.createElement("span"); d.className = "legend-item"; d.innerHTML = swatchHtml + "<span>" + text + "</span>"; return d; }
function renderLegend(series, refs) {
  const host = el.legend; host.innerHTML = "";
  series.forEach((s) => host.appendChild(legItem('<span class="swatch ' + (s.marker === "sq" ? "sq" : "dot") + '" style="background:' + s.color + '"></span>', "<b>" + escapeHtml(s.label) + "</b> measured")));
  if (state.mode !== "compare") {
    const bf = refs.filter((r) => r.best)[0];
    if (bf) host.appendChild(legItem('<span class="swatch dash" style="border-top-color:' + cssVar("--hot", "#FF6F91") + '"></span>', "<b>" + LABELS[bf.key] + "</b> best fit + 95% band"));
    if (refs.length > 1) host.appendChild(legItem('<span class="swatch dash" style="border-top-color:' + cssVar("--ref", "#6E768C") + '"></span>', "reference curves"));
  } else host.appendChild(legItem('<span class="swatch dash" style="border-top-color:' + cssVar("--ref", "#6E768C") + '"></span>', "best-fit per series"));
  if (state.metric === "time") host.appendChild(legItem('<span style="display:inline-block;width:0;height:12px;border-left:2px solid ' + cssVar("--muted", "#8B94A8") + '"></span>', "trial spread (min-max)"));
}
function updateAria(fits) {
  const parts = state.results.map((r, i) => { const f = fits[i], m = metaByKey(r.key); return m.label + ": best fit " + (f ? LABELS[f.best.key] : "insufficient data"); });
  el.chart.setAttribute("aria-label", "Chart of " + metricNoun(state.metric) + " versus input size. " + parts.join(". ") + ".");
  el.figCap.textContent = "Measured " + metricNoun(state.metric) + " vs input size with reference complexity curves overlaid. " + parts.join(". ") + ".";
}

// ---- export ----
function csvEsc(s) { s = String(s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function exportCSV() {
  if (!state.results) { setStatus("Run a benchmark first - nothing to export yet.", ""); return; }
  const lines = ["series,n,time_ms_median,time_ms_min,time_ms_max,operations,aux_space"];
  state.results.forEach((r) => r.points.forEach((p) => lines.push([csvEsc(r.label), p.n, p.time, p.tLo, p.tHi, p.ops, p.space].join(","))));
  downloadText(lines.join("\n"), "complexity-bench-" + stamp() + ".csv", "text/csv");
}

// ---- share ----
function doShare() {
  if (!lastShareConfig) { setStatus("Run a benchmark first, then share its configuration.", ""); return; }
  const enc = encodeRun(lastShareConfig);
  const url = location.origin + location.pathname + "#r=" + enc;
  try { history.replaceState(null, "", "#r=" + enc); } catch { /* file:// */ }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => setStatus("Shareable link copied to clipboard.", "ok"), () => setStatus("Link set in the address bar.", "ok"));
  else setStatus("Link set in the address bar (copy it to share).", "ok");
}
function applySharedConfig(cfg) {
  state.mode = cfg.mode;
  el.modeGroup.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === cfg.mode ? "true" : "false"));
  updateModeUI();
  if (cfg.mode === "library") el.algoSelect.value = cfg.tasks[0].algoId;
  else if (cfg.mode === "compare") { el.algoA.value = cfg.tasks[0].algoId; el.algoB.value = cfg.tasks[1].algoId; }
  else { el.genSrc.value = cfg.tasks[0].genSrc; el.algoSrc.value = cfg.tasks[0].runSrc; el.mutatesCheck.checked = cfg.tasks[0].mutates !== false; if (cfg.expectedKey) el.expectedSelect.value = cfg.expectedKey; }
  el.sizesInput.value = (cfg.sizes || []).join(", ");
  el.trialsRange.value = cfg.trials || 7; el.trialsVal.textContent = el.trialsRange.value;
  el.seedInput.value = cfg.seed != null ? cfg.seed : DEFAULT_SEED;
  updateExpectedTag(); updateDistOptions();
  if (cfg.dist) selectDist(cfg.dist);
  if (cfg.theme && THEMES.includes(cfg.theme)) { theme = applyTheme(cfg.theme); el.themeBtn.textContent = "Theme: " + THEME_LABELS[theme]; }
}

// ---- saved runs ----
async function doSave() {
  if (!state.results || !lastShareConfig) { setStatus("Run a benchmark first, then save it.", ""); return; }
  const labels = state.seriesMeta.map((m) => m.label).join(" vs ");
  const title = labels + (state.runDist !== "random" ? " (" + (DIST_LABEL[state.runDist] || state.runDist) + ")" : "");
  const run = { title, mode: state.mode, config: lastShareConfig, results: { series: state.results, engineVersion: "2.0.0" } };
  const id = await store.save(run);
  if (id) { setStatus("Saved “" + title + "”.", "ok"); refreshSavedList(); }
  else setStatus("Could not save (storage unavailable) - try Export instead.", "err");
}
async function refreshSavedList() {
  const runs = await store.list();
  el.savedEmpty.hidden = runs.length > 0;
  el.savedList.innerHTML = runs.map((r) => '<li class="saved-item"><button class="saved-load linkbtn" data-id="' + r.id + '">' + escapeHtml(r.title || r.id) + "</button><button class=\"saved-del linkbtn\" data-id=\"" + r.id + '" aria-label="Delete">✕</button></li>').join("");
}
el.savedList.addEventListener("click", async (e) => {
  const load = e.target.closest(".saved-load"), del = e.target.closest(".saved-del");
  if (load) { const r = await store.get(load.dataset.id); if (r) loadSavedRun(r); }
  else if (del) { await store.remove(del.dataset.id); refreshSavedList(); }
});
function loadSavedRun(rec) {
  if (rec.config) applySharedConfig(rec.config);
  if (rec.results && rec.results.series) {
    state.results = rec.results.series;
    state.runDist = (rec.config && rec.config.dist) || "random";
    const cfg = rec.config;
    state.seriesMeta = (rec.results.series).map((r, i) => {
      const color = i === 0 ? cssVar("--signal", "#FFB44C") : cssVar("--signal-2", "#46D6C9");
      const marker = i === 0 ? "dot" : "sq";
      if (cfg && cfg.mode === "custom") return { key: r.key, id: r.key, label: r.label, color, marker, expectedKey: cfg.expectedKey || "", spaceKey: "", amortized: !!r.amortized, custom: true };
      if (cfg && cfg.tasks && cfg.tasks[i] && cfg.tasks[i].algoId) {
        const c = CAT_BY_ID[cfg.tasks[i].algoId];
        if (c) return { key: r.key, id: c.id, label: r.label || c.name, color, marker, expectedKey: c.expectedKey, spaceKey: c.spaceKey, amortized: c.amortized, custom: false };
      }
      return { key: r.key, id: r.key, label: r.label, color, marker, expectedKey: "", spaceKey: "", amortized: !!r.amortized, custom: false };
    });
    lastShareConfig = rec.config || null;
    setStatus("Loaded “" + (rec.title || rec.id) + "”.", "ok");
    renderAll();
  }
}
async function onImportFile(e) {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  try { const text = await file.text(); const n = await store.importAll(text); setStatus("Imported " + n + " run(s).", "ok"); refreshSavedList(); }
  catch { setStatus("Could not import that file.", "err"); }
  e.target.value = "";
}

// ---- boot ----
el.trialsVal.textContent = el.trialsRange.value;
el.seedInput.value = (prefs.seed != null ? prefs.seed : DEFAULT_SEED);
updateModeUI();
refreshSavedList();
setupAI({ prefs, savePrefs });
chart.setState({ emptyMsg: "Measuring a sample run…", metric: state.metric, xlog: scaleX(), ylog: scaleY() });
chart.draw();

// Start the first run once, after the worker handshake settles (capped) so it uses the worker if
// one is healthy; never clobber a shared-link status message with the default auto-run.
function autoRunWhenReady(delay) {
  let started = false;
  const go = () => { if (!started) { started = true; if (!state.running) startRun(); } };
  if (worker && !workerOK) Promise.race([workerReady, new Promise((r) => setTimeout(r, 1500))]).then(go);
  else setTimeout(go, delay);
}

let sharedHandled = false;
const shared = decodeRun(location.hash);
if (shared) {
  sharedHandled = true;                 // a payload existed; the default run must not overwrite its status
  const v = validateShared(shared, KNOWN_IDS);
  if (v.ok) {
    applySharedConfig(shared);
    if (shared.mode === "custom") setStatus("Loaded a shared run containing pasted code - review it, then press Run.", "");
    else { setStatus("Loaded a shared run - running it…", ""); autoRunWhenReady(REDUCED ? 60 : 250); }
  } else {
    setStatus("Shared link could not be loaded: " + v.reason, "err");
    chart.setState({ emptyMsg: "Shared link could not be loaded - adjust the controls and press Run." });
    chart.draw();
  }
}
if (!sharedHandled) autoRunWhenReady(REDUCED ? 80 : 300);
