// Drives the BUILT page in a real headless browser, the way a person would use it.
//   node --test test/browser/ui.test.mjs            (needs Node 22+ and Edge/Chrome; skips otherwise)
//   CB_PAGE=path/to/other.html node --test ...      (point it at another build)
// The first group guards against bugs that version 2 had.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launch, findBrowser } from "./cdp.mjs";
import { encodeRun } from "../../src/ui/share.js";

const PAGE = pathToFileURL(path.resolve(process.env.CB_PAGE || path.join(import.meta.dirname, "../../index.html"))).href;
const skip = typeof WebSocket === "undefined" ? "needs Node 22+" : !findBrowser() ? "no Edge/Chrome found" : false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let B;
before(async () => { if (!skip) B = await launch(); });
after(async () => { if (B) await B.close(); });

const status = (p) => p.eval(() => document.getElementById("status").textContent);
const text = (p, s) => p.eval((q) => { const e = document.querySelector(q); return e && !e.hidden ? e.innerText : ""; }, s);
const idle = (p, timeout = 30000) => p.until(() => !document.getElementById("run-btn").disabled && !/^(Ready|Measuring|Counting|Timing|Stopping)/.test(document.getElementById("status").textContent), { label: "the run to finish", timeout });
const press = (p, s) => p.eval((q) => document.querySelector(q).click(), s);
const run = async (p) => { await press(p, "#run-btn"); await sleep(80); await idle(p); };
async function open(opts = {}, hash = "") { const p = await B.page(opts); await p.goto(PAGE + hash); if (!opts.noWait) await idle(p); return p; }
const ui = (name, fn) => test(name, { skip, timeout: 90000 }, fn);
const custom = async (p, src, o = {}) => { await press(p, '[data-mode="custom"]'); await p.set("#gen-src", o.gen || "(n) => n"); await p.set("#algo-src", src); await p.set("#expected-select", o.expected || ""); await p.set("#sizes-input", o.sizes || "100, 200, 400, 800"); };

ui("opens clean: a sample run, no script errors, no false alarm", async () => {
  const p = await open();
  assert.match(await text(p, "#verdicts"), /O\(n²\)/);
  assert.equal(await text(p, "#diagnostics"), "", "a textbook-perfect run must not carry a warning");
  assert.deepEqual(p.errors, []);
  await p.close();
});

ui("Stop stops a long run promptly and keeps what finished", async () => {
  const p = await open();
  await p.set("#sizes-input", "500, 1000, 2000, 8000, 9000, 10000, 11000, 12000"); await press(p, "#run-btn"); await sleep(1200);
  const t0 = Date.now(); await press(p, "#stop-btn"); await idle(p, 20000);
  assert.ok(Date.now() - t0 < 1500, "took " + (Date.now() - t0) + " ms to stop");
  assert.match(await status(p), /Stopped/);
  await p.set("#sizes-input", "100, 200, 400"); await run(p); assert.match(await status(p), /Done/, "and the next run works");
  await p.close();
});

ui("an infinite loop in pasted code can be stopped", async () => {
  const p = await open(); await custom(p, "(n) => { while (true) {} }");
  await press(p, "#run-btn"); await sleep(400); await press(p, "#stop-btn"); await idle(p, 4000);
  await custom(p, "(n) => { count(n); }"); await run(p); assert.match(await text(p, "#verdicts"), /O\(n\)/);
  await p.close();
});

