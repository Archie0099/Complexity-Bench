import { getCatalog, hashSeed } from "../engine/engine-entry.js";
import { confidenceBand, evaluate, modelByKey, MODELS, isExponential } from "../analysis/analysis-entry.js";
import { setupAI, presentInsight } from "../ai/insight.js";
import { Chart } from "./chart.js";
import { fmtSI, fmtInt, escapeHtml, parseSizes } from "./format.js";
import { applyTheme, initialTheme, THEMES, THEME_LABELS } from "./theme.js";
import { wireSegGroup, setSegOptions } from "./a11y.js";
import { encodeRun, decodeRun, validateShared } from "./share.js";
import { createStore, pickBackend, loadPrefs, savePrefs } from "./persistence.js";
import { createRunner } from "./worker-client.js";
import { buildRun, shapeOptions, sharedSizes, SHAPE_LABEL, MAX_SERIES } from "./config.js";
import { fitAll, verdictHtml, rankingHtml, compareText, diagnosticsHtml, tableHtml, skippedText, buildFacts, METRIC_WORD } from "./view.js";
import { EXAMPLES, INPUTS, RACES } from "./examples.js";
import { DEFAULT_SEED, ENGINE_VERSION } from "../shared/constants.js";


const byId = (id) => document.getElementById(id);
const REDUCED = (() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();
const CATALOG = getCatalog(), ALGO = Object.fromEntries(CATALOG.map((c) => [c.id, c])), KNOWN_IDS = CATALOG.map((c) => c.id);

const el = Object.fromEntries(["mode-group", "lib-controls", "cmp-controls", "cus-controls", "algo-select", "algo-note", "race-select", "contenders", "add-contender", "example-select", "algo-src", "input-select", "gen-src", "expected-select",
  "dist-field", "dist-group", "settings-line", "sizes-input", "seed-input", "trials-range", "trials-val", "run-btn", "stop-btn", "progress-bar", "status", "results", "metric-group", "scale-group", "verdicts", "compare-note", "diagnostics",
  "chart", "tooltip", "legend", "plot-tip", "fig-cap", "table-host", "meas-sub", "source-card", "source-host", "source-hint", "save-btn", "share-btn", "export-csv", "export-png", "theme-btn", "saved-list", "saved-empty", "export-runs", "import-runs", "import-file"]
  .map((id) => [id.replace(/-(\w)/g, (_, c) => c.toUpperCase()), byId(id)]));

const store = createStore(pickBackend()), runner = createRunner((byId("worker-src") || {}).textContent), chart = new Chart(el.chart, el.tooltip);
const prefs = loadPrefs();
let theme = applyTheme(initialTheme(prefs));

// The controls (what WOULD run) and the results (what DID run) are kept strictly apart: `shown` is a
// self-contained record of the run on screen, so nothing you touch afterwards can relabel it.
const form = { mode: "library", dist: "random", contenders: RACES[0].ids.slice() };
let shown = null, busy = false, live = null, metric = "ops", scale = "linear";

const setStatus = (text, cls) => { el.status.textContent = text; el.status.className = "status" + (cls ? " " + cls : ""); };
const setProgress = (f) => { el.progressBar.style.width = Math.round(100 * f) + "%"; };
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const option = (value, label) => { const o = document.createElement("option"); o.value = value; o.textContent = label; return o; };

// ---- filling the pickers ----
function fillAlgorithms(select, value) {
  const groups = new Map(); for (const c of CATALOG) { if (!groups.has(c.category)) { const g = document.createElement("optgroup"); g.label = c.category; groups.set(c.category, g); select.appendChild(g); } groups.get(c.category).appendChild(option(c.id, c.name + " · " + c.expected)); }
  select.value = value;
}
fillAlgorithms(el.algoSelect, "bubble-sort");
el.raceSelect.append(option("", "Choose…"), ...RACES.map((r) => option(r.id, r.label)));
el.exampleSelect.append(option("", "Choose…"), ...EXAMPLES.map((x) => option(x.id, x.label)));
el.inputSelect.append(...INPUTS.map((x) => option(x.id, x.label)), option("own", "my own input maker"));
el.expectedSelect.append(option("", "Not sure"), ...MODELS.map((m) => option(m.key, m.label)));

function renderContenders() {
  el.contenders.innerHTML = "";
  form.contenders.forEach((id, i) => {
    const row = document.createElement("div"), dot = document.createElement("span"), pick = document.createElement("select"); row.className = "contender"; dot.className = "swatch dot"; dot.style.setProperty("--accent", "var(--s" + (i + 1) + ")");
    pick.id = "algo-" + "abcdef"[i]; pick.setAttribute("aria-label", "Contender " + (i + 1)); fillAlgorithms(pick, id);
    pick.addEventListener("change", () => { form.contenders[i] = pick.value; el.raceSelect.value = ""; choiceChanged(); });
    row.append(dot, pick);
    if (form.contenders.length > 2) { const x = document.createElement("button"); x.type = "button"; x.className = "iconbtn"; x.textContent = "✕"; x.setAttribute("aria-label", "Remove " + ALGO[id].name); x.addEventListener("click", () => { form.contenders.splice(i, 1); el.raceSelect.value = ""; renderContenders(); choiceChanged(); const next = el.contenders.querySelectorAll("select"); next[Math.min(i, next.length - 1)].focus(); }); row.appendChild(x); }
    el.contenders.appendChild(row);
  });
  el.addContender.hidden = form.contenders.length >= MAX_SERIES;
}
function loadExample(x) { el.exampleSelect.value = x.id; el.algoSrc.value = x.src; setInput(x.input); el.sizesInput.value = x.sizes.join(", "); el.expectedSelect.value = ""; settingsLine(); }
function setInput(id) { const x = INPUTS.find((i) => i.id === id); el.inputSelect.value = id; if (x) el.genSrc.value = x.src; }

// ---- the controls ----
const chosen = () => (form.mode === "library" ? [ALGO[el.algoSelect.value]] : form.mode === "compare" ? form.contenders.map((id) => ALGO[id]) : []);
function choiceChanged() {                                          // a different algorithm or line-up: fresh sizes, valid shape
  const metas = chosen(); if (metas.length) el.sizesInput.value = sharedSizes(metas).join(", ");
  el.algoNote.textContent = form.mode === "library" ? metas[0].note : "";
  shapeButtons(); settingsLine();
}
function shapeButtons() {
  const options = shapeOptions(chosen(), form.mode === "library"); el.distField.hidden = !options.length; if (!options.length) return;
  if (!options.includes(form.dist)) form.dist = options[0];
  setSegOptions(el.distGroup, "dist", options.map((value) => ({ value, label: SHAPE_LABEL[value] }))); pickShape(form.dist);
}
function pickShape(v) { form.dist = v; el.distGroup.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dist === v))); }
function settingsLine() {
  const { sizes } = parseSizes(el.sizesInput.value); el.trialsVal.textContent = el.trialsRange.value;
  el.settingsLine.textContent = sizes.length ? "· " + sizes.length + " sizes, " + fmtSI(sizes[0]) + " to " + fmtSI(sizes[sizes.length - 1]) + ", " + el.trialsRange.value + " repeats" : "";
}
function setMode(mode) {
  form.mode = mode; modeSeg.selectByValue(mode); el.libControls.hidden = mode !== "library"; el.cmpControls.hidden = mode !== "compare"; el.cusControls.hidden = mode !== "custom";
  if (mode === "custom") { if (!el.algoSrc.value) loadExample(EXAMPLES[0]); else if (lastCustomSizes) el.sizesInput.value = lastCustomSizes; }
  choiceChanged();
}
let lastCustomSizes = "";
const modeSeg = wireSegGroup(el.modeGroup, "mode", (b) => { if (b.dataset.mode === form.mode) return; if (form.mode === "custom") lastCustomSizes = el.sizesInput.value; setMode(b.dataset.mode); });
const metricSeg = wireSegGroup(el.metricGroup, "metric", (b) => { metric = b.dataset.metric; refresh(); });
wireSegGroup(el.scaleGroup, "scale", (b) => { scale = b.dataset.scale; refresh(); });
wireSegGroup(el.distGroup, "dist", (b) => pickShape(b.dataset.dist));
el.algoSelect.addEventListener("change", choiceChanged);
el.raceSelect.addEventListener("change", () => { const r = RACES.find((x) => x.id === el.raceSelect.value); if (r) { form.contenders = r.ids.slice(); renderContenders(); choiceChanged(); } });
el.addContender.addEventListener("click", () => { form.contenders.push(KNOWN_IDS.find((id) => ALGO[id].category === ALGO[form.contenders[0]].category && !form.contenders.includes(id)) || KNOWN_IDS[0]); el.raceSelect.value = ""; renderContenders(); choiceChanged(); });
el.exampleSelect.addEventListener("change", () => { const x = EXAMPLES.find((e) => e.id === el.exampleSelect.value); if (x) loadExample(x); });
el.algoSrc.addEventListener("input", () => { if (!EXAMPLES.some((x) => x.id === el.exampleSelect.value && x.src === el.algoSrc.value)) el.exampleSelect.value = ""; });
el.inputSelect.addEventListener("change", () => setInput(el.inputSelect.value));
el.genSrc.addEventListener("input", () => { const x = INPUTS.find((i) => i.src === el.genSrc.value); el.inputSelect.value = x ? x.id : "own"; });
el.sizesInput.addEventListener("input", settingsLine); el.trialsRange.addEventListener("input", settingsLine);

