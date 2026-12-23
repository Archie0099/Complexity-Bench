import { makeCounters } from "./counters.js";
import { makeRng, mixSeed } from "./rng.js";
import { ALGOS } from "./algorithms/index.js";
import { instrument, compile, callsHook, chargeBuiltins } from "./instrument.js";
import { DEFAULT_SEED } from "../shared/constants.js";

// Measures algorithms in two SEPARATE passes, because one run cannot do both jobs well:
//   count  instrumented code, a fresh seeded input per repeat  -> exact operation and memory counts
//   time   clean code with every counter stripped out          -> wall-clock time of the algorithm itself
// The time pass warms the code up first, repeats fast runs in batches until the clock can see them, and
// goes round all the sizes again and again instead of finishing one before the next, so a hiccup or a
// slow warm-up hits every size alike and cannot masquerade as growth.

// Normalise a task spec (built-in id OR pasted source) into a uniform shape.
function resolveTask(t, i, config) {
  const key = t.key != null ? t.key : "t" + i, dist = t.dist || config.dist || "random";
  if (t.custom) {
    return { key, dist, label: t.label || "Your function", custom: true, genSrc: t.genSrc, runSrc: t.runSrc, counting: countingMode(t.runSrc), tracksSpace: callsHook(t.runSrc, "alloc"), amortized: false, sizeCap: null, cells: () => 0 };
  }
  const A = ALGOS[t.algoId];
  if (!A) throw new Error("Unknown algorithm: " + t.algoId);
  return { key, dist, label: t.label || A.name, algo: A, mutates: !!A.mutates, counting: "builtin", tracksSpace: true, amortized: !!A.amortized, sizeCap: A.sizeCap || null, maxRepeats: A.maxRepeats || Infinity, cells: A.cells || ((n) => n) };
}

// How will operations be counted in this pasted code? "manual" if it calls count() itself, "auto" if we can
// add the ticks, "none" if it uses syntax the instrumenter cannot handle (timing still works).
export function countingMode(src, ignoreHook) {
  if (!ignoreHook && callsHook(src, "count")) return "manual";
  try { compileCustom(instrument(src), { count: nothing, alloc: nothing, free: nothing }, () => 0.5, true); return "auto"; } catch { return "none"; }
}

// Pasted code gets a Math whose random() is the seeded stream, so it is reproducible even if it calls
// Math.random() (the app promises "same seed, same counts").
function seededMath(rng) {
  const M = Object.create(Math);
  Object.defineProperty(M, "random", { value: rng });
  return M;
}
const nothing = () => {};
function compileCustom(src, c, rng, ticked) {
  const tick = () => { c.count(1); return true; };
  const keys = (o) => { let k = 0; for (const x in o) k++; c.count(k); return o; };       // eslint-disable-line no-unused-vars
  const hooks = { count: c.count, alloc: c.alloc, free: c.free, rng }, extra = { Math: seededMath(rng) };
  if (ticked) Object.assign(extra, { __tick: tick, __keys: keys, __list: (l) => { if (l) c.count(l.length || 0); return l; }, __own: (o) => { if (o !== null && typeof o === "object") c.count(Reflect.ownKeys(o).length); return o; } });
  // hand over only the hooks the code really calls, so it can use names like `count` for its own variables
  for (const k of Object.keys(hooks)) if (callsHook(src, k)) extra[k] = hooks[k];
  return compile(src, Object.keys(extra), Object.values(extra));
}
// A generator may return { args: [a, b] } to call a function that takes several arguments.
const MAX_YIELDS = 5e6, kindOf = (v) => Object.prototype.toString.call(v);
function invoke(f, input) {
  const out = input && typeof input === "object" && Array.isArray(input.args) && Object.keys(input).length === 1 ? f(...input.args) : f(input);
  // A generator has done nothing yet: run it to the end, if it has one.
  if (kindOf(out) === "[object Generator]") { let last, k = 0; for (const x of out) { last = x; if (++k > MAX_YIELDS) throw new Error("the generator never ended (stopped after " + MAX_YIELDS.toLocaleString("en-US") + " values)"); } return last; }
  return out;
}
const isAsync = (out) => !!out && (typeof out.then === "function" || typeof out[Symbol.asyncIterator] === "function");

