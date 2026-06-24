import { fmtSI, fmtMs, fmtInt } from "./format.js";
import { cssVar } from "./a11y.js";

// Hand-drawn canvas chart - no external libraries. Axes, log/linear ticks, measured series with
// min-max error bars, dashed reference curves, an optional shaded confidence band around the best
// fit, hover tooltip, PNG export, devicePixelRatio + ResizeObserver. Colors are re-read from CSS
// variables on every draw, so switching theme re-colors everything automatically.

export class Chart {
  constructor(canvas, tooltipEl) {
    this.cv = canvas; this.ctx = canvas.getContext("2d"); this.tip = tooltipEl;
    this.series = []; this.refs = []; this.metric = "ops";
    this.xlog = false; this.ylog = false; this.refAlpha = 1; this.emptyMsg = null;
    const self = this;
    this._ro = new ResizeObserver(() => self.draw());
    this._ro.observe(canvas.parentNode);
    canvas.addEventListener("pointermove", (e) => self._hover(e));
    canvas.addEventListener("pointerdown", (e) => self._hover(e));
    canvas.addEventListener("pointerleave", () => { self.tip.style.opacity = 0; });
  }

  _colors() {
    return {
      screen: cssVar("--screen", "#0C1017"), line: cssVar("--line", "#222A39"),
      line2: cssVar("--line-2", "#2E3850"), text: cssVar("--text", "#E7EBF3"),
      muted: cssVar("--muted", "#8B94A8"), faint: cssVar("--faint", "#5C6678"),
      ref: cssVar("--ref", "#6E768C"), hot: cssVar("--hot", "#FF6F91")
    };
  }

  setState(o) {
    for (const k of ["series", "refs", "metric", "xlog", "ylog", "refAlpha", "emptyMsg"]) {
      if (o[k] !== undefined) this[k] = o[k];
    }
  }

  _allY() {
    const ys = [];
    this.series.forEach((s) => s.points.forEach((p) => {
      if (p.y != null && isFinite(p.y)) ys.push(p.y);
      if (this.metric === "time") { if (p.tLo > 0) ys.push(p.tLo); if (p.tHi > 0) ys.push(p.tHi); }
    }));
    return ys;
  }
  _allX() { const xs = []; this.series.forEach((s) => s.points.forEach((p) => xs.push(p.n))); return xs; }

  _niceCeil(v) {
    if (v <= 0) return 1;
    const exp = Math.floor(Math.log10(v)), f = v / Math.pow(10, exp);
    const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nf * Math.pow(10, exp);
  }
  _ticksLinear(lo, hi) {
    let span = hi - lo; if (span <= 0) span = hi || 1;
    const step = this._niceCeil(span / 5);
    const ticks = []; for (let v = Math.ceil(lo / step) * step; v <= hi + step * 0.001; v += step) ticks.push(v);
    return ticks;
  }
  _ticksLog(lo, hi) {
    const p0 = Math.floor(Math.log10(lo)), p1 = Math.ceil(Math.log10(hi)), ticks = [];
    for (let p = p0; p <= p1; p++) ticks.push(Math.pow(10, p));
    return ticks.filter((t) => t >= lo * 0.999 && t <= hi * 1.001);
  }

