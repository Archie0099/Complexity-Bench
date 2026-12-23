// Number/time formatters for the instrument-panel readouts (carried over from v1).

export function fmtSI(v) {
  if (!isFinite(v)) return "∞";
  if (v === 0) return "0";
  if (Math.abs(v) >= 1000 && Math.abs(v) < 1e15) v = Number(v.toPrecision(3));   // round first, so 999,950 reads 1.0M and not "1000k"
  const a = Math.abs(v);
  if (a >= 1e15) return v.toExponential(1).replace("e+", "e");
  if (a > 0 && a < 1e-3) return v.toExponential(1).replace("e+", "e");
  const short = (x, unit) => String(Number(x.toFixed(x >= 10 || x <= -10 ? 0 : 1))) + unit;
  if (a >= 1e12) return short(v / 1e12, "T");
  if (a >= 1e9) return short(v / 1e9, "B");
  if (a >= 1e6) return short(v / 1e6, "M");
  if (a >= 1e3) return short(v / 1e3, "k");
  if (a >= 1) return String(Math.round(v * 100) / 100);
  return String(Math.round(v * 1000) / 1000);
}

export function fmtMs(v) {
  if (!isFinite(v)) return "∞";
  if (v === 0) return "0 ms";
  if (v >= 1000) return fmtDuration(v);
  if (v >= 100) return v.toFixed(0) + " ms";
  if (v >= 1) return String(Number(v.toPrecision(3))) + " ms";
  if (v >= 0.001) return String(Number((v * 1000).toPrecision(3))) + " µs";
  return String(Number((v * 1e6).toPrecision(2))) + " ns";
}

// A length of time the way a person would say it.
export function fmtDuration(ms) {
  if (!isFinite(ms)) return "forever";
  const s = ms / 1000, units = [["second", 1, 60], ["minute", 60, 60], ["hour", 3600, 24], ["day", 86400, 365], ["year", 31557600, Infinity]];
  if (s < 1) return Math.round(ms) + " ms";
  for (const [name, size, max] of units) { const x = s / size; if (x < max * 0.995) { const v = x >= 10 ? (x >= 1e6 ? x.toExponential(0).replace("e+", "e") : Math.round(x).toLocaleString("en-US")) : String(Number(x.toFixed(1))); return v + " " + name + (v === "1" ? "" : "s"); } }
  return "forever";
}

// Exact for anything a person can read digit by digit, shortened beyond that.
export function fmtCount(v) { return Math.abs(v) < 1e9 ? (Number.isInteger(v) || v >= 1000 ? Math.round(v).toLocaleString("en-US") : String(Number(v.toPrecision(4)))) : fmtSI(v); }

export function fmtInt(v) { return Math.round(v).toLocaleString("en-US"); }


export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }

// Read a list of sizes the way people type them: "1000, 2k, 1e4, 2^10, 1_000". Returns the usable
// sizes (sorted, unique) plus whatever could not be understood, so nothing is silently mangled
// ("1e3" used to be read as n=1).
export function parseSizes(str) {
  const sizes = new Set(), bad = [];
  for (const tok of String(str || "").split(/[\s,;]+/)) {
    if (!tok) continue;
    const t = tok.replace(/_/g, "").toLowerCase(); let m, v = NaN;
    if ((m = t.match(/^(\d+(?:\.\d+)?)([km])?$/))) v = Number(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : 1);
    else if (/^\d+(?:\.\d+)?e\+?\d+$/.test(t)) v = Number(t);
    else if ((m = t.match(/^(\d+)(?:\^|\*\*)(\d+)$/))) v = Math.pow(Number(m[1]), Number(m[2]));
    if (Number.isFinite(v) && Math.round(v) >= 1 && v <= Number.MAX_SAFE_INTEGER) sizes.add(Math.round(v)); else bad.push(tok);
  }
  return { sizes: [...sizes].sort((a, b) => a - b), bad };
}