ui("Run is reachable in every mode on a laptop screen", async () => {
  const p = await open({ width: 1366, height: 768 });
  for (const mode of ["library", "compare", "custom"]) {
    await press(p, `[data-mode="${mode}"]`); await p.eval(() => scrollTo(0, 600)); await sleep(60);
    const y = await p.eval(() => { const b = document.getElementById("run-btn"); b.scrollIntoView({ block: "nearest" }); const r = b.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
    assert.ok(y[0] >= 0 && y[1] <= y[2], `${mode}: Run sits at ${y[0].toFixed(0)}px of ${y[2]}`);
  }
  await p.close();
});

ui("a share link cannot run code from the link", async () => {
  const p = await open({ noWait: true }, "#r=" + encodeRun({ mode: "library", sizes: [10, 20, 40], dist: '<img src=x onerror="window.__pwned=1">', trials: 1, seed: 1, tasks: [{ algoId: "bubble-sort" }] }));
  await sleep(1500); assert.equal(await p.eval(() => window.__pwned || 0), 0);
  await p.close();
});

ui("an imported file cannot run code", async () => {
  const p = await open();
  const got = await p.eval(async () => {
    const rec = { runs: [{ id: 'x" ><img src=x onerror="window.__p2=1">', title: "t", createdAt: 1, schema: 2, results: { series: [{ key: "A", label: "<img src=x onerror='window.__p2=2'>", points: [{ n: 10, time: 1, ops: 10, space: 0 }] }] } }] };
    const dt = new DataTransfer(); dt.items.add(new File([JSON.stringify(rec)], "a.json"));
    const i = document.getElementById("import-file"); i.files = dt.files; i.dispatchEvent(new Event("change"));
    await new Promise((r) => setTimeout(r, 700)); document.querySelector(".saved-load").click(); await new Promise((r) => setTimeout(r, 500)); return window.__p2 || 0;
  });
  assert.equal(got, 0); await p.close();
});

ui("a broken head-to-head link gives a message, not a dead page", async () => {
  const p = await open({ noWait: true }, "#r=" + encodeRun({ mode: "compare", sizes: [10, 20], dist: "random", trials: 1, seed: 1, tasks: [{ algoId: "bubble-sort" }] }));
  await sleep(600); assert.match(await status(p), /could not be loaded/); assert.deepEqual(p.errors, []); await p.close();
});

ui("two sizes: no invented verdict, no false 'Differs'", async () => {
  const p = await open(); await p.set("#algo-select", "merge-sort"); await p.set("#sizes-input", "1000, 2000"); await run(p);
  for (const m of ["ops", "space"]) { await press(p, `[data-metric="${m}"]`); const t = await text(p, "#verdicts"); assert.doesNotMatch(t, /Differs|≈\s*O\(1\)/, m + ": " + t); assert.match(t, /at least 3 sizes/); }
  await p.close();
});

ui("code whose count() is never reached is counted automatically, and says so", async () => {
  const p = await open(); await custom(p, "(n) => { if (n < 0) count(); let s = 0; for (let i = 0; i < n; i++) s++; return s; }", { expected: "n" }); await run(p);
  assert.match(await text(p, "#verdicts"), /Matches the expected O\(n\)/); assert.match(await text(p, "#diagnostics"), /never reached its count\(\)/); await p.close();
});

ui("sizes above an algorithm's cap are reported, not silently dropped", async () => {
  const p = await open(); await p.set("#algo-select", "fib-naive"); await p.set("#sizes-input", "40, 50, 60"); await run(p);
  assert.match(await status(p), /n = 40, 50, 60 skipped/); assert.doesNotMatch(await status(p), /Done/); await p.close();
});

ui("sizes typed as 1e3 or 4k are understood; nonsense is refused", async () => {
  const p = await open(); await p.set("#algo-select", "array-sum"); await p.set("#sizes-input", "1e3, 2^11, 4k, 8_000"); await run(p);
  assert.match(await text(p, "#table-host"), /1,000[\s\S]*2,048[\s\S]*4,000[\s\S]*8,000/);
  await p.set("#sizes-input", "100, lots, 400"); await press(p, "#run-btn"); await sleep(100); assert.match(await status(p), /lots/); await p.close();
});

ui("two equally-scaling algorithms are called a tie", async () => {
  const p = await open(); await press(p, '[data-mode="compare"]'); await p.set("#race-select", "search"); await p.set("#algo-a", "array-sum"); await p.set("#algo-b", "linear-search"); await p.set("#sizes-input", "1000, 2000, 4000, 8000"); await run(p);
  const t = await text(p, "#compare-note"); assert.match(t, /same way[\s\S]*level/i, t); await p.close();
});

ui("results follow the theme", async () => {
  const count = (p, [r, g, b]) => p.eval((r, g, b) => { const c = document.getElementById("chart"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - r) + Math.abs(d[i + 1] - g) + Math.abs(d[i + 2] - b) < 12) k++; return k; }, r, g, b);
  const p = await open(); await sleep(600); assert.ok(await count(p, [217, 134, 31]) > 60, "dark series colour"); await press(p, "#theme-btn"); await sleep(80);
  assert.ok(await count(p, [194, 122, 18]) > 60, "light series colour after switching"); await p.close();
});

ui("labels describe the run on screen, not the controls you moved since", async () => {
  const p = await open(); await p.set("#trials-range", "2"); await p.set("#seed-input", "999"); await press(p, '[data-metric="time"]');
  assert.match(await text(p, "#meas-sub"), /7 repeats[\s\S]*1234567/i); await p.close();
});

ui("changing tab does not re-interpret a finished head-to-head", async () => {
  const p = await open(); await press(p, '[data-mode="compare"]'); await p.set("#sizes-input", "100, 200, 400, 800"); await run(p); await press(p, '[data-mode="library"]'); await press(p, '[data-metric="ops"]'); await sleep(60);
  assert.doesNotMatch(await text(p, "#legend"), /neighbouring/); assert.match(await text(p, "#verdicts"), /Merge sort[\s\S]*Bubble sort/); await p.close();
});

ui("a constant that is a power of ten still plots on a log axis", async () => {
  const p = await open(); await custom(p, "(n) => { count(1000); }"); await press(p, '[data-scale="logy"]'); await run(p); await sleep(600);
  const amber = await p.eval(() => { const c = document.getElementById("chart"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 217) + Math.abs(d[i + 1] - 134) + Math.abs(d[i + 2] - 31) < 12) k++; return k; });
  assert.ok(amber > 60, "series pixels on the canvas: " + amber); await p.close();
});

