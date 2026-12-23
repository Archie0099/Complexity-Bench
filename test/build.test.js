import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { bundle, flatten } from "../build/inline.mjs";
import { assertSelfContained, assertNoScriptClose } from "../build/build.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENGINE_ENTRY = path.join(ROOT, "src", "engine", "engine-entry.js");
const ANALYSIS_ENTRY = path.join(ROOT, "src", "analysis", "analysis-entry.js");
const WORKER_ENTRY = path.join(ROOT, "src", "engine", "worker-harness.js");

let tmpCount = 0;
function withTemp(code, fn) {
  const f = path.join(os.tmpdir(), `gb-test-${process.pid}-${tmpCount++}.js`);
  fs.writeFileSync(f, code, "utf8");
  try { return fn(f); } finally { fs.rmSync(f, { force: true }); }
}
function nodeCheck(code) { withTemp(code, (f) => execFileSync(process.execPath, ["--check", f], { stdio: "pipe" })); }
const NO_ESM = (code) => !/(^|\n)\s*(import|export)\s/.test(code);

test("flatten orders dependencies before dependents", () => {
  const mods = flatten(ENGINE_ENTRY).map((m) => path.basename(m.filePath));
  assert.ok(mods.indexOf("rng.js") < mods.indexOf("generators.js"), "rng before generators");
  assert.ok(mods.indexOf("generators.js") < mods.indexOf("arrays.js"), "generators before arrays");
  assert.ok(mods.indexOf("index.js") < mods.indexOf("catalog.js"), "algorithm index before catalog");
  assert.ok(mods.indexOf("engine-entry.js") === mods.length - 1, "entry is last");
});

test("engine bundle is import/export-free, syntactically valid, and runs", async () => {
  const { code } = bundle(ENGINE_ENTRY, { globalName: "__E1__" });
  assert.ok(NO_ESM(code), "no import/export tokens remain");
  nodeCheck(code);
  new Function(code)();
  const E = globalThis.__E1__;
  assert.equal(E.getCatalog().length, 44);
  const out = await E.runBenchmark({ tasks: [{ algoId: "array-sum", key: "A" }], sizes: [1000, 2000], dist: "random", trials: 1, seed: 1 }, {});
  assert.equal(out.results[0].points.length, 2);
  assert.equal(out.results[0].points[0].ops, 1000);
});

test("analysis bundle evaluates and classifies a synthetic curve", () => {
  const { code } = bundle(ANALYSIS_ENTRY, { globalName: "__A1__" });
  assert.ok(NO_ESM(code));
  nodeCheck(code);
  new Function(code)();
  const A = globalThis.__A1__;
  const pts = [1000, 2000, 4000, 8000, 16000].map((n) => ({ n, ops: 3 * n * n }));
  assert.equal(A.fitSeries(pts, "ops").best.key, "n2");
});

test("bundled engine + analysis reproduce direct classifications", async () => {
  new Function(bundle(ENGINE_ENTRY, { globalName: "__E2__" }).code)();
  new Function(bundle(ANALYSIS_ENTRY, { globalName: "__A2__" }).code)();
  const E = globalThis.__E2__, A = globalThis.__A2__;
  const cat = E.getCatalog();
  const classify = async (id, dist = "random") => {
    const m = cat.find((c) => c.id === id);
    const out = await E.runBenchmark({ tasks: [{ algoId: id, key: "A" }], sizes: m.sizes, dist, trials: 2, seed: 42 }, {});
    return A.fitSeries(out.results[0].points, "ops").best.key;
  };
  assert.equal(await classify("merge-sort"), "nlogn");
  assert.equal(await classify("matmul-naive"), "n3");
  assert.equal(await classify("quicksort-firstpivot", "sorted"), "n2");
});

test("worker bundle (engine + harness) is self-contained and syntactically valid", () => {
  const { code } = bundle(WORKER_ENTRY);
  assert.ok(NO_ESM(code), "no import/export tokens remain");
  assert.ok(!/<\/script/i.test(code), "no literal </script in the worker bundle");
  nodeCheck(code);                       // references self.* but --check is syntax-only
});