  draw() {
    const ctx = this.ctx, cv = this.cv, col = this._colors();
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const cssW = cv.clientWidth, cssH = cv.clientHeight;
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    ctx.fillStyle = col.screen; this._roundRect(0, 0, cssW, cssH, 10); ctx.fill();

    const padL = 64, padR = 18, padT = 16, padB = 42;
    const x0 = padL, y0 = padT, w = cssW - padL - padR, h = cssH - padT - padB;
    this._L = { x0, y0, w, h };

    if (this.emptyMsg || this.series.length === 0 || this._allX().length === 0) {
      ctx.fillStyle = col.faint; ctx.font = "13px " + cssVar("--sans", "sans-serif");
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(this.emptyMsg || "Run a benchmark to plot growth.", cssW / 2, cssH / 2);
      return;
    }

    const xs = this._allX(), ys = this._allY();
    const xmin = Math.min(...xs), xmax = Math.max(...xs);
    const ymin = Math.min(...ys), ymax = Math.max(...ys);
    if (!isFinite(ymax) || ymax <= 0) {
      ctx.fillStyle = col.faint; ctx.font = "13px " + cssVar("--sans", "sans-serif");
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("No positive values to plot for this metric.", cssW / 2, cssH / 2);
      return;
    }

    let xdom, ydom, xticks, yticks;
    if (this.xlog) { xdom = [Math.pow(10, Math.floor(Math.log10(xmin))), Math.pow(10, Math.ceil(Math.log10(xmax)))]; xticks = this._ticksLog(xdom[0], xdom[1]); }
    else { xdom = [0, this._niceCeil(xmax)]; xticks = this._ticksLinear(0, xdom[1]); }
    if (this.ylog) { const ylo = Math.max(ymin, 1e-9); ydom = [Math.pow(10, Math.floor(Math.log10(ylo))), Math.pow(10, Math.ceil(Math.log10(ymax)))]; yticks = this._ticksLog(ydom[0], ydom[1]); }
    else { ydom = [0, this._niceCeil(ymax * 1.02)]; yticks = this._ticksLinear(0, ydom[1]); }
    this._xdom = xdom; this._ydom = ydom; this._xlogL = this.xlog; this._ylogL = this.ylog;

    ctx.font = "11px " + cssVar("--mono", "monospace"); ctx.textBaseline = "middle"; ctx.lineWidth = 1;
    const self = this;
    yticks.forEach((t) => {
      const py = self.sy(t); if (py < y0 - 1 || py > y0 + h + 1) return;
      ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x0 + w, py); ctx.stroke();
      ctx.fillStyle = col.muted; ctx.textAlign = "right"; ctx.fillText(fmtSI(t), x0 - 9, py);
    });
    ctx.textBaseline = "top";
    xticks.forEach((t) => {
      const px = self.sx(t); if (px < x0 - 1 || px > x0 + w + 1) return;
      ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(px, y0); ctx.lineTo(px, y0 + h); ctx.stroke();
      ctx.fillStyle = col.muted; ctx.textAlign = "center"; ctx.fillText(fmtSI(t), px, y0 + h + 8);
    });
    ctx.strokeStyle = col.line2; ctx.lineWidth = 1.2; ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);

    ctx.fillStyle = col.faint; ctx.font = "11px " + cssVar("--mono", "monospace");
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.fillText("input size  -  n", x0 + w / 2, y0 + h + 34);
    const yl = this.metric === "ops" ? "operations" : this.metric === "time" ? "time - ms" : "auxiliary space";
    ctx.save(); ctx.translate(15, y0 + h / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center"; ctx.fillText(yl, 0, 0); ctx.restore();

    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();

    // confidence band (shaded) around any ref that carries one - drawn first, behind everything
    this.refs.forEach((rf) => {
      if (!rf.band) return;
      const samples = 120, top = [], bot = [];
      for (let i = 0; i <= samples; i++) {
        const nn = self._sampleN(i, samples, xdom);
        top.push([self.sx(nn), self.sy(rf.band.hi(nn))]);
        bot.push([self.sx(nn), self.sy(rf.band.lo(nn))]);
      }
      ctx.globalAlpha = this.refAlpha * 0.14; ctx.fillStyle = rf.color || col.hot;
      ctx.beginPath();
      top.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      for (let j = bot.length - 1; j >= 0; j--) ctx.lineTo(bot[j][0], bot[j][1]);
      ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    });

    // reference curves (dashed)
    if (this.refs.length) {
      ctx.globalAlpha = this.refAlpha;
      this.refs.forEach((rf) => {
        const samples = 140, pts = [];
        for (let i = 0; i <= samples; i++) { const nn = self._sampleN(i, samples, xdom); pts.push([self.sx(nn), self.sy(rf.fn(nn))]); }
        ctx.beginPath();
        pts.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        if (rf.best) { ctx.strokeStyle = col.hot; ctx.lineWidth = 2.2; ctx.setLineDash([7, 5]); }
        else { ctx.strokeStyle = rf.color || col.ref; ctx.lineWidth = 1.3; ctx.globalAlpha = self.refAlpha * 0.55; ctx.setLineDash([4, 5]); }
        ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = self.refAlpha;
      });
      ctx.globalAlpha = 1;
    }

    // measured series: error bars (time), connecting line, markers
    this.series.forEach((s) => {
      if (self.metric === "time") {
        ctx.strokeStyle = s.color; ctx.globalAlpha = 0.42; ctx.lineWidth = 1.4;
        s.points.forEach((p) => {
          if (p.tHi > p.tLo && p.tLo > 0) {
            const px = self.sx(p.n), ya = self.sy(p.tHi), yb = self.sy(p.tLo);
            ctx.beginPath(); ctx.moveTo(px, ya); ctx.lineTo(px, yb);
            ctx.moveTo(px - 3, ya); ctx.lineTo(px + 3, ya); ctx.moveTo(px - 3, yb); ctx.lineTo(px + 3, yb); ctx.stroke();
          }
        });
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = s.color; ctx.lineWidth = 2.2; ctx.lineJoin = "round";
      ctx.beginPath(); let started = false;
      s.points.forEach((p) => {
        if (self._ylogL && !(p.y > 0)) { started = false; return; }
        const px = self.sx(p.n), py = self.sy(p.y);
        started ? ctx.lineTo(px, py) : ctx.moveTo(px, py); started = true;
      });
      ctx.stroke();
      s.points.forEach((p) => {
        if (self._ylogL && !(p.y > 0)) return;
        const px = self.sx(p.n), py = self.sy(p.y);
        ctx.fillStyle = s.color; ctx.strokeStyle = col.screen; ctx.lineWidth = 2;
        if (s.marker === "sq") { ctx.beginPath(); ctx.rect(px - 3.4, py - 3.4, 6.8, 6.8); ctx.fill(); ctx.stroke(); }
        else if (s.marker === "tri") { ctx.beginPath(); ctx.moveTo(px, py - 4); ctx.lineTo(px + 4, py + 3.5); ctx.lineTo(px - 4, py + 3.5); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        else { ctx.beginPath(); ctx.arc(px, py, 3.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      });
    });

    ctx.restore();
  }

  _sampleN(i, samples, xdom) {
    let nn;
    if (this._xlogL) { const lp = Math.log10(xdom[0]) + (Math.log10(xdom[1]) - Math.log10(xdom[0])) * (i / samples); nn = Math.pow(10, lp); }
    else nn = xdom[0] + (xdom[1] - xdom[0]) * (i / samples);
    return nn < 1 ? 1 : nn;
  }

  sx(v) {
    const L = this._L, d = this._xdom;
    if (this._xlogL) { const a = Math.log10(d[0]), b = Math.log10(d[1]); return L.x0 + (Math.log10(Math.max(v, 1e-9)) - a) / (b - a) * L.w; }
    return L.x0 + (v - d[0]) / (d[1] - d[0]) * L.w;
  }
  sy(v) {
    const L = this._L, d = this._ydom;
    if (this._ylogL) { const a = Math.log10(d[0]), b = Math.log10(d[1]); return L.y0 + L.h - (Math.log10(Math.max(v, 1e-12)) - a) / (b - a) * L.h; }
    return L.y0 + L.h - (v - d[0]) / (d[1] - d[0]) * L.h;
  }
  _roundRect(x, y, w, h, r) {
    const c = this.ctx; c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  _hover(e) {
    if (!this._L || this.series.length === 0) { this.tip.style.opacity = 0; return; }
    const rect = this.cv.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    let best = null, bd = 1e9; const self = this, multi = this.series.length > 1;
    this.series.forEach((s) => s.points.forEach((p) => {
      if (self._ylogL && !(p.y > 0)) return;
      const dx = px - self.sx(p.n), dy = py - self.sy(p.y), d = Math.sqrt(dx * dx + dy * dy);
      if (d < bd) { bd = d; best = { s, p }; }
    }));
    if (!best || bd > 34) { this.tip.style.opacity = 0; return; }
    const p = best.p; let val;
    if (this.metric === "time") { val = fmtMs(p.time); if (p.tHi > p.tLo) val += "  (" + fmtMs(p.tLo) + "-" + fmtMs(p.tHi) + ")"; }
    else if (this.metric === "ops") val = fmtSI(p.ops) + " ops";
    else val = (p.space > 0 ? fmtSI(p.space) + " units" : "0");
    this.tip.innerHTML = (multi ? '<div class="tt-s" style="color:' + best.s.color + '">' + best.s.label + "</div>" : "") +
      '<div><span class="tt-k">n =</span> ' + fmtInt(p.n) + "</div>" +
      '<div><span class="tt-k">' + (this.metric === "ops" ? "ops" : this.metric === "time" ? "time" : "space") + ' =</span> ' + val + "</div>";
    this.tip.style.left = self.sx(p.n) + "px";
    this.tip.style.top = self.sy(p.y) + "px";
    this.tip.style.opacity = 1;
  }

  exportPNG(filename) {
    this.cv.toBlob((blob) => {
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = filename; document.body.appendChild(a); a.click();
      a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }
}