ui("AI text never mixes two runs, and a theme change does not wipe it", async () => {
  const initScript = "window.fetch=async()=>{const e=new TextEncoder();return {ok:true,status:200,body:new ReadableStream({async start(c){for(let i=0;i<6;i++){c.enqueue(e.encode('data: '+JSON.stringify({type:'content_block_delta',delta:{type:'text_delta',text:'[AI '+i+']'}})+'\\n\\n'));await new Promise(r=>setTimeout(r,150));}c.close();}})}};";
  const p = await open({ initScript }); await p.eval(() => { document.getElementById("ai-key").value = "k"; }); await press(p, "#ai-explain"); await sleep(350);
  await p.set("#algo-select", "array-sum"); await p.set("#sizes-input", "1000, 2000, 4000"); await run(p); await sleep(1000);
  assert.doesNotMatch(await p.eval(() => document.getElementById("ai-text").textContent), /\[AI/, "tail of the old answer leaked into the new run");
  await press(p, "#ai-explain"); await sleep(1300); await press(p, "#theme-btn"); await sleep(80);
  assert.match(await p.eval(() => document.getElementById("ai-text").textContent), /\[AI 5\]/); await p.close();
});

ui("saved runs survive when IndexedDB refuses to open", async () => {
  const p = await open({ initScript: "Object.defineProperty(window,'indexedDB',{value:{open(){const r={};setTimeout(()=>{r.error=new Error('blocked');r.onerror&&r.onerror();},0);return r;}}});" });
  await press(p, "#save-btn"); await sleep(400); assert.match(await status(p), /Saved/); assert.equal(await p.eval(() => document.querySelectorAll(".saved-item").length), 1); assert.deepEqual(p.errors, []); await p.close();
});

ui("phone: no sideways scroll in any mode, and swiping over the chart scrolls the page", async () => {
  const p = await open({ width: 360, height: 740, mobile: true, dpr: 2 });
  for (const mode of ["library", "compare", "custom"]) { await press(p, `[data-mode="${mode}"]`); await run(p); for (const m of ["ops", "time", "space"]) { await press(p, `[data-metric="${m}"]`); assert.equal(await p.eval(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - 360), 0, mode + "/" + m + " is wider than the phone"); } }
  assert.notEqual(await p.eval(() => getComputedStyle(document.querySelector("canvas")).touchAction), "none"); await p.close();
});

// ---------- features ----------
ui("paste plain code, get a verdict: nothing to annotate", async () => {
  const p = await open(); await press(p, '[data-mode="custom"]'); await p.set("#algo-src", "function hasDup(xs) {\n  return xs.some((x, i) => xs.indexOf(x) !== i);\n}"); await p.set("#input-select", "sorted"); await p.set("#expected-select", "n2"); await run(p);
  assert.match(await text(p, "#verdicts"), /O\(n²\)[\s\S]*Matches the expected O\(n²\)/); await press(p, '[data-metric="space"]'); assert.match(await text(p, "#verdicts"), /isn't tracked automatically/);
  assert.match(await p.eval(() => document.getElementById("source-host").textContent), /hasDup/); assert.deepEqual(p.errors, []); await p.close();
});

ui("one click shows every input shape, ranked", async () => {
  const p = await open(); await p.set("#algo-select", "insertion-sort"); await press(p, '[data-dist="all"]'); await run(p); const t = await text(p, "#verdicts");
  assert.match(t, /Sorted[\s\S]*O\(n\)[\s\S]*Random[\s\S]*O\(n²\)/); assert.match(await text(p, "#ai-text"), /Same code, different inputs/); await p.close();
});

ui("six contenders at most; removing and adding keeps the colours in order", async () => {
  const p = await open(); await press(p, '[data-mode="compare"]'); assert.equal(await p.eval(() => document.querySelectorAll(".contender").length), 5);
  await press(p, "#add-contender"); assert.equal(await p.eval(() => document.getElementById("add-contender").hidden), true); await press(p, ".contender .iconbtn"); await run(p);
  assert.equal(await p.eval(() => document.querySelectorAll(".ranking tbody tr").length), 5); assert.deepEqual(p.errors, []); await p.close();
});

ui("a run can be shared by link, saved, reopened, exported and imported", async () => {
  const p = await open(); await p.set("#algo-select", "bfs"); await press(p, '[data-dist="all"]'); await p.set("#sizes-input", "50, 100, 200, 400, 800"); await run(p); const ops = () => p.eval(() => document.getElementById("table-host").innerText.match(/^(50|800)\t[\d,]+/gm).join());
  const before = await ops(); await press(p, "#save-btn"); await sleep(400); await press(p, "#share-btn"); await sleep(200); const hash = await p.eval(() => location.hash);
  const q = await open({}, hash); assert.equal(await q.eval(() => document.getElementById("table-host").innerText.match(/^(50|800)\t[\d,]+/gm).join()), before, "a link reproduces the counts exactly"); await q.close();
  await p.set("#algo-select", "array-sum"); await run(p); await press(p, ".saved-load"); await sleep(500); assert.equal(await ops(), before); assert.equal(await p.eval(() => document.getElementById("algo-select").value), "bfs");
  assert.deepEqual(p.errors, []); await p.close();
});

ui("shared code is never run before you press Run", async () => {
  const p = await open({ noWait: true }, "#r=" + encodeRun({ mode: "custom", sizes: [10, 20, 40, 80, 160], dist: "random", trials: 1, seed: 1, tasks: [{ genSrc: "(n) => n", runSrc: "(n) => { postMessage({ evil: 1 }); return n; }" }] }));
  await sleep(900); assert.match(await status(p), /has not been run/); assert.match(await text(p, "#verdicts"), /someone's code/); await p.close();
});

ui("an unsettled verdict offers a size that would settle it, and one click runs it", async () => {
  const p = await open(); await custom(p, "(n) => { count(Math.round(1000 * n * Math.sqrt(Math.log2(n)) * (1 + 0.012 * Math.sin(n)))); }", { sizes: "1000, 1200, 1450, 1750, 2100" }); await run(p);
  const had = await p.eval(() => { const b = document.querySelector("[data-suggest]"); if (b) b.click(); return b ? b.dataset.suggest : ""; });
  assert.ok(Number(had) > 2100, "a suggestion is offered"); await sleep(100); await idle(p); assert.ok((await text(p, "#table-host")).includes(Number(had).toLocaleString("en-US")));
  assert.deepEqual(p.errors, []); await p.close();
});

ui("keyboard only: tabs, chart and Run all work", async () => {
  const p = await open(); const key = async (k) => { await p.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k }); await p.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k }); };
  await p.eval(() => document.querySelector('[data-mode="library"]').focus()); await key("ArrowRight"); assert.equal(await p.eval(() => document.querySelector('[data-mode="compare"]').getAttribute("aria-pressed")), "true");
  await p.eval(() => document.getElementById("chart").focus()); await key("ArrowRight"); await sleep(50); assert.match(await p.eval(() => document.getElementById("tooltip").textContent), /n = 100/); await key("ArrowRight"); assert.match(await p.eval(() => document.getElementById("tooltip").textContent), /n = 200/); await p.close();
});

