// Per-run instrumentation context. Unlike v1's module-global _ops/_cur/_peak, each run gets
// its own counters object - no leakage between algorithms, safe to reset between trials, and
// it makes exact operation-count assertions trustworthy in tests.
//
//   count(k)  tally k key operations (default 1)   -> the primary growth signal
//   alloc(k)  claim k units of auxiliary space     -> tracks the running peak
//   free(k)   release k units of auxiliary space
//   reset()   zero everything before a trial
//   .ops      total key operations (read-only)
//   .peak     peak simultaneous auxiliary space (read-only)

export function makeCounters() {
  let ops = 0, cur = 0, peak = 0;
  return {
    count(k) { ops += (k === undefined ? 1 : k); },
    alloc(k) { k = (k === undefined ? 1 : k); cur += k; if (cur > peak) peak = cur; },
    free(k) { cur -= (k === undefined ? 1 : k); },
    reset() { ops = 0; cur = 0; peak = 0; },
    get ops() { return ops; },
    get peak() { return peak; },
    get cur() { return cur; }
  };
}
