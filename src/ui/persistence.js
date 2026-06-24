import { SCHEMA_VERSION, APP_VERSION } from "../shared/constants.js";

// Saved-run persistence with graceful degradation: IndexedDB (primary) -> localStorage -> in-memory,
// so it never throws even in a private window or a restricted browser context. The store logic is
// backend-agnostic and pure enough to unit-test against the in-memory backend under Node. A SavedRun
// stores the full config INCLUDING its seed, so any saved run is bit-for-bit reproducible.

export const CURRENT_SCHEMA = SCHEMA_VERSION;

let _idCounter = 0;
export function genId() {
  return "run-" + Date.now().toString(36) + "-" + (_idCounter++).toString(36) + "-" + Math.floor(Math.random() * 1e6).toString(36);
}

// Bring a stored record up to the current schema. Pure - returns an upgraded COPY, never mutates
// the input (so listing the in-memory store doesn't rewrite the live records). Idempotent.
export function migrate(rec) {
  if (!rec) return rec;
  if ((rec.schema || 1) >= 2) return rec;
  const results = (rec.results && Array.isArray(rec.results.series))
    ? Object.assign({}, rec.results, {
        series: rec.results.series.map((s) => Array.isArray(s.points)
          ? Object.assign({}, s, {
              points: s.points.map((p) => Object.assign({}, p, {
                tMed: p.tMed == null ? p.time : p.tMed,
                samples: Array.isArray(p.samples) ? p.samples : (p.time != null ? [p.time] : [])
              }))
            })
          : s)
      })
    : rec.results;
  return Object.assign({}, rec, { schema: 2, appVersion: rec.appVersion || APP_VERSION, results });
}

// ---- backends: a tiny async key/value interface ----
export function memoryBackend() {
  const m = new Map();
  return {
    name: "memory",
    async get(k) { return m.get(k) || null; },
    async set(k, v) { m.set(k, v); },
    async getAll() { return [...m.values()]; },
    async remove(k) { m.delete(k); },
    async clear() { m.clear(); }
  };
}

export function localStorageBackend(prefix = "gb:run:") {
  return {
    name: "localStorage",
    async get(k) { const s = localStorage.getItem(prefix + k); return s ? JSON.parse(s) : null; },
    async set(k, v) { localStorage.setItem(prefix + k, JSON.stringify(v)); },   // may throw QuotaExceededError
    async getAll() {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) { try { out.push(JSON.parse(localStorage.getItem(key))); } catch { /* skip */ } }
      }
      return out;
    },
    async remove(k) { localStorage.removeItem(prefix + k); },
    async clear() {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key && key.startsWith(prefix)) keys.push(key); }
      keys.forEach((k) => localStorage.removeItem(k));
    }
  };
}

export function idbBackend(dbName = "complexity-bench", storeName = "runs") {
  const open = () => new Promise((res, rej) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName, { keyPath: "id" }); };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  const reqP = (makeReq) => open().then((db) => new Promise((res, rej) => { const r = makeReq(db); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  return {
    name: "indexeddb",
    async get(k) { return (await reqP((db) => db.transaction(storeName).objectStore(storeName).get(k))) || null; },
    async set(k, v) { await reqP((db) => db.transaction(storeName, "readwrite").objectStore(storeName).put(v)); },
    async getAll() { return (await reqP((db) => db.transaction(storeName).objectStore(storeName).getAll())) || []; },
    async remove(k) { await reqP((db) => db.transaction(storeName, "readwrite").objectStore(storeName).delete(k)); },
    async clear() { await reqP((db) => db.transaction(storeName, "readwrite").objectStore(storeName).clear()); }
  };
}

// Feature-test down the chain. Never throws.
export function pickBackend() {
  try { if (typeof indexedDB !== "undefined" && indexedDB) return idbBackend(); } catch { /* fall through */ }
  try {
    if (typeof localStorage !== "undefined" && localStorage) { const t = "gb:probe"; localStorage.setItem(t, "1"); localStorage.removeItem(t); return localStorageBackend(); }
  } catch { /* fall through */ }
  return memoryBackend();
}

export function createStore(backend) {
  return {
    backend,
    async save(run) {
      const rec = Object.assign({}, run, { schema: CURRENT_SCHEMA });
      if (!rec.id) rec.id = genId();
      if (rec.createdAt == null) rec.createdAt = Date.now();
      try { await backend.set(rec.id, rec); return rec.id; } catch { return false; }
    },
    async list() { const all = await backend.getAll(); return all.map(migrate).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); },
    async get(id) { const r = await backend.get(id); return r ? migrate(r) : null; },
    async remove(id) { try { await backend.remove(id); return true; } catch { return false; } },
    async exportAll() { return JSON.stringify({ schema: CURRENT_SCHEMA, exportedFrom: APP_VERSION, runs: await this.list() }); },
    async importAll(json) { const data = JSON.parse(json); let n = 0; for (const r of (data.runs || [])) { try { await backend.set(r.id, migrate(r)); n++; } catch { /* skip */ } } return n; }
  };
}

// ---- small key/value prefs (theme, seed, model, optional api key) ----
const PREFS_KEY = "gb:prefs";
export function loadPrefs() { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } }
export function savePrefs(prefs) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); return true; } catch { return false; } }