ui("CSV and picture exports contain the run", async () => {
  const p = await open(); const got = await p.eval(async () => { const made = []; const real = URL.createObjectURL; URL.createObjectURL = (b) => { made.push(b); return real(b); }; HTMLAnchorElement.prototype.click = function () {}; document.getElementById("export-csv").click(); document.getElementById("export-png").click(); await new Promise((r) => setTimeout(r, 900)); return [await made[0].text(), made[1].type, made[1].size]; });
  assert.match(got[0], /^series,input_shape,n,operations[\s\S]*Bubble sort,random,100,/); assert.equal(got[1], "image/png"); assert.ok(got[2] > 20000); await p.close();
});

// ---------- isolation, limits and small details ----------
const SPY = "(n) => { try { self.__stolen = localStorage.getItem('gb:prefs') || 'nothing'; } catch (e) { self.__stolen = 'blocked'; } let s = 0; for (let i = 0; i < n; i++) s++; return s; }";
const slowWorker = (ms) => "localStorage.setItem('gb:prefs', JSON.stringify({ apiKey: 'sk-ant-SECRET' })); const real = Worker.prototype.postMessage; Worker.prototype.postMessage = function (m, ...r) { if (m && m.type === 'ping') setTimeout(() => real.call(this, m, ...r), " + ms + "); else real.call(this, m, ...r); };";
ui("pasted code never runs on the page, even when the worker starts late or not at all", async () => {
  const late = await open({ initScript: slowWorker(4500), noWait: true }); await sleep(300); await custom(late, SPY); await late.until(() => !document.getElementById("run-btn").disabled, { label: "first run" }); await run(late);
  assert.equal(await late.eval(() => window.__stolen || "never ran here"), "never ran here"); assert.match(await text(late, "#verdicts"), /O\(n\)/, "it still ran, in the worker"); await late.close();
  const none = await open({ initScript: "localStorage.setItem('gb:prefs', '{\"apiKey\":\"sk-ant-SECRET\"}'); window.Worker = undefined;", noWait: true }); await sleep(300); await idle(none); await custom(none, SPY); await run(none);
  assert.equal(await none.eval(() => window.__stolen || "never ran here"), "never ran here"); assert.match(await status(none), /was not run/); await none.close();
});

