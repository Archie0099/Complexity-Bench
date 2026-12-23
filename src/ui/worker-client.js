import { runBenchmark } from "../engine/engine-entry.js";

// Runs benchmarks off the page's thread and guarantees that Stop always works. The worker is trusted only
// after it answers a ping. If there is none, LIBRARY algorithms may run on the page instead; PASTED code
// never does: on the page it could read the saved API key, and an infinite loop could not be stopped.
//   run(config, { progress, done, error })     only the latest run's callbacks ever fire
//   stop()                                     asks nicely, then replaces the worker if it is stuck
export function createRunner(workerSource) {
  let generation = 0;
  let worker = null, current = null, nextId = 0, hopeless = false, waiting = [];
  const settle = () => { const w = waiting; waiting = []; w.forEach((f) => f()); };
  // Resolves to true as soon as there is a working worker, however late; false after `ms` or if there can't be one.
  const available = (ms) => (worker || hopeless ? Promise.resolve(!!worker) : new Promise((res) => { const t = setTimeout(() => res(!!worker), ms); waiting.push(() => { clearTimeout(t); res(!!worker); }); }));

  function boot() {
    worker = null; hopeless = false;
    if (!workerSource || !workerSource.trim() || workerSource.includes("{{WORKER_SRC}}")) { hopeless = true; return; }
    let w; try { const url = URL.createObjectURL(new Blob([workerSource], { type: "application/javascript" })); w = new Worker(url); setTimeout(() => URL.revokeObjectURL(url), 60000); } catch { hopeless = true; return; }
    const mine = ++generation;
    {
      w.onmessage = (ev) => {
        const m = ev.data || {};
        if (m.type === "pong") { if (mine === generation) { worker = w; settle(); } else w.terminate(); return; }
        const job = current; if (w !== worker || !job || m.id !== job.id) return;
        if (m.type === "progress") { job.seen(m); job.on.progress(m); }
        else if (m.type === "done") finish(job, () => job.on.done(m.results, m.cancelled));
        else if (m.type === "error") finish(job, () => job.on.error(m.message));
      };
      w.onerror = (e) => {
        if (e.preventDefault) e.preventDefault();
        if (mine === generation && !worker) { hopeless = true; settle(); }
        const job = current; if (w !== worker || !job) return;
        replace(); finish(job, () => job.on.error("The benchmark crashed, most likely out of memory. Try smaller sizes."));
      };
      w.postMessage({ type: "ping" });
    }
  }
  function replace() { if (worker) worker.terminate(); boot(); }
  function finish(job, callback) {
    if (current !== job) return; current = null;
    // Pasted code may have altered built-ins, and counting it slows some of them down for good: start clean.
    if (job.dirty && worker) replace();
    callback();
  }

  async function run(config, on) {
    abandon();
    const parts = new Map(), job = current = {
      id: ++nextId, on, cancelled: false, dirty: config.tasks.some((t) => t.custom),
      seen: (m) => { if (m.point) { if (!parts.has(m.key)) parts.set(m.key, new Map()); parts.get(m.key).set(m.n, m.point); } },
      partial: () => config.tasks.map((t) => ({ key: t.key, label: t.label, dist: t.dist, points: [...(parts.get(t.key) || new Map()).values()].sort((a, b) => a.n - b.n), skipped: [] }))
    };
    const pasted = job.dirty, hasWorker = await available(20000); if (current !== job) return;       // patient: a run on the page cannot be stopped mid-step
    job.started = true;
    if (hasWorker && worker) { job.inWorker = true; worker.postMessage({ type: "run", id: job.id, config }); return; }
    if (pasted) { finish(job, () => on.error("This browser did not start the background worker that keeps pasted code away from the page, so it was not run. Reload and try again.")); return; }
    try {
      const out = await runBenchmark(config, { yield: () => new Promise((r) => setTimeout(r, 0)), progress: (p) => { if (current === job) { job.seen(p); on.progress(p); } }, shouldCancel: () => job.cancelled || current !== job });
      finish(job, () => on.done(out.results, out.cancelled));
    } catch (e) { finish(job, () => on.error(e && e.message ? e.message : String(e))); }
  }
  function stop() {
    const job = current; if (!job) return; job.cancelled = true;
    if (!job.started) { finish(job, () => job.on.done(job.partial(), true)); return; }               // still waiting for the worker
    if (!job.inWorker) return;
    worker.postMessage({ type: "cancel" });
    // It can only hear that between steps. Stuck inside one (a huge n, an infinite loop)? Replace it and
    // keep the sizes that did finish.
    setTimeout(() => { if (current === job) { job.dirty = false; replace(); finish(job, () => job.on.done(job.partial(), true)); } }, 350);
  }
  // Forget the current run entirely (another one, or a saved one, is taking its place).
  function abandon() { const job = current; if (!job) return; current = null; job.cancelled = true; if (job.inWorker) replace(); }

  boot();
  return { run, stop, abandon };
}
