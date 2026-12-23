// Dependency-free ES-module bundler. No npm, no network - only node:fs / node:path.
//
// Strategy: topologically order the local import graph and CONCATENATE the modules into a single
// IIFE scope, stripping `import`/`export` keywords (the imported names are simply defined earlier
// in the same scope). This is far more robust than a require()-shim with binding rewrites - the
// only hazard is a top-level NAME COLLISION between two modules, which we detect and throw on.
//
// Documented source subset (our own code obeys it):
//   • imports/exports are single-line and start at the beginning of a line
//   • `import { a, b as c } from "./rel.js";`   • `import "./rel.js";` (side effect)
//   • `export { a, b } from "./rel.js";` (re-export)   • `export { a, b };`
//   • `export function|const|let|var|class|async function NAME ...`
//   • only relative specifiers ("./", "../") - no bare or dynamic imports in bundled paths
//   • no `export default`

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function resolveDep(spec, fromFile) {
  if (!spec.startsWith(".")) throw new Error(`bare/dynamic import not allowed in bundle: "${spec}" (in ${fromFile})`);
  let p = path.resolve(path.dirname(fromFile), spec);
  if (!fs.existsSync(p) && fs.existsSync(p + ".js")) p += ".js";
  return p;
}

// Anchored at column 0: only TOP-LEVEL declarations matter for concatenation collisions
// (function-local `let a` etc. are indented and must be ignored).
const DECL_RE = /^(?:async\s+)?(function|const|let|var|class)\s+([A-Za-z0-9_$]+)/;

export function parseModule(filePath) {
  const src = fs.readFileSync(filePath, "utf8");
  const deps = [];
  const exportNames = [];
  const declNames = [];
  const out = [];
  for (const raw of src.split(/\r?\n/)) {
    const line = raw;
    const t = line.trim();
    let m;
    // import { ... } from "..."
    if ((m = t.match(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']\s*;?$/))) {
      if (/\bas\b/.test(m[1])) throw new Error(`import aliasing ("as") is not supported by the concat bundler (in ${filePath}): ${t}`);
      deps.push(resolveDep(m[2], filePath)); continue;
    }
    // import "..."  (side-effect)
    if ((m = t.match(/^import\s+["']([^"']+)["']\s*;?$/))) { deps.push(resolveDep(m[1], filePath)); continue; }
    // any other import form (default, namespace, dynamic, bare) is rejected loudly
    if (/^import\b/.test(t) || /^import\s*\(/.test(t)) {
      const sm = t.match(/from\s*["']([^"']+)["']/);
      const spec = sm ? sm[1] : "";
      if (spec && !spec.startsWith(".")) throw new Error(`bare/dynamic import not allowed in bundle: "${spec}" (in ${filePath})`);
      if (!sm) { const dm = t.match(/import\s*\(\s*["']([^"']+)["']/); if (dm && !dm[1].startsWith(".")) throw new Error(`bare/dynamic import not allowed in bundle: "${dm[1]}" (in ${filePath})`); }
      throw new Error(`unsupported import form (use named imports only) in ${filePath}: ${t}`);
    }
    // export { ... } from "..."  (re-export)
    if ((m = t.match(/^export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']\s*;?$/))) {
      if (/\bas\b/.test(m[1])) throw new Error(`re-export aliasing ("as") is not supported by the concat bundler (in ${filePath}): ${t}`);
      deps.push(resolveDep(m[2], filePath));
      m[1].split(",").forEach((s) => { const n = s.trim(); if (n) exportNames.push(n); });
      continue;
    }
    // export { ... }
    if ((m = t.match(/^export\s*\{([^}]*)\}\s*;?$/))) {
      m[1].split(",").forEach((s) => { const n = s.trim().split(/\s+as\s+/).pop().trim(); if (n) exportNames.push(n); });
      continue;
    }
    // export function|const|... NAME
    if ((m = line.match(/^(\s*)export\s+((?:async\s+)?(?:function|const|let|var|class))\s+([A-Za-z0-9_$]+)/))) {
      if (m[2] === "var") throw new Error(`top-level \`export var\` is not supported (use const/let - var multi-declarators evade the collision check and node --check) in ${filePath}: ${t}`);
      exportNames.push(m[3]); declNames.push(m[3]);
      out.push(m[1] + m[2] + " " + m[3] + line.slice(m[0].length));
      continue;
    }
    if (/^\s*export\s+default\b/.test(t)) throw new Error(`export default is not supported by the bundler (in ${filePath})`);
    // top-level `var` is rejected: its multi-declarator form (var a, b) is invisible to the
    // collision detector AND legal to redeclare, so node --check can't catch a silent clobber.
    if (/^var\b/.test(line)) throw new Error(`top-level \`var\` is not supported by the bundler (use const/let) in ${filePath}: ${t}`);
    // record top-level declarations for collision detection (non-exported too)
    const d = line.match(DECL_RE);
    if (d) declNames.push(d[2]);
    out.push(line);
  }
  return { filePath, deps, exportNames, declNames, code: out.join("\n") };
}

// Post-order DFS over the import graph -> dependencies precede dependents.
export function flatten(entryPath) {
  const seen = new Map();          // filePath -> parsed module
  const order = [];
  const stack = new Set();
  (function visit(p) {
    if (stack.has(p)) {            // back-edge on the current path = genuine import cycle (would TDZ-crash)
      const cyclePath = [...stack, p].map((f) => path.relative(process.cwd(), f).replace(/\\/g, "/")).join(" -> ");
      throw new Error("import cycle detected (unsupported): " + cyclePath);
    }
    if (seen.has(p)) return;       // already fully processed via another path
    stack.add(p);
    const mod = parseModule(p);
    seen.set(p, mod);
    for (const d of mod.deps) visit(d);
    stack.delete(p);
    order.push(mod);
  })(path.resolve(entryPath));
  return order;
}

// Bundle an entry into one IIFE. If globalName is given, the entry's exported names are assigned
// to globalThis[globalName] (used so Node tests and the worker harness can reach the namespace).
export function bundle(entryPath, opts = {}) {
  const mods = flatten(entryPath);

  // collision detection across all top-level declared names
  const owner = new Map();
  for (const m of mods) {
    for (const name of m.declNames) {
      if (owner.has(name) && owner.get(name) !== m.filePath) {
        throw new Error(`top-level name collision: "${name}" declared in both\n  ${owner.get(name)}\n  ${m.filePath}\n(rename one - the bundler concatenates modules into one scope)`);
      }
      owner.set(name, m.filePath);
    }
  }

  const base = opts.root || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");   // never process.cwd(): the artifact must not depend on where you ran it
  const body = mods.map((m) => `// ==== ${path.relative(base, m.filePath).replace(/\\/g, "/")} ====\n${m.code}`).join("\n\n");
  const entry = mods[mods.length - 1];
  let tail = "";
  if (opts.globalName) tail = `\nglobalThis[${JSON.stringify(opts.globalName)}] = { ${entry.exportNames.join(", ")} };`;
  if (opts.append) tail += "\n" + opts.append;

  const code = `(function(){\n"use strict";\n${body}${tail}\n})();`;
  return { code, modules: mods.map((m) => m.filePath), exportNames: entry.exportNames };
}

export function readText(p) { return fs.readFileSync(p, "utf8"); }
