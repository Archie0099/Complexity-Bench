import test from "node:test";
import assert from "node:assert/strict";
import { offlineInsight } from "../src/ai/offline.js";
import { buildInsightPrompt, SYSTEM_PROMPT } from "../src/ai/prompt.js";
import { callClaude } from "../src/ai/client.js";

const FACTS = {
  metric: "ops", dist: "random", mode: "library",
  series: [{
    label: "Bubble sort", classLabel: "O(n²)", k: 1.98, kCI: [1.9, 2.05], confidence: 0.95,
    runnerUp: { label: "O(n log n)", weight: 0.04 }, expected: "O(n²)", agreement: "agree",
    quality: 0.99, growthRatio: { nRatio: 32, yRatio: 1000 }, amortizedPerOp: null,
    forecast: { atN: 32000, value: 1e9, intractable: false }
  }],
  compare: null
};

test("offline insight is non-empty, deterministic, and names the measured class", () => {
  const a = offlineInsight(FACTS);
  assert.ok(a.length > 60);
  assert.ok(a.includes("O(n²)"), "uses the measured class");
  assert.equal(a, offlineInsight(FACTS), "deterministic");
});

test("offline insight never throws on degenerate facts", () => {
  assert.equal(typeof offlineInsight(null), "string");
  assert.equal(typeof offlineInsight({ series: [] }), "string");
  assert.equal(typeof offlineInsight({ metric: "ops", series: [{ label: "x", classLabel: "O(n)" }] }), "string");
});

test("prompt carries the measured facts and the do-not-recompute instruction", () => {
  const { system, user } = buildInsightPrompt(FACTS);
  assert.ok(/measured/i.test(system) && /do not|don't|never/i.test(system), "system pins explain-not-recompute");
  assert.ok(user.includes("O(n²)") && user.includes("Bubble sort") && user.includes("1.98"), "user has class + name + k");
});

test("offline insight surfaces the between-classes caveat and the free-extrapolated forecast", () => {
  const facts = { metric: "ops", dist: "random", mode: "library", series: [{
    label: "X", classLabel: "O(n log n)", k: 1.45, kCI: [1.4, 1.5], confidence: 0.6,
    betweenClasses: true, freeK: 1.45, forecast: { atN: 64000, value: 1e6, intractable: false, usedFree: true }
  }], compare: null };
  const s = offlineInsight(facts);
  assert.match(s, /between named classes/i);
  assert.match(s, /measured exponent, not the named class/i);
});

test("prompt forwards the between-classes signal (plain numbers, no code/key)", () => {
  const facts = { metric: "ops", series: [{ label: "X", classLabel: "O(n log n)", k: 1.45, betweenClasses: true, freeK: 1.45 }] };
  const { user } = buildInsightPrompt(facts);
  assert.match(user, /betweenNamedClasses/);
  assert.match(user, /1\.45/);
});

test("prompt never leaks source code or an API key", () => {
  const sneaky = JSON.parse(JSON.stringify(FACTS));
  sneaky.series[0].genSrc = "SECRET_GENERATOR_CODE";
  sneaky.series[0].runSrc = "SECRET_ALGORITHM_CODE";
  sneaky.apiKey = "sk-ant-SECRETKEY";
  const { user } = buildInsightPrompt(sneaky);
  assert.ok(!user.includes("SECRET_GENERATOR_CODE"));
  assert.ok(!user.includes("SECRET_ALGORITHM_CODE"));
  assert.ok(!user.includes("sk-ant-SECRETKEY"));
});

// ---- fake-fetch streaming client checks (no network) ----
function streamOf(str) {
  const enc = new TextEncoder();
  return new ReadableStream({ start(c) { c.enqueue(enc.encode(str)); c.close(); } });
}
const SSE_OK =
  'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello "}}\n\n' +
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"world"}}\n\n' +
  'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n' +
  'data: {"type":"message_stop"}\n\n';

test("client streams deltas, sends correct headers/model, and keeps the key out of the body", async () => {
  let captured = null;
  const fakeFetch = async (url, opts) => { captured = { url, opts }; return { ok: true, status: 200, body: streamOf(SSE_OK) }; };
  const deltas = [];
  const out = await callClaude({ apiKey: "sk-test-123", model: "claude-opus-4-8", system: "s", user: "u", onDelta: (t) => deltas.push(t), fetchImpl: fakeFetch });
  assert.equal(out, "Hello world");
  assert.deepEqual(deltas, ["Hello ", "world"]);
  assert.equal(captured.url, "https://api.anthropic.com/v1/messages");
  assert.equal(captured.opts.headers["x-api-key"], "sk-test-123");
  assert.equal(captured.opts.headers["anthropic-version"], "2023-06-01");
  assert.equal(captured.opts.headers["anthropic-dangerous-direct-browser-access"], "true");
  const body = JSON.parse(captured.opts.body);
  assert.equal(body.model, "claude-opus-4-8");
  assert.equal(body.stream, true);
  assert.ok(!captured.opts.body.includes("sk-test-123"), "the API key must never appear in the request body");
});

test("client parses CRLF framing and flushes a final event with no trailing blank line", async () => {
  const crlf =
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"CR "}}\r\n\r\n' +
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"LF"}}\r\n\r\n';
  assert.equal(await callClaude({ apiKey: "k", user: "u", fetchImpl: async () => ({ ok: true, status: 200, body: streamOf(crlf) }) }), "CR LF");

  const noTrailingBlank =
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"HEAD "}}\n\n' +
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"TAIL"}}';
  assert.equal(await callClaude({ apiKey: "k", user: "u", fetchImpl: async () => ({ ok: true, status: 200, body: streamOf(noTrailingBlank) }) }), "HEAD TAIL");
});

test("client throws on a non-200 response", async () => {
  const fakeFetch = async () => ({ ok: false, status: 401, text: async () => "unauthorized" });
  await assert.rejects(() => callClaude({ apiKey: "k", user: "u", fetchImpl: fakeFetch }), /401/);
});

test("client throws on a refusal stop reason", async () => {
  const refusal = 'data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n\n';
  const fakeFetch = async () => ({ ok: true, status: 200, body: streamOf(refusal) });
  await assert.rejects(() => callClaude({ apiKey: "k", user: "u", fetchImpl: fakeFetch }), /declined/);
});

test("client requires an API key", async () => {
  await assert.rejects(() => callClaude({ user: "u" }), /key/i);
});
