import { SHARE_VERSION } from "../shared/constants.js";

// Config-only shareable links. Tiny and always-work because RESULTS are never encoded - only the
// run configuration is. Since the seed is included and the engine is deterministic, opening a link
// re-runs and reproduces identical operation counts. Custom-code links carry the source verbatim
// and the controller never auto-runs them (the recipient must press Run). Pure + isomorphic so it
// is unit-tested under Node with no DOM.

export function encodeRun(config) {
  return b64encode(JSON.stringify(compact(config)));
}

export function decodeRun(str) {
  if (!str) return null;
  let s = String(str).trim().replace(/^#/, "").replace(/^r=/, "");
  let obj;
  try { obj = JSON.parse(b64decode(s)); } catch { return null; }
  if (!obj || typeof obj !== "object" || !(obj.v >= 1 && obj.v <= SHARE_VERSION)) return null;     // older links still open; newer ones are refused
  try { return expand(obj); } catch { return null; }
}

// Validate a decoded config against the known algorithm ids (so a stale/garbled link is reported,
// not silently run with a missing algorithm).
// A link is UNTRUSTED input: anything that reaches the page must be one of a known set of values.
const MODES = ["library", "compare", "custom"];
export const DISTS = ["random", "sorted", "reversed", "nearly", "sparse", "dense", "all"];
export const MAX_SIZE = 5e6, MAX_SIZES = 40, MAX_TASKS = 6;
export function validateShared(config, knownIds) {
  if (!config) return { ok: false, reason: "could not decode the link" };
  if (!MODES.includes(config.mode)) return { ok: false, reason: "unknown mode" };
  if (!Array.isArray(config.sizes) || config.sizes.length < 2) return { ok: false, reason: "missing input sizes" };
  if (config.sizes.length > MAX_SIZES || !config.sizes.every((n) => Number.isInteger(n) && n > 0 && n <= MAX_SIZE)) return { ok: false, reason: "input sizes out of range" };
  if (config.dist != null && !DISTS.includes(config.dist)) return { ok: false, reason: "unknown input shape" };
  for (const k of ["trials", "seed"]) if (config[k] != null && !Number.isFinite(config[k])) return { ok: false, reason: "bad " + k };
  if (!Array.isArray(config.tasks) || config.tasks.length < (config.mode === "compare" ? 2 : 1)) return { ok: false, reason: "missing algorithm" };
  if (config.tasks.length > MAX_TASKS) return { ok: false, reason: "too many algorithms" };
  if (config.dist === "all" && config.mode !== "library") return { ok: false, reason: "unknown input shape" };
  if (!config.tasks.every((t) => t && typeof t === "object")) return { ok: false, reason: "missing algorithm" };
  if (config.mode === "custom" && !(typeof config.tasks[0].genSrc === "string" && typeof config.tasks[0].runSrc === "string")) return { ok: false, reason: "missing code" };
  if (config.mode !== "custom") {
    const unknown = config.tasks.map((t) => t.algoId).filter((id) => !knownIds.includes(id));
    if (unknown.length) return { ok: false, reason: "unknown algorithm: " + unknown.join(", "), unknown };
  }
  return { ok: true };
}

function compact(c) {
  const o = { v: SHARE_VERSION, m: c.mode, s: c.sizes, d: c.dist, t: c.trials, seed: c.seed };
  if (c.theme) o.th = c.theme;
  if (c.mode === "custom") {
    const t = c.tasks[0] || {};
    o.c = { g: t.genSrc, r: t.runSrc, mu: t.mutates !== false, e: c.expectedKey || "" };
  } else {
    o.a = c.tasks.map((t) => t.algoId);
  }
  return o;
}

function expand(o) {
  const config = { mode: o.m, sizes: o.s, dist: o.d, trials: o.t, seed: o.seed, theme: o.th || null };
  if (o.m === "custom") {
    config.tasks = [{ custom: true, genSrc: o.c.g, runSrc: o.c.r, mutates: o.c.mu !== false, key: "A", label: "Your function" }];
    config.expectedKey = o.c.e || "";
  } else {
    config.tasks = (o.a || []).map((id, i) => ({ algoId: id, key: String.fromCharCode(65 + i) }));
  }
  return config;
}

// --- UTF-8 safe URL-safe base64 (works in both browser and Node 22) ---
function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64decode(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
