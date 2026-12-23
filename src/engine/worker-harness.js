import { getCatalog, runBenchmark } from "./engine-entry.js";

// Entry point for the Web Worker. The build bundles this file (which pulls in the whole engine
// graph) into a Blob the controller spins up. It runs the IDENTICAL engine code as the page, so
// the worker can never drift from the main-thread fallback or the on-screen Source view.
let cancelled = false;

// Yield a real task, not a resolved promise: a microtask never lets the "cancel" message in, so Stop
// was silently ignored until the whole run had finished.
const nextTask = () => new Promise((r) => setTimeout(r, 0));

self.onmessage = async (e) => {
  const msg = e.data || {};
  if (msg.type === "ping") { self.postMessage({ type: "pong" }); return; }
  if (msg.type === "catalog") { self.postMessage({ type: "catalog", catalog: getCatalog() }); return; }
  if (msg.type === "cancel") { cancelled = true; return; }
  if (msg.type === "run") {
    cancelled = false;
    try {
      const out = await runBenchmark(msg.config, {
        yield: nextTask,
        progress: (p) => self.postMessage({ type: "progress", id: msg.id, ...p }),
        shouldCancel: () => cancelled
      });
      self.postMessage({ type: "done", id: msg.id, results: out.results, cancelled: out.cancelled });
    } catch (err) {
      self.postMessage({ type: "error", id: msg.id, message: err && err.message ? err.message : String(err) });
    }
  }
};
