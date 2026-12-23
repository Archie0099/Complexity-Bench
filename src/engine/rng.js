// Seeded, reproducible PRNG (mulberry32) with robust seeding from a number OR string.
// Everything rests on determinism: identical seed -> identical inputs -> identical operation
// counts, which is what makes runs reproducible, share-links re-runnable, and exact-count
// tests possible. Nothing in the engine ever calls Math.random().

// Mix any value (number or string) into a uint32 seed.
export function hashSeed(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    let h = seed >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b);
    h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b);
    h ^= h >>> 16;
    return h >>> 0;
  }
  const s = String(seed == null ? "complexity-bench" : seed);
  let h = 2166136261 >>> 0;                 // FNV-1a
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// makeRng(seed) -> next(): a function returning a float in [0, 1).
export function makeRng(seed) {
  let a = hashSeed(seed);
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer in [0, n).
export function rngInt(rng, n) { return Math.floor(rng() * n); }

// Combine several values into one seed (order-sensitive) - used to derive per-(size) streams.
export function mixSeed(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = typeof p === "number" && Number.isFinite(p) ? p.toString(36) : String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h = (h ^ 0x9e3779b9) >>> 0;              // separator between parts
  }
  return h >>> 0;
}

// Fisher–Yates shuffle in place using a seeded rng.
export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rngInt(rng, i + 1);
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}
