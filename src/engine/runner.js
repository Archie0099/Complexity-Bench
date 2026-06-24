import { makeCounters } from "./counters.js";
import { makeRng, mixSeed } from "./rng.js";
import { ALGOS } from "./algorithms/index.js";
import { DEFAULT_SEED } from "../shared/constants.js";

// Normalise a task spec (built-in id OR user-supplied custom source) into a uniform shape.
function resolveTask(t, i) {
  const key = t.key != null ? t.key : "t" + i;
  if (t.custom) {
    return {
      key, label: t.label || "Your function", custom: true,
      genSrc: t.genSrc, runSrc: t.runSrc,
      mutates: t.mutates !== false, amortized: !!t.amortized, sizeCap: t.sizeCap || null
    };
  }
  const A = ALGOS[t.algoId];
  if (!A) throw new Error("Unknown algorithm: " + t.algoId);
  return {
    key, label: A.name, algoId: t.algoId, descriptor: A,
    mutates: !!A.mutates, amortized: !!A.amortized, sizeCap: A.sizeCap || null
  };
}

// Bind a task's gen/run to a specific counters context + rng for one (task, size) cell.
// Built-ins receive ctx = { count, alloc, free, rng }. Custom user code gets the same hooks
// injected as bare parameters (count/alloc/free/rng) so a pasted "(input) => result" can just
// call count() - matching v1's ergonomics.
function bindTask(task, c, rng) {
  if (task.custom) {
    const gen = new Function("count", "alloc", "free", "rng", "return (" + task.genSrc + ");")(c.count, c.alloc, c.free, rng);
    const run = new Function("count", "alloc", "free", "rng", "return (" + task.runSrc + ");")(c.count, c.alloc, c.free, rng);
    return { gen: (n, dist) => gen(n, dist), run: (input) => run(input) };
  }
  const A = task.descriptor;
  const ctx = { count: c.count, alloc: c.alloc, free: c.free, rng };
  return { gen: (n, dist) => A.gen(n, dist, rng), run: (input) => A.run(input, ctx) };
}

const now = (typeof performance !== "undefined" && performance.now)
  ? () => performance.now()
  : () => Date.now();

// runBenchmark(config, hooks) - async, cancellable, chunked.
//   config: { tasks:[{algoId,key}|{custom,genSrc,runSrc,mutates,key,label}], sizes, dist, trials, seed }
//   hooks:  { yield, progress, shouldCancel }
// Returns { results:[{key,label,amortized,points:[{n,time,tMed,tLo,tHi,ops,space,samples,opsPerN?}]}], cancelled }
export async function runBenchmark(config, hooks) {
  hooks = hooks || {};
  const yieldFn = hooks.yield || (() => Promise.resolve());
  const progress = hooks.progress || (() => {});
  const shouldCancel = hooks.shouldCancel || (() => false);

  const tasks = config.tasks.map(resolveTask);
  const dist = config.dist || "random";
  const trials = Math.max(1, (config.trials | 0) || 5);
  const seed = Number.isFinite(config.seed) ? config.seed : DEFAULT_SEED;

  const baseSizes = config.sizes.slice().sort((a, b) => a - b);
  const taskSizes = tasks.map((t) => baseSizes.filter((n) => !t.sizeCap || n <= t.sizeCap));
  const results = tasks.map((t) => ({ key: t.key, label: t.label, amortized: t.amortized, points: [] }));

  let total = 0; taskSizes.forEach((s) => { total += s.length; });
  let done = 0;

  for (let ti = 0; ti < tasks.length; ti++) {
    const task = tasks[ti];
    const sizes = taskSizes[ti];
    for (let si = 0; si < sizes.length; si++) {
      if (shouldCancel()) return { results, cancelled: true };
      const n = sizes[si];
      const c = makeCounters();
      const rng = makeRng(mixSeed(seed, task.key, n));   // per-(task,size) reproducible stream
      const bound = bindTask(task, c, rng);

      // warm-up (let the JIT compile) - not recorded
      try { const w = bound.gen(n, dist); c.reset(); bound.run(w); }
      catch (e) { throw new Error('"' + task.label + '" failed at n=' + n + ": " + (e && e.message ? e.message : e)); }

      const times = []; let opsSum = 0, spaceMax = 0;
      for (let tr = 0; tr < trials; tr++) {
        const input = bound.gen(n, dist);
        c.reset();
        let t0, t1, reps = 1;
        if (!task.mutates) {
          // read-only: safe to repeat on the same input; time a batch if a single run is too fast
          t0 = now(); bound.run(input); t1 = now();
          const dt = t1 - t0;
          if (dt < 1) {
            reps = Math.min(2000, Math.max(1, Math.ceil(1.5 / Math.max(dt, 0.0004))));
            c.reset();
            t0 = now();
            for (let rr = 0; rr < reps; rr++) bound.run(input);
            t1 = now();
          }
          times.push((t1 - t0) / reps);
          opsSum += (reps > 1 ? c.ops / reps : c.ops);
          if (c.peak > spaceMax) spaceMax = c.peak;
        } else {
          // mutating: one timed run per trial on a fresh input
          t0 = now(); bound.run(input); t1 = now();
          times.push(t1 - t0);
          opsSum += c.ops;
          if (c.peak > spaceMax) spaceMax = c.peak;
        }
      }
      times.sort((a, b) => a - b);
      const med = times[Math.floor(times.length / 2)];
      const ops = opsSum / trials;
      const point = {
        n, time: med, tMed: med, tLo: times[0], tHi: times[times.length - 1],
        ops, space: spaceMax, samples: times.slice()
      };
      if (task.amortized) point.opsPerN = ops / n;
      results[ti].points.push(point);
      done++;
      progress({ done, total, n, label: task.label, ti, key: results[ti].key, point });
      await yieldFn();
    }
  }
  return { results, cancelled: false };
}
