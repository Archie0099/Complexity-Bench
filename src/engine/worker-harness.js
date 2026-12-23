import { getCatalog, runBenchmark } from "./engine-entry.js";

// Entry point for the Web Worker. The build bundles this file (which pulls in the whole engine
// graph) into a Blob the controller spins up. It runs the IDENTICAL engine code as the page, so
// the worker can never drift from the main-thread fallback or the on-screen Source view.
let cancelled = false;

const post = self.postMessage.bind(self);
// Pasted code has no business with storage, the network or the page: take those away before running any.
// (The worker is thrown away afterwards, so nothing needs putting back.)
function lockDown() {
  for (const name of ["indexedDB", "caches", "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "BroadcastChannel", "Worker", "importScripts", "postMessage"]) {
    for (let o = globalThis; o; o = Object.getPrototypeOf(o)) if (Object.prototype.hasOwnProperty.call(o, name)) { try { Object.defineProperty(o, name, { value: undefined, configurable: false, writable: false }); } catch { /* fixed by the browser */ } }
  }
}

// Yield a real task, not a resolved promise: a microtask never lets the "cancel" message in, so Stop
// was silently ignored until the whole run had finished.
const nextTask = () => new Promise((r) => setTimeout(r, 0));

self.onmessage = async (e) => {
  const msg = e.data || {};
  if (msg.type === "ping") { post({ type: "pong" }); return; }
  if (msg.type === "catalog") { post({ type: "catalog", catalog: getCatalog() }); return; }
  if (msg.type === "cancel") { cancelled = true; return; }
  if (msg.type === "run") {
    cancelled = false;
    if (msg.config.tasks.some((t) => t.custom)) lockDown();
    try {
      const out = await runBenchmark(msg.config, {
        yield: nextTask,
        progress: (p) => post({ type: "progress", id: msg.id, ...p }),
        shouldCancel: () => cancelled
      });
      post({ type: "done", id: msg.id, results: out.results, cancelled: out.cancelled });
    } catch (err) {
      post({ type: "error", id: msg.id, message: err && err.message ? err.message : String(err) });
    }
  }
};