ui("Stop works while the worker is still starting, and pressing it late does nothing", async () => {
  const p = await open({ initScript: slowWorker(5000), noWait: true }); await sleep(500); assert.equal(await p.eval(() => document.getElementById("run-btn").disabled), true);
  const t0 = Date.now(); await press(p, "#stop-btn"); await idle(p, 3000); assert.ok(Date.now() - t0 < 1500); assert.match(await status(p), /Stopped/);
  await press(p, "#stop-btn"); assert.doesNotMatch(await status(p), /Stopping/); await p.set("#sizes-input", "100, 200, 400, 800, 1600"); await run(p); assert.match(await status(p), /Done/); await p.close();
});

ui("whatever runs here can only reach the one allowed address", async () => {
  const p = await open(); const tried = await p.eval(async () => { const seen = []; document.addEventListener("securitypolicyviolation", (e) => seen.push(e.blockedURI)); let r; try { await fetch("https://example.invalid/x"); r = "sent"; } catch { r = "blocked"; } await new Promise((f) => setTimeout(f, 100)); return [r, seen.length]; });
  assert.deepEqual(tried, ["blocked", 1]);
  await custom(p, "(n) => { const names = ['indexedDB', 'caches', 'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'BroadcastChannel', 'Worker', 'importScripts', 'postMessage']; throw new Error('reachable: [' + names.filter((k) => typeof self[k] !== 'undefined') + '] ' + typeof structuredClone); }"); await run(p);
  assert.match(await status(p), /reachable: \[\] function/, "pasted code gets no storage and no network"); await p.close();
});