function makeGen(task, rng) {
  if (!task.custom) return (n) => task.algo.gen(n, task.dist, rng);
  const f = compileCustom(task.genSrc, { count: nothing, alloc: nothing, free: nothing }, rng);
  return (n) => f(n, task.dist);
}
function makeCountedRun(task, c, rng) {
  if (!task.custom) { const ctx = { count: c.count, alloc: c.alloc, free: c.free, rng }; return (input) => task.algo.run(input, ctx); }
  if (task.counting !== "auto") { const f = compileCustom(task.runSrc, c, rng); return (input) => invoke(f, input); }
  const f = compileCustom(instrument(task.runSrc), c, rng, true);
  return (input) => { const restore = chargeBuiltins(c.count); try { return invoke(f, input); } finally { restore(); } };
}

// Does pasted code remember earlier calls (say, a memo table outside the function)? Then a second call on
// the same input does far less work, and repeating it would measure the cache instead of the algorithm.
function remembers(run, c, clone, first) {
  if (!clone || first <= 8) return false;
  for (let i = 0; i < 2; i++) { c.reset(); run(clone()); if (c.ops >= 0.6 * first) return false; }
  return true;
}

// The algorithm with its instrumentation removed, compiled fresh so that nothing the counting pass did
// to the optimiser carries over. Counter calls in the library are always whole statements.
export function stripCounters(src) { return src.replace(/\bcount\(\);?/g, "").replace(/\b(?:alloc|free)\([^()]*\);?/g, ""); }
export function makeTimedRun(task, rng) {
  if (task.custom) { const f = compileCustom(task.runSrc, { count: nothing, alloc: nothing, free: nothing }, rng); return (input) => invoke(f, input); }
  const run = new Function("return ({" + stripCounters(task.algo.run.toString()) + "}).run;")(), ctx = { count: nothing, alloc: nothing, free: nothing, rng };
  return (input) => run(input, ctx);
}

const now = (typeof performance !== "undefined" && performance.now) ? () => performance.now() : () => Date.now();
// Browsers blur the clock (0.1 ms in Chrome, 1 ms in Firefox/Safari). Measure how much.
export function clockResolution() {
  let best = Infinity;                                             // the best of many ticks: any single one can be stretched by a busy machine
  for (let i = 0; i < 24; i++) { const a = now(); let b = a; for (let k = 0; k < 5e6 && b === a; k++) b = now(); if (b > a) best = Math.min(best, b - a); }
  return isFinite(best) ? Math.min(best, 4) : 1;
}
let sink;                                                          // results escape here, so no run can be optimised away
const flat = (a) => a.length === 0 || a[0] === null || typeof a[0] !== "object";
// Copying drops the methods of class instances, so an input containing any is made afresh instead. Looks at
// the top few levels only: that is where they are.
function hasInstances(v, depth) {
  if (v === null || typeof v !== "object" || ArrayBuffer.isView(v)) return false;
  if (!Array.isArray(v) && !(v instanceof Map) && !(v instanceof Set) && ![Object.prototype, null].includes(Object.getPrototypeOf(v))) return true;
  return depth > 0 && (v instanceof Map || v instanceof Set ? [...v].slice(0, 20) : Object.values(v).slice(0, 20)).some((x) => hasInstances(x, depth - 1));
}
function cloner(input) {
  if (input === null || typeof input !== "object") return () => input;
  if (Array.isArray(input) && flat(input)) return () => input.slice();
  if (ArrayBuffer.isView(input) && input.slice) return () => input.slice();
  if (hasInstances(input, 3)) return null;
  try { structuredClone(input); return () => structuredClone(input); } catch { return null; }
}
// mean and its standard error
function stats(a) { const m = a.reduce((s, x) => s + x, 0) / a.length; return [m, a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1) / a.length) : 0]; }

// The least a library algorithm's time can grow, as a power of n: its textbook class. Keeps a hiccup in a
// small run from making growth look flat, which once let a run start that would have taken hours.
const LEAST_POWER = { n: 1, nloglogn: 1, nlogn: 1, nk: 1.5, nsqrtn: 1.5, n2: 2, n2logn: 2, n3: 3 };
const WATCH_MS = 400;                                               // shortest time spent on repeats, per run
const MAX_CELLS = 2.5e7, MAX_TOTAL_CELLS = 9e7;                     // input values held at once: per size, and for the whole run
const MAX_RUN_MS = 12000;                                          // a single run predicted to take longer is skipped

