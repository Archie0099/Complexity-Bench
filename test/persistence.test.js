import test from "node:test";
import assert from "node:assert/strict";
import { createStore, memoryBackend, migrate, CURRENT_SCHEMA } from "../src/ui/persistence.js";

test("save / get / list round-trips through a backend", async () => {
  const store = createStore(memoryBackend());
  const id = await store.save({ title: "run1", mode: "library", createdAt: 1000, config: {}, results: { series: [] } });
  assert.ok(id);
  const got = await store.get(id);
  assert.equal(got.title, "run1");
  assert.equal(got.schema, CURRENT_SCHEMA);
  assert.equal((await store.list()).length, 1);
  await store.remove(id);
  assert.equal((await store.list()).length, 0);
});

test("list returns newest first", async () => {
  const store = createStore(memoryBackend());
  await store.save({ title: "old", createdAt: 100, results: { series: [] } });
  await store.save({ title: "new", createdAt: 200, results: { series: [] } });
  assert.equal((await store.list())[0].title, "new");
});

test("save returns false (never throws) when the backend rejects", async () => {
  const full = memoryBackend();
  full.set = async () => { throw new Error("QuotaExceededError"); };
  const store = createStore(full);
  assert.equal(await store.save({ title: "x", results: { series: [] } }), false);
});

test("migrate upgrades a v1 record losslessly", () => {
  const v1 = { schema: 1, id: "r1", title: "legacy", createdAt: 5, results: { series: [{ key: "A", points: [{ n: 10, time: 1.5, ops: 100, space: 0 }] }] } };
  const m = migrate(v1);
  assert.equal(m.schema, 2);
  assert.equal(m.title, "legacy");                              // preserved
  const p = m.results.series[0].points[0];
  assert.equal(p.ops, 100);                                     // preserved
  assert.equal(p.tMed, 1.5);                                    // backfilled
  assert.deepEqual(p.samples, [1.5]);                           // backfilled
});

test("migrate is pure - it never mutates its input record", () => {
  const orig = { schema: 1, id: "r", createdAt: 1, results: { series: [{ key: "A", points: [{ n: 10, time: 7, ops: 100, space: 0 }] }] } };
  const snapshot = JSON.stringify(orig);
  const out = migrate(orig);
  assert.equal(JSON.stringify(orig), snapshot, "input left unchanged");
  assert.equal(out.results.series[0].points[0].tMed, 7, "the returned copy is upgraded");
  assert.notEqual(out.results.series[0].points[0], orig.results.series[0].points[0], "points are fresh copies");
});

test("export / import round-trips every saved run", async () => {
  const a = createStore(memoryBackend());
  await a.save({ id: "r1", title: "one", createdAt: 1, results: { series: [] } });
  await a.save({ id: "r2", title: "two", createdAt: 2, results: { series: [] } });
  const json = await a.exportAll();
  const b = createStore(memoryBackend());
  assert.equal(await b.importAll(json), 2);
  assert.equal((await b.list()).length, 2);
});