ui("a link with impossible sizes explains itself and the page stays alive", async () => {
  const p = await open({ noWait: true }, "#r=" + encodeRun({ mode: "library", sizes: [4999999, 5000000], dist: "random", trials: 1, seed: 1, tasks: [{ algoId: "matmul-naive" }] }));
  await sleep(300); await idle(p, 8000); assert.match(await status(p), /would not fit in a browser tab's memory/); await p.set("#algo-select", "array-sum"); await run(p); assert.match(await text(p, "#verdicts"), /O\(n\)/); await p.close();
});

ui("while measuring, nothing from the previous run is left on screen", async () => {
  const p = await open(); await p.set("#algo-select", "matmul-naive"); await press(p, "#run-btn"); await sleep(30);
  const t = await p.eval(() => document.getElementById("results").innerText + document.getElementById("chart").getAttribute("aria-label")); assert.doesNotMatch(t, /Bubble|O\(n²\)/); assert.match(t, /Measuring Matrix multiply/); await idle(p);
  await custom(p, "(n) => { throw new Error('no'); }"); await run(p); assert.doesNotMatch(await p.eval(() => document.getElementById("results").innerText + document.getElementById("chart").getAttribute("aria-label")), /Matrix/); await p.close();
});

ui("small things: active tab, word seeds, focus after removing, ranking on a phone", async () => {
  const p = await open({ width: 360, height: 740, mobile: true, dpr: 2 }); await p.set("#sizes-input", "10, 20, 40"); await press(p, '[data-mode="library"]'); assert.equal(await p.eval(() => document.getElementById("sizes-input").value), "10, 20, 40");
  await p.set("#seed-input", "hello"); await run(p); const seed = await p.eval(() => document.getElementById("seed-input").value); assert.match(seed, /^\d+$/); assert.notEqual(seed, "1234567"); assert.ok((await text(p, "#meas-sub")).includes(seed));
  await press(p, '[data-mode="compare"]'); await p.eval(() => { const b = document.querySelector(".contender .iconbtn"); b.focus(); b.click(); }); assert.equal(await p.eval(() => document.activeElement.id), "algo-a");
  await run(p); assert.ok(await p.eval(() => { const s = document.querySelector("#verdicts .table-scroll"); return s.scrollWidth <= s.clientWidth + 8; }), "the ranking fits without sideways scrolling"); await p.close();
});

ui("a link opened mid-run takes over cleanly, even one that cannot be used", async () => {
  const p = await open(), link = (o) => "#r=" + encodeRun({ mode: "library", sizes: [100, 200, 400], dist: "random", trials: 1, seed: 1, tasks: [{ algoId: "array-sum" }], ...o });
  for (const [hash, says] of [[link({ sizes: [100, 100] }), /at least 2/], [link({ tasks: [{ algoId: "gone" }] }), /could not be loaded/]]) {
    await p.set("#algo-select", "matmul-naive"); await press(p, "#run-btn"); await sleep(120); await p.eval((h) => { location.hash = h; }, hash); await sleep(1500);
    assert.match(await status(p), says); assert.doesNotMatch(await text(p, "#results"), /Measuring/); assert.equal(await p.eval(() => document.getElementById("run-btn").disabled), false);
  }
  await p.eval((h) => { location.hash = h; }, link({})); await sleep(100); await idle(p); assert.match(await text(p, "#verdicts"), /Array sum/); assert.deepEqual(p.errors, []); await p.close();
});