// runBenchmark(config, hooks) - async, cancellable.
//   config: { tasks:[{algoId,key,dist?}|{custom,genSrc,runSrc,key,label}], sizes, dist, trials, seed, timing? }
//   hooks:  { yield, progress, shouldCancel }
// -> { results:[{ key, label, dist, amortized, counting, tracksSpace, points, skipped:[{n, why: cap|memory|slow, ms?}] }], cancelled }
//    point: { n, ops, opsSe, space, spaceSe, time, timeSe, tMed, tLo, tHi, samples, opsPerN? }
export async function runBenchmark(config, hooks) {
  hooks = hooks || {};
  const yieldFn = hooks.yield || (() => Promise.resolve()), progress = hooks.progress || nothing, shouldCancel = hooks.shouldCancel || (() => false);
  const tasks = config.tasks.map((t, i) => resolveTask(t, i, config));
  const trials = Math.max(1, (config.trials | 0) || 5), seed = Number.isFinite(config.seed) ? config.seed : DEFAULT_SEED;
  const sizes = [...new Set(config.sizes)].sort((a, b) => a - b);

  const lanes = tasks.map((task) => ({
    task, points: new Map(), cost: [], limit: Infinity, least: (task.algo && LEAST_POWER[task.algo.expectedKey]) || 0,
    sizes: [], skipped: []
  }));
  // Decide what fits in memory before building anything: an n×n grid at n = 5,000,000 would take the tab down.
  let held = 0;
  for (const n of sizes) for (const L of lanes) {
    const cells = L.task.cells(n, L.task.dist), why = L.task.sizeCap && n > L.task.sizeCap ? "cap" : cells > MAX_CELLS || held + cells > MAX_TOTAL_CELLS ? "memory" : null;
    if (why) L.skipped.push({ n, why }); else { L.sizes.push(n); held += cells; }
  }
  const results = () => lanes.map((L) => ({ key: L.task.key, label: L.task.label, dist: L.task.dist, amortized: L.task.amortized, counting: L.task.counting, tracksSpace: L.task.tracksSpace, fellBack: !!L.task.fellBack, countStopped: L.countStopped || null, points: [...L.points.values()].filter((p) => p.counted || p.samples.length).sort((a, b) => a.n - b.n).map(({ counted, ...p }) => p), skipped: L.skipped }));
  const pointAt = (L, n) => { let p = L.points.get(n); if (!p) L.points.set(n, p = { n, ops: 0, opsSe: 0, space: 0, spaceSe: 0, time: 0, timeSe: 0, tMed: 0, tLo: 0, tHi: 0, samples: [], counted: false }); return p; };

  const rounds = config.timing === false ? 0 : trials, total = lanes.reduce((s, L) => s + L.sizes.length, 0) * (1 + (rounds ? 1 : 0));
  let done = 0, lastYield = now(), cancelled = false;
  const report = (L, n, phase, p) => { done++; progress({ done: Math.min(done, total), total, n, phase, label: L.task.label, key: L.task.key, point: p && { ...p } }); };
  const breathe = async (force) => { if (force || now() - lastYield > 40) { await yieldFn(); lastYield = now(); } if (shouldCancel()) cancelled = true; return cancelled; };
  const attempt = (L, n, f) => { try { return f(); } catch (e) { throw new Error("“" + L.task.label + "” failed at n = " + n + ": " + (e && e.message ? e.message : e)); } };

  // From how the cost has grown so far, how long would one run at n take? Growth is judged both from the
  // previous size and from the first one, and the worse answer wins: a hiccup at one size could otherwise
  // hide the growth and let a run start that takes minutes.
  const grain = Math.max(1e-3, clockResolution());                  // a reading of 0 means "less than one tick", not "no time"
  const predict = (L, n) => {
    const c = L.cost, b = c[c.length - 1]; if (c.length < 2 || !(b.ms > (L.least ? 0.2 : 5))) return 0;
    return Math.max(...[c[0], c[c.length - 2]].map((a) => { const g = Math.max(Math.log(b.ms / Math.max(a.ms, grain)), L.least * Math.log(b.n / a.n)); return g <= 0 ? b.ms : b.ms * Math.exp(g * Math.log(n / b.n) / Math.log(b.n / a.n)); }));
  };
  const tooSlow = (L, n) => {
    if (n >= L.limit) return true;
    pilot(L, n);
    if (predict(L, n) < MAX_RUN_MS) return false;
    // Before giving up on a size, look again: one hiccup in an earlier reading can fake enormous growth.
    for (const c of new Set([L.cost[0], ...L.cost.slice(-2)])) for (let i = 0; i < 2 && c.ms < 3000; i++) { const t0 = now(); c.again(); c.ms = Math.min(c.ms, now() - t0); }
    if (predict(L, n) < MAX_RUN_MS) return false;
    L.limit = n; for (const m of L.sizes) if (m >= n) L.skipped.push({ n: m, why: "slow", ms: predict(L, m) });
    return true;
  };
  // About to go beyond anything the algorithm normally gets, without having come close to it? Try its two
  // largest normal sizes first, so that there is something to predict from.
  const pilot = (L, next) => {
    const usual = L.task.algo && L.task.algo.sizes; if (!usual || L.piloted || next <= usual[usual.length - 1] || (L.cost.length > 1 && L.cost[L.cost.length - 1].n >= usual[usual.length - 2])) return;
    L.piloted = true;
    for (const n of usual.slice(-2)) { const again = () => makeCountedRun(L.task, makeCounters(), makeRng(1))(makeGen(L.task, makeRng(1))(n)), t0 = now(); again(); L.cost.push({ n, ms: now() - t0, again }); }
  };
  const streams = (n) => [makeRng(mixSeed(seed, "input", n)), makeRng(mixSeed(seed, "run", n))];   // inputs depend on (seed, size) only: rivals get identical ones

  const countPass = async (chosen = lanes) => {
    for (const n of sizes) for (const L of chosen) {
      if (!L.sizes.includes(n) || tooSlow(L, n)) continue;
      if (await breathe(true)) return;
      if (L.task.counting === "none") { report(L, n, "count"); continue; }
      const [genRng, runRng] = streams(n), c = makeCounters(), ops = [], space = [], p = pointAt(L, n);
      const gen = attempt(L, n, () => makeGen(L.task, genRng)), fresh = () => makeCountedRun(L.task, c, runRng); let run = attempt(L, n, fresh);
      // maxRepeats: building the input dwarfs the run (big graphs) and counts barely vary. A fixed number, not
      // a time limit, so that the same seed gives the same counts on a slow machine and a fast one.
      const repeats = Math.min(trials, L.task.maxRepeats || Infinity);
      for (let t = 0; t < repeats; t++) {
        const input = attempt(L, n, () => gen(n));
        if (t && L.task.custom) run = attempt(L, n, fresh);           // a new copy each time, so nothing it cached outside itself carries over
        const clone = !t && L.task.custom && !L.caches ? cloner(input) : null, again = clone && clone();
        c.reset(); let out; const t0 = now();
        try { out = attempt(L, n, () => run(input)); } catch (e) {
          // Counting makes every call a little bigger. If only that tipped deep recursion over, keep the timings.
          if (!/call stack|too much recursion/i.test(e.message) || !p.samples.length) throw e;
          L.countStopped = Math.min(n, L.countStopped || n); break;
        }
        const ms = now() - t0;
        if (isAsync(out)) throw new Error("“" + L.task.label + "” is async. Only ordinary (synchronous) functions can be measured.");
        ops.push(c.ops); space.push(c.peak);
        if (clone) { let first = true; L.caches = remembers(run, c, () => { if (first) { first = false; return again; } return clone(); }, c.ops); }
        if (t === 0 && !L.cost.some((x) => x.n === n)) L.cost.push({ n, ms, again: () => fresh()(gen(n)) });
        if (t === 2 && ops[0] === ops[1] && ops[1] === ops[2] && space[0] === space[1] && space[1] === space[2]) break;     // the count does not depend on the data
        if (await breathe()) return;
      }
      if (L.countStopped) { Object.assign(p, { ops: null, space: null, counted: true }); report(L, n, "count", p); continue; }
      [p.ops, p.opsSe] = stats(ops); [p.space, p.spaceSe] = stats(space); p.counted = true;
      if (L.task.amortized) p.opsPerN = p.ops / n;
      report(L, n, "count", p);
    }
    // The code mentions count() but never got to it: count automatically after all.
    const silent = chosen.filter((L) => L.task.counting === "manual" && L.points.size && [...L.points.values()].every((p) => p.ops === 0) && countingMode(L.task.runSrc, true) === "auto");
    for (const L of silent) Object.assign(L.task, { counting: "auto", fellBack: true });
    if (silent.length) await countPass(silent);
    // Code that answers from a cache was timed answering from it. Time it again, a new copy for every run.
    const cached = chosen.filter((L) => L.caches && !L.retimed && L.task.custom);
    for (const L of cached) { L.retimed = true; L.cost = []; }
    if (cached.length && !cancelled) await timePass(cached);
  };

  const timePass = async (chosen = lanes) => {
    if (!rounds) return;
    const target = Math.max(1.5, 20 * clockResolution()), jobs = [];
    for (const L of chosen) {
      const fresh = () => makeTimedRun(L.task, makeRng(mixSeed(seed, "time"))), run = attempt(L, L.sizes[0], fresh), fixed = !L.task.custom && !L.task.mutates;
      const caches = !!L.caches; let warm = 0;
      for (const n of L.sizes) {
        if (tooSlow(L, n)) continue;
        if (await breathe(true)) return;
        const gen = makeGen(L.task, streams(n)[0]), input = attempt(L, n, () => gen(n)), clone = fixed ? () => input : cloner(input) || (() => gen(n));
        // warm up on the small sizes until the optimiser has had its say, then take a first estimate
        let est = Infinity, k = 0;
        do { const x = clone(), go = caches ? fresh() : run, t0 = now(); sink = attempt(L, n, () => go(x)); const dt = now() - t0; est = Math.min(est, dt); warm += dt; k++; } while ((k < 3 || (warm < 40 && k < 400)) && est < 200);
        if (!L.cost.some((x) => x.n === n)) L.cost.push({ n, ms: est, again: () => (caches ? fresh() : run)(clone()) });
        const free = fixed || input === null || typeof input !== "object";
        const weight = free ? 1 : Array.isArray(input) || ArrayBuffer.isView(input) ? Math.max(1, input.length) : 4 * n;
        jobs.push({ L, n, run, fresh: caches ? fresh : null, clone, free, input, est, most: caches ? 200 : free ? 200000 : Math.max(1, Math.floor(3e6 / weight)), samples: [] });
      }
    }
    const batch = (J, reps) => {
      if (J.fresh) { const todo = Array.from({ length: reps }, () => [J.fresh(), J.clone()]), t = now(); for (let r = 0; r < reps; r++) sink = todo[r][0](todo[r][1]); return now() - t; }
      const pool = J.free ? null : Array.from({ length: reps }, J.clone);
      const t0 = now();
      if (pool) for (let r = 0; r < reps; r++) sink = J.run(pool[r]); else for (let r = 0; r < reps; r++) sink = J.run(J.input);
      return now() - t0;
    };
    // Too short for the clock? Enlarge the batch and say so. (Judged on the faster of two tries: a hiccup
    // during a single one used to pass for a long enough batch, and the real readings then came out as 0.)
    const grow = (J, dt) => {
      if (dt >= target * 0.7 || J.reps >= J.most) return false;
      J.reps = Math.min(J.most, Math.max(J.reps * 2, Math.ceil(J.reps * Math.min(64, target / Math.max(dt, target / 64))))); return true;
    };
    // size each batch so the clock can resolve it
    for (const J of jobs) {
      J.reps = 1; if (J.est < target) for (let i = 0; i < 12 && J.reps < J.most; i++) { if (!grow(J, attempt(J.L, J.n, () => Math.min(batch(J, J.reps), batch(J, J.reps))))) break; }
      if (await breathe()) return;
    }
    // At least `trials` rounds; quick algorithms get more, because a system hiccup lasts ~20 ms and would
    // otherwise cover every repeat of some size. Watching for WATCH_MS lets each size catch a calm moment.
    let ticks = 0; const began = now(), short = (J) => J.samples.length < (J.est > 400 ? Math.min(3, rounds) : rounds);
    for (let r = 0; jobs.some(short) || (rounds > 1 && r < 80 && now() - began < WATCH_MS); r++) {
      for (const J of r % 2 ? jobs.slice().reverse() : jobs) {
        if (J.est > 400 && !short(J)) continue;                          // slow runs are steady; three readings are enough
        let dt = attempt(J.L, J.n, () => batch(J, J.reps));
        for (let i = 0; i < 6 && dt < target * 0.35 && grow(J, dt); i++) { J.samples.length = 0; dt = attempt(J.L, J.n, () => batch(J, J.reps)); }   // earlier short readings were too coarse to keep
        J.samples.push(dt / J.reps);
        const p = pointAt(J.L, J.n), s = J.samples.slice().sort((x, y) => x - y);
        // The fastest repeat is the reading: every repeat does identical work, so anything slower is the
        // machine interfering. (On a laptop the median wandered by 2-3x; the minimum by a few percent.)
        p.time = p.tLo = s[0]; p.tHi = s[s.length - 1]; p.tMed = s[s.length >> 1]; p.samples = J.samples.slice();
        p.timeSe = s.length > 1 ? (s[1] - s[0]) / 2 : 0;
        const want = Math.min(jobs.length, Math.floor((++ticks / (rounds * jobs.length)) * jobs.length));
        while (ticks && done < total - jobs.length + want) report(J.L, J.n, "time", p);
        if (await breathe()) return;
      }
    }
  };

  // Counting pasted code swaps out built-ins, which can slow the engine's fast paths afterwards, so its
  // clean timings are taken first. Library code is counted first: the curve appears sooner.
  const order = tasks.some((t) => t.custom) ? [timePass, countPass] : [countPass, timePass];
  for (const pass of order) { await pass(); if (cancelled) break; }
  return { results: results(), cancelled };
}