// ---- running ----
function readForm() {
  // any word works as a seed too; show the number it stands for
  const typed = el.seedInput.value.trim(), seed = /^-?\d{1,15}$/.test(typed) ? Number(typed) : typed ? hashSeed(typed) : DEFAULT_SEED; el.seedInput.value = seed;
  return { ...form, algoId: el.algoSelect.value, sizes: el.sizesInput.value, trials: parseInt(el.trialsRange.value, 10) || 7, seed, gen: el.genSrc.value, src: el.algoSrc.value, expectedKey: el.expectedSelect.value };
}
function startRun(opts) {
  if (busy) return;
  let plan; try { plan = buildRun(readForm(), ALGO); } catch (e) { setStatus(e.message, "err"); return; }
  clearResults("Measuring " + plan.title + "…"); setBusy(true); live = { plan, points: new Map() }; setStatus("Measuring…"); setProgress(0); drawLive();     // the old verdict must not sit beside the new curve
  if (!(opts && opts.quiet)) revealResults();
  runner.run(plan.engine, {
    progress(p) {
      setProgress(p.done / p.total); setStatus((p.phase === "time" ? "Timing" : "Counting") + " · " + p.label + " · n = " + fmtInt(p.n));
      if (p.point) { if (!live.points.has(p.key)) live.points.set(p.key, new Map()); live.points.get(p.key).set(p.n, p.point); drawLive(); }
    },
    done(results, cancelled) { finishRun(plan, results, cancelled); },
    error(message) { setBusy(false); live = null; setProgress(0); setStatus(message, "err"); clearResults("The run failed, so there is nothing to show."); }
  });
}
function setBusy(on) { busy = on; el.status.setAttribute("aria-live", on ? "off" : "polite");      // don't read every progress step aloud
  el.runBtn.disabled = on; el.stopBtn.hidden = !on; }
