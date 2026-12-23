// A tiny dependency-free driver for a real (headless) Chromium browser over the DevTools protocol.
// Used by the browser suite to click through the built page the way a person would. Needs Node 22+
// (built-in WebSocket) and an installed Edge/Chrome/Chromium; callers skip politely without them.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

export function findBrowser() {
  const env = process.env.BROWSER_PATH;
  const list = [
    env,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"
  ];
  return list.find((p) => p && fs.existsSync(p)) || null;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch() {
  const exe = findBrowser();
  if (!exe) throw new Error("no Chromium-based browser found (set BROWSER_PATH)");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "cb-browser-"));
  const proc = spawn(exe, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--mute-audio", "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  let lines = null;
  for (let i = 0; i < 150 && !lines; i++) {
    await wait(100);
    try { const t = fs.readFileSync(portFile, "utf8").trim().split("\n"); if (t.length >= 2) lines = t; } catch { /* not up yet */ }
  }
  if (!lines) { proc.kill(); throw new Error("browser did not start"); }
  const ws = new WebSocket("ws://127.0.0.1:" + lines[0].trim() + lines[1].trim());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("devtools socket failed")); });

  let nextId = 0; const pending = new Map(), listeners = new Set();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    else listeners.forEach((fn) => fn(m));
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++nextId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  return {
    async page({ width = 1280, height = 900, mobile = false, dpr = 1, dark = true, initScript = "" } = {}) {
      const { browserContextId } = await send("Target.createBrowserContext");
      const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const S = (m, p) => send(m, p, sessionId);
      const errors = [];
      listeners.add((m) => {
        if (m.sessionId !== sessionId) return;
        if (m.method === "Runtime.exceptionThrown") { const d = m.params.exceptionDetails; errors.push((d.exception && d.exception.description) || d.text); }
        if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map((a) => a.value || a.description).join(" "));
      });
      await S("Page.enable"); await S("Runtime.enable");
      const P = {
        errors,
        cdp: S,
        async viewport(w, h, mob = false, ratio = 1) {
          await S("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: ratio, mobile: mob });
          await S("Emulation.setTouchEmulationEnabled", { enabled: mob });
        },
        async scheme(isDark) { await S("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: isDark ? "dark" : "light" }] }); },
        async goto(url) {
          const loaded = new Promise((res) => { const fn = (m) => { if (m.sessionId === sessionId && m.method === "Page.loadEventFired") { listeners.delete(fn); res(); } }; listeners.add(fn); });
          await S("Page.navigate", { url }); await loaded;
        },
        async eval(fnOrExpr, ...args) {
          const expression = typeof fnOrExpr === "function" ? `(${fnOrExpr})(${args.map((a) => JSON.stringify(a)).join(",")})` : fnOrExpr;
          const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
          if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
          return r.result.value;
        },
        async until(fnOrExpr, { timeout = 30000, label = "condition" } = {}, ...args) {
          const t0 = Date.now();
          while (Date.now() - t0 < timeout) { if (await P.eval(fnOrExpr, ...args)) return true; await wait(60); }
          throw new Error("timed out waiting for " + label);
        },
        async click(selector) {
          const b = await P.eval((s) => { const e = document.querySelector(s); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }, selector);
          if (!b || !b.w) throw new Error("not clickable: " + selector);
          await P.mouse(b.x, b.y, true);
        },
        async mouse(x, y, press = false) {
          await S("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
          if (press) { await S("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }); await S("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }); }
        },
        async set(selector, value) {
          await P.eval((s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, selector, value);
        },
        async shot(file, { full = false } = {}) {
          const { data } = await S("Page.captureScreenshot", { format: "png", captureBeyondViewport: full });
          fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(data, "base64")); return file;
        },
        async close() { await send("Target.closeTarget", { targetId }); await send("Target.disposeBrowserContext", { browserContextId }).catch(() => {}); }
      };
      await P.viewport(width, height, mobile, dpr); await P.scheme(dark);
      if (initScript) await S("Page.addScriptToEvaluateOnNewDocument", { source: initScript });
      return P;
    },
    async close() {
      await Promise.race([send("Browser.close").catch(() => {}), wait(1500)]);     // it may hang up without answering
      ws.close(); await wait(300); if (proc.exitCode === null) proc.kill();
      proc.unref();                                      // a browser that will not die must not keep the tests from ending
      for (let i = 0; i < 10; i++) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await wait(200); } }
    }
  };
}
