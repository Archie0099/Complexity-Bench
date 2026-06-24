import test from "node:test";
import assert from "node:assert/strict";
import { encodeRun, decodeRun, validateShared } from "../src/ui/share.js";
import { getCatalog } from "../src/engine/engine-entry.js";

const KNOWN = getCatalog().map((c) => c.id);

const LIB = { mode: "library", sizes: [100, 200, 400, 800], dist: "random", trials: 7, seed: 123, theme: null, tasks: [{ algoId: "bubble-sort", key: "A" }] };
const CMP = { mode: "compare", sizes: [1000, 2000, 4000], dist: "sorted", trials: 5, seed: 9, theme: "light", tasks: [{ algoId: "merge-sort", key: "A" }, { algoId: "bubble-sort", key: "B" }] };
const CUS = { mode: "custom", sizes: [1000, 2000, 4000], dist: "random", trials: 7, seed: 42, theme: null, expectedKey: "n", tasks: [{ custom: true, genSrc: "(n)=>n", runSrc: "(x)=>x", mutates: true, key: "A", label: "Your function" }] };

test("encode -> decode round-trips library, compare, and custom configs", () => {
  for (const cfg of [LIB, CMP, CUS]) assert.deepEqual(decodeRun(encodeRun(cfg)), cfg);
});

test("decode tolerates a leading #r= or # prefix", () => {
  const enc = encodeRun(LIB);
  assert.deepEqual(decodeRun("#r=" + enc), LIB);
  assert.deepEqual(decodeRun("#" + enc), LIB);
});

test("decode returns null on garbage instead of throwing", () => {
  assert.equal(decodeRun("not-base64!!!"), null);
  assert.equal(decodeRun(""), null);
  assert.equal(decodeRun("eyJ4IjoxfQ"), null);  // valid base64 JSON {x:1} but wrong/absent version
});

test("encoded payload does not contain raw measurement results", () => {
  const enc = encodeRun(LIB);
  // it should be small (config only) - a results-bearing payload would be far larger
  assert.ok(enc.length < 200, "config-only link stays tiny: " + enc.length);
});

test("validateShared flags unknown algorithm ids", () => {
  assert.ok(validateShared(LIB, KNOWN).ok);
  const bad = { ...LIB, tasks: [{ algoId: "does-not-exist", key: "A" }] };
  const v = validateShared(bad, KNOWN);
  assert.equal(v.ok, false);
  assert.deepEqual(v.unknown, ["does-not-exist"]);
});

test("a custom-code link survives the round trip verbatim", () => {
  const code = "(input) => {\n  let s = 0;\n  for (const x of input) { count(); s += x; }\n  return s;\n}";
  const cfg = { ...CUS, tasks: [{ custom: true, genSrc: "(n) => Array.from({length:n}, (_,i)=>i)", runSrc: code, mutates: false, key: "A", label: "Your function" }] };
  const round = decodeRun(encodeRun(cfg));
  assert.equal(round.tasks[0].runSrc, code);
  assert.equal(round.tasks[0].mutates, false);
});