function finishRun(plan, results, cancelled) {
  setBusy(false); live = null; const count = Math.max(0, ...results.map((r) => r.points.length));
  const run = { series: plan.series, results, mode: plan.mode, dist: plan.dist, title: plan.title, trials: plan.engine.trials, seed: plan.engine.seed, share: plan.share, source: sourceOf(plan) }, skipped = skippedText(run);
  if (!count) { const why = cancelled ? "Stopped before the first size finished." : (skipped || "Nothing was measured") + "."; setProgress(0); setStatus(why, cancelled ? "" : "err"); clearResults(why); return; }
  shown = run; setProgress(cancelled ? 0 : 1);
  setStatus((cancelled ? "Stopped. Showing the " + count + " size" + (count === 1 ? "" : "s") + " that finished." : "Done: " + count + " sizes, " + run.trials + " repeats.") + (skipped ? " " + skipped + "." : ""), cancelled ? "" : "ok");
  refresh(true);
}
// On a phone the results sit below the controls; bring them into view once they matter.
function revealResults() { const top = el.results.getBoundingClientRect().top; if (top > window.innerHeight * 0.6) el.results.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" }); }
el.runBtn.addEventListener("click", () => startRun());
el.stopBtn.addEventListener("click", () => { if (!busy) return; setStatus("Stopping…"); runner.stop(); });
el.diagnostics.addEventListener("click", (e) => { const b = e.target.closest("[data-suggest]"); if (!b || busy || !shown) return; applyConfig(shown.share); el.sizesInput.value = shown.share.sizes.concat(Number(b.dataset.suggest)).join(", "); settingsLine(); startRun(); });

// ---- drawing ----
const curve = (s, points) => ({ key: s.key, label: s.label, color: "--s" + (s.slot + 1), points: points.map((p) => ({ n: p.n, y: p[metric], typical: metric === "time" ? p.tMed : 0, slowest: p.tHi })) });
const axes = () => ({ metric, xlog: scale === "loglog", ylog: scale !== "linear" });
function drawLive() {
  const any = [...live.points.values()].some((m) => [...m.values()].some((p) => p[metric] > 0));
  chart.setState({ series: live.plan.series.map((s) => curve(s, [...(live.points.get(s.key) || new Map()).values()].sort((a, b) => a.n - b.n))), refs: [], ...axes(), refAlpha: 1, emptyMsg: any ? null : "Measuring…" }); chart.draw();
}
// For one series: its fitted formula with the 95% band, between the nearest slower- and faster-growing classes.
function referenceCurves(fit) {
  if (!fit) return [];
  const band = confidenceBand(fit), refs = [{ label: fit.best.label, color: "--s1", fn: (n) => evaluate(fit.best, n), band: isFinite(band.half(fit.data[0].n)) ? band : null }];
  const order = fit.best.key === "nk" ? MODELS.filter((m) => !isExponential(m.key)).findIndex((m) => m.log(1e6) > fit.best.k * Math.log(1e6)) - 0.5 : fit.best.key === "bn" ? MODELS.findIndex((m) => m.key === "2n") : MODELS.findIndex((m) => m.key === fit.best.key);
  const COMMON = ["1", "logn", "n", "nlogn", "n2", "n3", "2n"], below = MODELS.filter((m, i) => i < order && COMMON.includes(m.key)).pop(), above = MODELS.find((m, i) => i > order && COMMON.includes(m.key));
  const mid = fit.data[fit.n >> 1], anchor = Math.log(evaluate(fit.best, mid.n));              // through the middle of the data
  for (const m of [below, above]) if (m) { const c = anchor - m.log(mid.n); refs.push({ label: m.label, fn: (n) => Math.exp(c + modelByKey(m.key).log(n)) }); }
  return refs;
}
let fade = 0;
function refresh(animate) {
  if (live) { drawLive(); return; }
  if (!shown) { chart.setState(axes()); chart.draw(); return; }
  const run = shown, fits = fitAll(run, metric), many = run.series.length > 1;
  el.verdicts.innerHTML = many ? rankingHtml(run, fits, metric) : verdictHtml(run, 0, fits[0], metric);
  const note = many ? compareText(run, fits, metric) : ""; el.compareNote.innerHTML = note; el.compareNote.hidden = !note;
  const warn = diagnosticsHtml(run, fits, metric); el.diagnostics.innerHTML = warn; el.diagnostics.hidden = !warn;
  const refs = many ? run.series.map((s, i) => fits[i] && { color: "--s" + (s.slot + 1), fn: (n) => evaluate(fits[i].best, n) }).filter(Boolean) : referenceCurves(fits[0]);
  const fadeIn = animate === true && !REDUCED && refs.length > 0;
  chart.setState({ series: run.series.map((s, i) => curve(s, run.results[i].points)), refs, ...axes(), refAlpha: fadeIn ? 0 : 1, emptyMsg: null }); chart.draw();
  cancelAnimationFrame(fade); if (fadeIn) { const t0 = performance.now(), step = (t) => { const k = Math.min(1, Math.max(0, (t - t0) / 400)); chart.setState({ refAlpha: k }); chart.draw(); if (k < 1) fade = requestAnimationFrame(step); }; fade = requestAnimationFrame(step); }
  const item = (cls, color, text) => '<span class="legend-item"><span class="swatch ' + cls + '" style="--accent:var(' + color + ')"></span>' + escapeHtml(text) + "</span>";
  el.legend.innerHTML = many ? run.series.map((s) => item("dot", "--s" + (s.slot + 1), s.label)).join("") + '<span class="faint">Dots are measured, lines are the fitted formulas.</span>' : item("dot", "--s1", "measured") + (refs.length ? item("line", "--s1", "fitted formula, with its 95% band") + item("", "--ref", "neighbouring classes, for scale") : "");
  el.plotTip.textContent = scale === "loglog" ? "On log-log axes a power of n is a straight line: the steeper it is, the higher the power." : metric === "time" ? "Points show the fastest repeat; the line above each reaches the typical one." : "Point at the chart, or use the arrow keys, to read values.";
  el.tableHost.innerHTML = tableHtml(run); el.measSub.textContent = run.trials + " repeats · seed " + run.seed;
  renderSource(run.source);
  const says = run.series.map((s, i) => s.label + ": " + (fits[i] ? fits[i].best.label : "no verdict")).join(". ");
  el.chart.setAttribute("aria-label", "Chart of " + METRIC_WORD[metric] + " against input size. " + says + "."); el.figCap.textContent = "Measured " + METRIC_WORD[metric] + " against input size. " + says + ".";
  presentInsight(buildFacts(run, fits, metric));
}
function clearResults(message) {                                     // no results on screen -> no leftovers from the previous run either
  shown = null; el.verdicts.innerHTML = '<p class="empty-note">' + escapeHtml(message) + "</p>"; el.compareNote.hidden = true; el.diagnostics.hidden = true; el.legend.innerHTML = ""; el.tableHost.innerHTML = '<p class="empty-note">No numbers yet.</p>'; el.measSub.textContent = "";
  chart.setState({ series: [], refs: [], emptyMsg: message }); chart.draw(); presentInsight(null); renderSource(null);
  el.chart.setAttribute("aria-label", "Chart. " + message); el.figCap.textContent = message;
}
function sourceOf(plan) {
  if (plan.mode === "custom") return [["Input maker", plan.engine.tasks[0].genSrc], ["Your function", plan.engine.tasks[0].runSrc]];
  const ids = [...new Set(plan.series.map((s) => s.id))]; return ids.length === 1 ? [["Input maker", ALGO[ids[0]].genSrc], ["Algorithm", ALGO[ids[0]].runSrc]] : ids.map((id) => [ALGO[id].name, ALGO[id].runSrc]);
}
function renderSource(blocks) {
  el.sourceCard.hidden = !blocks || !blocks.length; el.sourceHost.innerHTML = "";
  for (const [label, code] of blocks || []) { const p = document.createElement("p"), pre = document.createElement("pre"); p.className = "src-label"; p.textContent = label; pre.className = "src"; pre.tabIndex = 0; pre.textContent = dedent(code); el.sourceHost.append(p, pre); }
  el.sourceHint.textContent = "count() tallies one operation; alloc() and free() track memory. They are stripped out before the code is timed. In your own code they are optional: loops and calls are counted for you.";
}
function dedent(code) { const lines = code.split("\n"), pad = Math.min(...lines.slice(1).filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length)); return isFinite(pad) ? [lines[0], ...lines.slice(1).map((l) => l.slice(pad))].join("\n") : code; }