test("bundle is deterministic (same src -> identical bytes)", () => {
  assert.equal(bundle(ENGINE_ENTRY).code, bundle(ENGINE_ENTRY).code);
});

test("top-level name collisions are rejected", () => {
  withTemp("export const dup = 1;\n", (a) => {
    const dir = path.dirname(a);
    const bName = `gb-collide-${process.pid}.js`;
    const b = path.join(dir, bName);
    const entryName = `gb-entry-${process.pid}.js`;
    const entry = path.join(dir, entryName);
    fs.writeFileSync(b, "const dup = 2;\nexport const other = dup;\n");
    fs.writeFileSync(entry, `import { dup } from "./${path.basename(a)}";\nimport { other } from "./${bName}";\nexport const z = dup + other;\n`);
    try {
      assert.throws(() => bundle(entry), /name collision/i);
    } finally { fs.rmSync(b, { force: true }); fs.rmSync(entry, { force: true }); }
  });
});

test("bare/dynamic imports are rejected in bundled paths", () => {
  withTemp('import fs from "node:fs";\nexport const x = 1;\n', (f) => {
    assert.throws(() => bundle(f), /bare\/dynamic import/i);
  });
});

test("top-level var is rejected (its multi-declarators evade the collision check)", () => {
  withTemp("var x = 1;\nexport const y = x;\n", (f) => assert.throws(() => bundle(f), /top-level `var`/i));
});

test("function-local var is allowed; only top-level var is rejected", () => {
  withTemp("export function f() {\n  var x = 1;\n  for (var i = 0; i < 3; i++) x += i;\n  return x;\n}\n", (file) => {
    const { code } = bundle(file, { globalName: "__VAROK__" });
    nodeCheck(code);
    assert.ok(!/(^|\n)\s*(import|export)\s/.test(code));
  });
});

test("import cycles are rejected (would TDZ-crash at load)", () => {
  const dir = os.tmpdir();
  const aN = `gb-cyc-a-${process.pid}.js`, bN = `gb-cyc-b-${process.pid}.js`;
  const a = path.join(dir, aN), b = path.join(dir, bN);
  fs.writeFileSync(a, `import { B } from "./${bN}";\nexport const A = "a" + B;\n`);
  fs.writeFileSync(b, `import { A } from "./${aN}";\nexport const B = "b" + A;\n`);
  try { assert.throws(() => bundle(a), /import cycle/i); }
  finally { fs.rmSync(a, { force: true }); fs.rmSync(b, { force: true }); }
});

test("assertSelfContained accepts a clean doc and rejects external/second-network vectors", () => {
  assertSelfContained('<style>body{}</style><script>const x = fetch("https://api.anthropic.com/v1/messages");</script>');
  const evil = [
    '<script src="https://evil.com/x.js"></script>',
    '<link rel="stylesheet" href="https://evil.com/x.css">',
    '<img src="//evil.com/x.png">',
    '<style>@import url(x.css)</style>',
    '<script>new WebSocket("wss://evil.com")</script>',
    '<script>new EventSource("/s")</script>',
    '<script>navigator.sendBeacon("/b")</script>',
    '<script>fetch("//evil.com/x")</script>',
    '<script>const u = "https://evil.com/y";</script>'
  ];
  for (const e of evil) assert.throws(() => assertSelfContained(e), /not self-contained|network host/i, "should reject: " + e);
});

test("assertNoScriptClose rejects HTML-boundary-breaking sequences", () => {
  assertNoScriptClose("const x = 1;", "ok");
  assert.throws(() => assertNoScriptClose("const s = '</script>';", "x"), /<\/script/i);
  assert.throws(() => assertNoScriptClose("/* <!-- */ const x = 1;", "x"), /<!--/);
  assert.throws(() => assertNoScriptClose("const t = '<script>';", "x"), /<script/i);
});

test("the real built dist passes the self-contained gate", () => {
  const dist = path.join(ROOT, "index.html");
  if (fs.existsSync(dist)) assertSelfContained(fs.readFileSync(dist, "utf8"));
});
