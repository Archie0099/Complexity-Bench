// The engine's public namespace. The build evaluates this graph on the main thread (catalogue +
// fallback runner) AND inlines it into the Web Worker blob, so the worker runs the identical
// code. Nothing here touches the DOM, which is what lets the whole core run under `node --test`.
export { getCatalog } from "./catalog.js";
export { runBenchmark } from "./runner.js";
export { ALGOS, ORDER } from "./algorithms/index.js";
export { makeRng, mixSeed, rngInt, shuffle, hashSeed } from "./rng.js";
export { makeCounters } from "./counters.js";