// ---- theme ----
function setTheme(t) { theme = applyTheme(t); el.themeBtn.textContent = "Theme: " + THEME_LABELS[theme]; chart.draw(); }
el.themeBtn.addEventListener("click", () => { setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]); prefs.theme = theme; savePrefs(prefs); });

// ---- export and share ----
const need = (what) => { if (!shown) setStatus("Run something first, then " + what + ".", ""); return !!shown; };
el.exportCsv.addEventListener("click", () => {
  if (!need("export it")) return; const esc = (s) => { s = String(s); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = ["series,input_shape,n,operations,memory_cells,time_ms_fastest,time_ms_median,time_ms_slowest"]; shown.results.forEach((r, i) => r.points.forEach((p) => lines.push([esc(shown.series[i].label), shown.series[i].dist, p.n, p.ops, p.space, p.time, p.tMed, p.tHi].join(","))));
  download(lines.join("\n"), "complexity-bench-" + stamp() + ".csv", "text/csv");
});
el.exportPng.addEventListener("click", () => { if (need("save its picture")) { const fits = fitAll(shown, metric); chart.exportPNG("complexity-bench-" + stamp() + ".png", shown.title, "Measured " + METRIC_WORD[metric] + " · " + shown.series.map((s, i) => (shown.series.length > 1 ? s.label + " " : "") + (fits[i] ? fits[i].best.label : "–")).join(", ")); } });
el.shareBtn.addEventListener("click", async () => {
  if (!need("share it")) return; const url = location.href.split("#")[0] + "#r=" + encodeRun(shown.share); try { history.replaceState(null, "", url); } catch { /* sandboxed */ }
  const local = location.protocol === "file:" ? " It opens this copy on this computer; to share with others, host the file or send it along." : "";
  try { await navigator.clipboard.writeText(url); setStatus("Link copied. It re-runs with the same inputs." + local, "ok"); } catch { setStatus("The link is in the address bar: copy it from there." + local, "ok"); }
});

// Put a run's configuration back into the controls.
function applyConfig(c) {
  if (c.mode === "library") el.algoSelect.value = c.tasks[0].algoId;
  if (c.mode === "compare") { form.contenders = c.tasks.map((t) => t.algoId).slice(0, MAX_SERIES); el.raceSelect.value = ""; renderContenders(); }
  if (c.mode === "custom") { el.algoSrc.value = c.tasks[0].runSrc; el.genSrc.value = c.tasks[0].genSrc; el.genSrc.dispatchEvent(new Event("input")); el.exampleSelect.value = ""; }
  setMode(c.mode); el.expectedSelect.value = c.expectedKey || "";
  if (c.dist && shapeOptions(chosen(), c.mode === "library").includes(c.dist)) pickShape(c.dist);
  el.sizesInput.value = c.sizes.join(", "); el.trialsRange.value = c.trials || 7; el.seedInput.value = c.seed != null ? c.seed : DEFAULT_SEED; settingsLine();
}

// ---- saved runs ----
el.saveBtn.addEventListener("click", async () => {
  if (!need("save it")) return; const run = shown, id = await store.save({ title: run.title, mode: run.mode, config: run.share, results: { series: run.results, engineVersion: ENGINE_VERSION } });
  if (id) { setStatus("Saved “" + run.title + "”.", "ok"); listSaved(); } else setStatus("This browser would not store it (private window, or storage is full). Try Export instead.", "err");
});
async function listSaved() {
  const runs = await store.list(); el.savedEmpty.hidden = runs.length > 0;
  el.savedList.innerHTML = runs.map((r) => '<li class="saved-item"><button type="button" class="saved-load linkbtn" data-id="' + escapeHtml(r.id) + '">' + escapeHtml(r.title || r.id) + ' <span class="faint">' + new Date(r.createdAt || 0).toLocaleDateString() + '</span></button><button type="button" class="saved-del iconbtn" data-id="' + escapeHtml(r.id) + '" aria-label="Delete ' + escapeHtml(r.title || r.id) + '">✕</button></li>').join("");
}
el.savedList.addEventListener("click", async (e) => {
  const open = e.target.closest(".saved-load"), del = e.target.closest(".saved-del");
  if (del) { await store.remove(del.dataset.id); listSaved(); } else if (open) { const r = await store.get(open.dataset.id); if (r) openSaved(r); }
});
function openSaved(rec) {
  const results = ((rec.results && rec.results.series) || []).slice(0, MAX_SERIES); if (!results.some((r) => r.points.length)) { setStatus("That saved run has no measurements in it.", "err"); return; }
  runner.abandon(); setBusy(false); live = null; setProgress(0);
  const ok = rec.config && validateShared(rec.config, KNOWN_IDS).ok; let plan = null;
  if (ok) { applyConfig(rec.config); try { plan = buildRun(readForm(), ALGO); } catch { plan = null; } }
  if (!plan || plan.series.length !== results.length) plan = { series: results.map((r, i) => ({ key: r.key, slot: i, id: "", label: r.label, dist: "random", custom: false, amortized: r.amortized })), mode: results.length > 1 ? "compare" : "library", dist: "random", share: ok ? rec.config : null, title: rec.title, engine: { trials: 1, seed: DEFAULT_SEED, tasks: [] } };
  shown = { series: plan.series, results: results.map((r) => ({ skipped: [], ...r })), mode: plan.mode, dist: plan.dist, title: rec.title || plan.title, trials: plan.engine.trials, seed: plan.engine.seed, share: plan.share || { mode: "library", tasks: [{ algoId: "bubble-sort" }], sizes: [100, 200], dist: "random" }, source: ok ? sourceOf(plan) : [] };
  setStatus("Opened “" + (rec.title || rec.id) + "”.", "ok"); refresh(true); revealResults();
}
el.exportRuns.addEventListener("click", async () => download(await store.exportAll(), "complexity-bench-runs-" + stamp() + ".json", "application/json"));
el.importRuns.addEventListener("click", () => el.importFile.click());
el.importFile.addEventListener("change", async () => {
  const file = el.importFile.files && el.importFile.files[0]; if (!file) return;
  try { const n = await store.importAll(await file.text()); setStatus(n ? "Imported " + n + " run" + (n === 1 ? "" : "s") + "." : "There were no saved runs in that file.", n ? "ok" : "err"); listSaved(); } catch { setStatus("That file is not a Complexity Bench export.", "err"); }
  el.importFile.value = "";
});

// ---- start ----
function openLink() {                                                // returns true if the address carried a run
  const raw = location.hash; if (!/^#r=/.test(raw)) return false;
  const c = decodeRun(raw), v = validateShared(c, KNOWN_IDS);
  runner.abandon(); setBusy(false); live = null; setProgress(0);
  if (!v.ok) { clearResults("This link could not be loaded. Pick something and press Run."); setStatus("This link could not be loaded: " + v.reason + ".", "err"); return true; }
  applyConfig(c); if (c.theme && THEMES.includes(c.theme)) setTheme(c.theme);
  if (c.mode === "custom") { clearResults("This link contains someone's code. Read it first, then press Run if you trust it."); setStatus("Loaded shared code. It has not been run.", ""); } else { startRun({ quiet: true }); if (!busy) clearResults("This link could not be run. Adjust the settings and press Run."); }
  return true;
}
window.addEventListener("hashchange", openLink);
setTheme(theme); renderContenders(); el.raceSelect.value = RACES[0].id; setMode("library"); metricSeg.selectByValue(metric); listSaved(); setupAI({ prefs, savePrefs });
if (!openLink()) startRun({ quiet: true });
