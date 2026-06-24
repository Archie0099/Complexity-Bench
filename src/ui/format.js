// Number/time formatters for the instrument-panel readouts (carried over from v1).

export function fmtSI(v) {
  if (!isFinite(v)) return "∞";
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e15) return v.toExponential(1).replace("e+", "e");
  if (a > 0 && a < 1e-3) return v.toExponential(1).replace("e+", "e");
  if (a >= 1e12) return (v / 1e12).toFixed(1) + "T";
  if (a >= 1e9) return (v / 1e9).toFixed(1) + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + "k";
  if (a >= 1) return String(Math.round(v * 100) / 100);
  return String(Math.round(v * 1000) / 1000);
}

export function fmtMs(v) {
  if (!isFinite(v)) return "∞";
  if (v === 0) return "0 ms";
  if (v >= 1000) return (v / 1000).toFixed(2) + " s";
  if (v >= 100) return v.toFixed(0) + " ms";
  if (v >= 1) return v.toFixed(2) + " ms";
  if (v >= 0.001) return v.toFixed(4) + " ms";
  return v.toExponential(1) + " ms";
}

export function fmtInt(v) { return Math.round(v).toLocaleString("en-US"); }

export function fmtRatio(r) {
  if (!isFinite(r)) return "∞";
  if (r >= 1000) return fmtSI(r);
  if (r >= 10) return r.toFixed(0);
  return r.toFixed(1);
}
