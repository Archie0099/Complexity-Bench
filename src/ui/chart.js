import { fmtSI, fmtMs, escapeHtml } from "./format.js";
import { cssVar } from "./a11y.js";

// Hand-drawn canvas chart, no libraries. Measured series, dashed reference curves labelled where they
// leave the plot, a shaded 95% band, a crosshair that reads every series at once (mouse, touch or arrow
// keys), and PNG export. Colours are CSS variable NAMES resolved on every draw, so themes just work.

// Whole decades covering [lo, hi]. Always at least one decade wide: a constant that is an exact power
// of ten used to give a zero-width axis, every coordinate became NaN, and the plot came out blank.
export function logDomain(lo, hi) {
  let a = Math.floor(Math.log10(lo) + 1e-9), b = Math.ceil(Math.log10(hi) - 1e-9);
  if (b <= a) { a = b - 1; b = a + 2; }
  return [Math.pow(10, a), Math.pow(10, b)];
}
export function niceCeil(v, steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
  if (!(v > 0)) return 1;
  const unit = Math.pow(10, Math.floor(Math.log10(v) + 1e-12));
  return steps.find((s) => s >= v / unit - 1e-9) * unit;
}

export class Chart {
  constructor(canvas, tooltip) {
    this.cv = canvas; this.ctx = canvas.getContext("2d"); this.tip = tooltip;
    this.series = []; this.refs = []; this.metric = "ops"; this.xlog = false; this.ylog = false; this.refAlpha = 1; this.emptyMsg = null; this.cursor = null;
    new ResizeObserver(() => this.draw()).observe(canvas.parentNode);
    canvas.addEventListener("pointermove", (e) => this._point(e)); canvas.addEventListener("pointerdown", (e) => this._point(e));
    canvas.addEventListener("pointerleave", () => this._select(null)); canvas.addEventListener("blur", () => this._select(null));
    canvas.addEventListener("keydown", (e) => {
      const ns = this._ns(), dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!dir || !ns.length) return;
      e.preventDefault(); const at = ns.indexOf(this.cursor); this._select(ns[at < 0 ? (dir > 0 ? 0 : ns.length - 1) : Math.max(0, Math.min(ns.length - 1, at + dir))]);
    });
  }

  setState(o) {
    for (const k of ["series", "refs", "metric", "xlog", "ylog", "refAlpha", "emptyMsg"]) if (o[k] !== undefined) this[k] = o[k];
    if (o.series) { this.cursor = null; this.tip.style.opacity = 0; }
  }
  _ns() { return [...new Set(this.series.flatMap((s) => s.points.map((p) => p.n)))].sort((a, b) => a - b); }
  _text(v) { return this.metric === "time" ? fmtMs(v) : fmtSI(v); }

  draw() {
    const cv = this.cv, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._paint(this.ctx, w, h);
  }

  _paint(ctx, W, H) {
    const C = { screen: cssVar("--screen", "#000"), line: cssVar("--line", "#222"), axis: cssVar("--line-2", "#333"), text: cssVar("--text", "#fff"), muted: cssVar("--muted", "#999"), ref: cssVar("--ref", "#777") };
    const font = (px, weight = "") => (ctx.font = weight + " " + px + "px " + cssVar("--sans", "sans-serif"));
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = C.screen; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(0, 0, W, H, 10) : ctx.rect(0, 0, W, H); ctx.fill();
    const message = (m) => { ctx.fillStyle = C.muted; font(14); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(m, W / 2, H / 2, W - 24); this._L = null; };

    const drawn = this.series.map((s) => ({ ...s, ink: cssVar(s.color, "#fa0"), points: s.points.filter((p) => p.y > 0 || (!this.ylog && p.y === 0)) })).filter((s) => s.points.length);
    if (this.emptyMsg || !drawn.length) { message(this.emptyMsg || (this._ns().length ? "Nothing to plot for this measure." : "Press Run to plot something.")); return; }
    const ys = drawn.flatMap((s) => s.points.flatMap((p) => (this.metric === "time" && p.typical ? [p.y, p.typical] : [p.y]))), pos = ys.filter((y) => y > 0), ymax = Math.max(...ys), ns = drawn.flatMap((s) => s.points.map((p) => p.n));
    if (!(ymax > 0) || !isFinite(ymax)) { message("Nothing to plot for this measure."); return; }

    const small = W < 520, labelled = drawn.length > 1 && !small;
    font(12); const endWidth = labelled ? Math.min(150, Math.max(...drawn.map((s) => ctx.measureText(s.label).width)) + 14) : 0;
    const refWidth = this.refs.some((r) => r.label) && !labelled ? 74 : 0;
    const xd = this.xlog ? logDomain(Math.min(...ns), Math.max(...ns)) : [0, niceCeil(Math.max(...ns))], yd = this.ylog ? logDomain(Math.max(1e-9, Math.min(...pos)), ymax) : [0, niceCeil(ymax * 1.03)];
    const ticks = (d, log, count) => {
      if (log) { const a = Math.round(Math.log10(d[0])), b = Math.round(Math.log10(d[1])), every = Math.ceil((b - a) / 7) || 1, out = []; for (let e = a; e <= b; e += every) out.push(Math.pow(10, e)); return out; }
      const step = niceCeil(d[1] / count, [1, 2, 2.5, 5, 10]), out = []; for (let i = 0; i * step <= d[1] * 1.0001; i++) out.push(i * step); return out;
    };
    const yt = ticks(yd, this.ylog, 5), xt = ticks(xd, this.xlog, small ? 3 : 5);
    font(12); const padL = Math.ceil(Math.max(...yt.map((t) => ctx.measureText(this._text(t)).width))) + 18;
    const L = this._L = { x: padL, y: 30, w: W - padL - Math.max(16, endWidth, refWidth), h: H - 30 - 44, xd, yd, xlog: this.xlog, ylog: this.ylog };
    const X = (n) => this._x(n), Y = (v) => this._y(v);

    ctx.lineWidth = 1; ctx.strokeStyle = C.line; ctx.fillStyle = C.muted; font(12);
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (const t of yt) { const y = Math.round(Y(t)) + 0.5; ctx.beginPath(); ctx.moveTo(L.x, y); ctx.lineTo(L.x + L.w, y); ctx.stroke(); ctx.fillText(this._text(t), L.x - 8, y); }
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const t of xt) ctx.fillText(fmtSI(t), X(t), L.y + L.h + 8);
    ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(L.x, L.y + L.h + 0.5); ctx.lineTo(L.x + L.w, L.y + L.h + 0.5); ctx.stroke();
    ctx.fillText("input size n", L.x + L.w / 2, L.y + L.h + 26);
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillText(this.metric === "ops" ? "operations" : this.metric === "time" ? "time per run" : "extra memory (cells)", 10, 18);

    const sample = (fn) => { const out = []; for (let i = 0; i <= 160; i++) { const f = i / 160, n = Math.max(1, L.xlog ? xd[0] * Math.pow(xd[1] / xd[0], f) : xd[1] * f), v = fn(n); if (isFinite(v) && (v > 0 || !L.ylog)) out.push([X(n), Math.max(L.y - 4000, Math.min(L.y + L.h + 4000, Y(v)))]); } return out; };
    const trace = (pts) => pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.save(); ctx.beginPath(); ctx.rect(L.x, L.y - 3, L.w + 5, L.h + 3); ctx.clip();
    const joined = !this.refs.some((r) => r.color);              // no fitted line yet (still measuring): join the dots instead
    for (const r of this.refs) if (r.band) { const hi = sample(r.band.hi), lo = sample(r.band.lo); if (hi.length > 1 && lo.length > 1) { ctx.globalAlpha = 0.18 * this.refAlpha; ctx.fillStyle = cssVar(r.color, C.ref); ctx.beginPath(); trace(hi.concat(lo.reverse())); ctx.closePath(); ctx.fill(); } }
    const exits = [];
    for (const r of this.refs) {
      const pts = sample(r.fn), ink = r.color ? cssVar(r.color, C.ref) : C.ref;
      ctx.globalAlpha = this.refAlpha; ctx.strokeStyle = ink; ctx.lineWidth = r.color ? 2 : 1.5; ctx.setLineDash(r.color ? [] : [4, 4]); ctx.beginPath(); trace(pts); ctx.stroke(); ctx.setLineDash([]);
      const last = pts.filter((p) => p[1] >= L.y && p[1] <= L.y + L.h).pop(); if (r.label && last) exits.push({ r, x: last[0], y: last[1], ink });
    }
    ctx.globalAlpha = 1;
    for (const s of drawn) {
      ctx.strokeStyle = s.ink;
      if (this.metric === "time") { ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5; for (const p of s.points) if (p.typical > p.y) { ctx.beginPath(); ctx.moveTo(X(p.n), Y(p.y)); ctx.lineTo(X(p.n), Y(p.typical)); ctx.stroke(); } ctx.globalAlpha = 1; }
      if (joined) { ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.beginPath(); trace(s.points.map((p) => [X(p.n), Y(p.y)])); ctx.stroke(); }
    }
    ctx.restore();
    if (this.cursor != null) { ctx.strokeStyle = C.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(this.cursor), L.y); ctx.lineTo(X(this.cursor), L.y + L.h); ctx.stroke(); }
    for (const s of drawn) for (const p of s.points) { ctx.beginPath(); ctx.arc(X(p.n), Y(p.y), this.cursor === p.n ? 6 : 4, 0, 7); ctx.fillStyle = s.ink; ctx.strokeStyle = C.screen; ctx.lineWidth = 2; ctx.stroke(); ctx.fill(); }

    // Labels beside curve ends, nudged apart; a reference that leaves through the top is named up there.
    font(12);
    if (refWidth) {
      ctx.globalAlpha = this.refAlpha;
      const side = exits.filter((e) => e.x > L.x + L.w - 4).sort((a, b) => a.y - b.y), top = exits.filter((e) => !side.includes(e)).sort((a, b) => a.x - b.x);
      nudgeApart(side, 14, L.y + 4, L.y + L.h - 2).forEach((e) => { ctx.fillStyle = e.r.color ? C.text : C.muted; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(e.r.label, L.x + L.w + 7, e.ly, refWidth - 9); });
      let right = -Infinity; ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
      for (const e of top) { const w = ctx.measureText(e.r.label).width, x = Math.max(right + w / 2 + 8, Math.min(e.x, W - w / 2 - 6)); if (x + w / 2 > W) continue; ctx.fillStyle = e.r.color ? C.text : C.muted; ctx.fillText(e.r.label, x, L.y - 8); right = x + w / 2; }
      ctx.globalAlpha = 1;
    } else if (labelled) {
      const ends = drawn.map((s) => { const p = s.points[s.points.length - 1]; return { s, x: X(p.n), y: Y(p.y) }; }).sort((a, b) => a.y - b.y);
      ctx.fillStyle = C.text; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      nudgeApart(ends, 15, L.y + 4, L.y + L.h - 4).forEach((e) => { ctx.fillText(shorten(ctx, e.s.label, endWidth - 10), L.x + L.w + 9, e.ly); if (Math.abs(e.ly - e.y) > 3 || L.x + L.w - e.x > 12) { ctx.strokeStyle = C.axis; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(e.x + 7, e.y); ctx.lineTo(L.x + L.w + 6, e.ly); ctx.stroke(); } });
    }
  }

  _x(v) { const L = this._L, d = L.xd; return L.x + L.w * (L.xlog ? Math.log(Math.max(v, 1e-9) / d[0]) / Math.log(d[1] / d[0]) : (v - d[0]) / (d[1] - d[0])); }
  _y(v) { const L = this._L, d = L.yd; return L.y + L.h * (1 - (L.ylog ? Math.log(Math.max(v, 1e-12) / d[0]) / Math.log(d[1] / d[0]) : (v - d[0]) / (d[1] - d[0]))); }

  _point(e) {
    if (!this._L) return;
    const px = e.clientX - this.cv.getBoundingClientRect().left, near = this._ns().map((n) => [Math.abs(this._x(n) - px), n]).sort((a, b) => a[0] - b[0])[0];
    this._select(near && near[0] < 60 ? near[1] : null);
  }
  _select(n) {
    if (n === this.cursor) return; this.cursor = n; this.draw();
    if (n == null || !this._L) { this.tip.style.opacity = 0; return; }
    const rows = this.series.map((s) => [s, s.points.find((p) => p.n === n)]).filter((r) => r[1]).sort((a, b) => b[1].y - a[1].y), many = this.series.length > 1, unit = this.metric === "ops" ? " ops" : this.metric === "space" ? " cells" : "";
    this.tip.innerHTML = "n = <b>" + Math.round(n).toLocaleString("en-US") + "</b>" + rows.map(([s, p]) => '<div class="tt-row' + (many ? " many" : "") + '">' + (many ? '<span class="swatch dot" style="--accent:var(' + s.color + ')"></span>' + escapeHtml(s.label) : "") + "<b>" + this._text(p.y) + unit + "</b></div>" + (!many && p.typical ? '<div class="faint">typical ' + fmtMs(p.typical) + ", slowest " + fmtMs(p.slowest) + "</div>" : "")).join("");
    const top = Math.min(...rows.map((r) => this._y(r[1].y))), w = this.tip.offsetWidth, h = this.tip.offsetHeight, x = this._x(n);
    this.tip.style.left = Math.max(4, Math.min(this.cv.clientWidth - w - 4, x + 14 + w > this.cv.clientWidth ? x - w - 14 : x + 14)) + "px";
    this.tip.style.top = Math.max(4, Math.min(this.cv.clientHeight - h - 4, top - h / 2)) + "px";
    this.tip.style.opacity = 1;
  }

  // A picture that stands on its own: title and legend included, always 1200 px wide.
  exportPNG(filename, title, subtitle) {
    const W = 1200, H = 720, head = 76, foot = this.series.length > 1 ? 44 : 16, c = document.createElement("canvas"); c.width = W * 2; c.height = H * 2;
    const ctx = c.getContext("2d"); ctx.scale(2, 2); const sans = cssVar("--sans", "sans-serif"), keep = [this.cursor, this._L]; this.cursor = null;
    ctx.fillStyle = cssVar("--panel", "#111"); ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = cssVar("--text", "#fff"); ctx.font = "600 22px " + sans; ctx.fillText(title, 24, 36, W - 48);
    ctx.fillStyle = cssVar("--muted", "#999"); ctx.font = "15px " + sans; ctx.fillText(subtitle, 24, 60, W - 48);
    const plot = document.createElement("canvas"); plot.width = (W - 32) * 2; plot.height = (H - head - foot) * 2; const pc = plot.getContext("2d"); pc.scale(2, 2); this._paint(pc, W - 32, H - head - foot);
    ctx.drawImage(plot, 16, head, W - 32, H - head - foot);
    if (this.series.length > 1) { let x = 24; ctx.font = "14px " + sans; for (const s of this.series) { ctx.fillStyle = cssVar(s.color, "#fa0"); ctx.beginPath(); ctx.arc(x + 5, H - 20, 5, 0, 7); ctx.fill(); ctx.fillStyle = cssVar("--text", "#fff"); ctx.fillText(s.label, x + 16, H - 15); x += ctx.measureText(s.label).width + 40; } }
    [this.cursor, this._L] = keep;
    c.toBlob((blob) => { const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, "image/png");
  }
}

// Cut a label to fit, rather than letting the canvas squash its letters.
function shorten(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  while (text.length > 1 && ctx.measureText(text + "…").width > width) text = text.slice(0, -1);
  return text.trimEnd() + "…";
}

// Push label positions apart so that none overlap, staying inside [lo, hi].
function nudgeApart(items, gap, lo, hi) {
  let at = lo - gap; for (const e of items) at = e.ly = Math.max(e.y, at + gap);
  at = hi + gap; for (const e of items.slice().reverse()) at = e.ly = Math.min(e.ly, at - gap);
  return items;
}
