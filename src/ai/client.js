import { ANTHROPIC_ENDPOINT, ANTHROPIC_VERSION, DEFAULT_MODEL } from "../shared/constants.js";

// The ONLY network call in the whole codebase. Streams a Claude response over SSE. Bring-your-own
// key (sent in the x-api-key header, never in the body or any log). AbortController-cancellable.
// fetchImpl is injectable so the streaming + header behaviour can be unit-tested with no network.
export async function callClaude(opts) {
  const { apiKey, model = DEFAULT_MODEL, system, user, onDelta, signal, maxTokens = 600, fetchImpl } = opts || {};
  if (!apiKey) throw new Error("No API key provided.");
  const doFetch = fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
  if (!doFetch) throw new Error("fetch is unavailable in this environment.");

  const res = await doFetch(ANTHROPIC_ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "anthropic-dangerous-direct-browser-access": "true"   // required for client-side CORS
    },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }], stream: true }),
    signal
  });

  if (!res.ok) {
    let detail = ""; try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
    throw new Error("Claude API error " + res.status + (detail ? ": " + detail : ""));
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", full = "";
  // Parse one SSE block's "data:" lines. Shared by the per-frame loop and the end-of-stream flush.
  const drain = (block) => {
    for (const line of block.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const payload = t.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      let ev; try { ev = JSON.parse(payload); } catch { continue; }
      if (ev.type === "content_block_delta" && ev.delta && typeof ev.delta.text === "string") {
        full += ev.delta.text; if (onDelta) onDelta(ev.delta.text);
      } else if (ev.type === "message_delta" && ev.delta && ev.delta.stop_reason === "refusal") {
        throw new Error("The model declined to answer this request.");
      } else if (ev.type === "error") {
        throw new Error(ev.error && ev.error.message ? ev.error.message : "stream error");
      }
    }
  };
  const FRAME = /\r?\n\r?\n/;      // CRLF- and LF-tolerant event boundary
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let m;
    while ((m = FRAME.exec(buf))) { const block = buf.slice(0, m.index); buf = buf.slice(m.index + m[0].length); drain(block); }
  }
  if (buf.trim()) drain(buf);     // flush a final event that arrived without a trailing blank line
  return full;
}
