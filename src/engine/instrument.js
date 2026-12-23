// Automatic operation counting for pasted code: no count() calls needed.
//
// Two halves, both about RUNNING the code, not guessing from its text:
//   instrument(src)        adds a tick to every loop iteration and every function call
//   chargeBuiltins(count)  makes library calls pay for their hidden loops while the code runs, so that
//                          `for (x of a) if (b.includes(x))` is seen as the n² it is
//
// instrument() is a tokenizer plus a handful of local insertions, not a parser: it only needs to find
// loop headers and function bodies. The caller compiles the result, and if that fails (syntax this file
// does not understand) falls back to timing alone, so the worst case is "no count", never a wrong one.

const KEYWORDS_BEFORE_REGEX = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "instanceof", "yield", "await"]);
const PUNCT = [">>>=", "...", "===", "!==", "**=", "<<=", ">>=", ">>>", "&&=", "||=", "??=", "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "**"];
const OPEN = { "(": ")", "[": "]", "{": "}" };
const ID_START = /[\p{L}\p{Nl}$_#\\]/u, ID_PART = /[\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}$\u200c\u200d\\]/u;

// -> [{ type: id|num|str|re|tpl|punct, v, s, e, nl }] plus match[i] = index of the partner bracket.
export function tokenize(src) {
  const toks = [], match = [], stack = [];
  let i = 0, nl = false;
  const push = (type, s, e) => { toks.push({ type, v: src.slice(s, e), s, e, nl }); nl = false; };
  const fail = (m) => { throw new SyntaxError(m); };
  // Read a template literal chunk starting at i (just after ` or the } closing a ${...}).
  const template = (s) => {
    while (i < src.length) {
      if (src[i] === "\\") { i += 2; continue; }
      if (src[i] === "`") { i++; push("tpl", s, i); return; }
      if (src[i] === "$" && src[i + 1] === "{") { i += 2; push("tpl", s, i); stack.push({ close: "tpl", at: toks.length - 1 }); return; }
      i++;
    }
    fail("unterminated template");
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029") { nl = true; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); if (e < 0) fail("unterminated comment"); if (src.slice(i, e).includes("\n")) nl = true; i = e + 2; continue; }
    const s = i, prev = toks[toks.length - 1];
    if (c === '"' || c === "'") { i++; while (i < src.length && src[i] !== c) { if (src[i] === "\\") i++; i++; } if (i >= src.length) fail("unterminated string"); i++; push("str", s, i); continue; }
    if (c === "`") { i++; template(s); continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] || ""))) { i++; while (i < src.length && (/[0-9a-zA-Z_.]/.test(src[i]) || (/[+-]/.test(src[i]) && /[eE]/.test(src[i - 1]) && !/^0[xX]/.test(src.slice(s, i))))) i++; push("num", s, i); continue; }
    if (ID_START.test(c) || c.charCodeAt(0) > 0xd7ff) { i++; while (i < src.length && (ID_PART.test(src[i]) || src.charCodeAt(i) > 0xd7ff)) i++; push("id", s, i); continue; }
    if (c === "/") {
      const value = prev && (prev.type === "num" || prev.type === "str" || prev.type === "re" || (prev.type === "tpl" && prev.v.endsWith("`")) || (prev.type === "id" && !(KEYWORDS_BEFORE_REGEX.has(prev.v) && !isMember(toks, toks.length - 1))) || (prev.type === "punct" && ["]", "}", "++", "--"].includes(prev.v)) || (isP(prev, ")") && !afterCondition(toks, match)));
      if (!value) {
        i++; let cls = false;
        while (i < src.length && (cls || src[i] !== "/")) { if (src[i] === "\\") i++; else if (src[i] === "[") cls = true; else if (src[i] === "]") cls = false; else if (src[i] === "\n") fail("unterminated regex"); i++; }
        i++; while (i < src.length && /[a-z]/i.test(src[i])) i++;
        push("re", s, i); continue;
      }
    }
    if (c === "}" && stack.length && stack[stack.length - 1].close === "tpl") { const open = stack.pop(); i++; const at = toks.length; template(s); match[open.at] = at; match[at] = open.at; continue; }
    const p = PUNCT.find((x) => src.startsWith(x, i)) || c;
    const punct = p === "?." && /[0-9]/.test(src[i + 2] || "") ? "?" : p;
    i += punct.length; push("punct", s, i);
    const at = toks.length - 1;
    if (OPEN[punct]) stack.push({ close: OPEN[punct], at });
    else if (punct === ")" || punct === "]" || punct === "}") { const o = stack.pop(); if (!o || o.close !== punct) fail("unbalanced " + punct); match[o.at] = at; match[at] = o.at; }
  }
  if (stack.length) fail("unbalanced brackets");
  return { toks, match };
}
// `if (x) /re/.test(y)`: after the ) of a condition a slash starts a regex; after any other ) it divides.
function afterCondition(toks, match) { const q = toks[match[toks.length - 1] - 1]; return !!q && q.type === "id" && ["if", "while", "for", "with"].includes(q.v); }
const isP = (t, v) => !!t && t.type === "punct" && t.v === v;
const isId = (t, v) => !!t && t.type === "id" && t.v === v;
// `x.for`, `{ if: 1 }`: a keyword used as a plain name
function isMember(toks, i) { return isP(toks[i - 1], ".") || isP(toks[i - 1], "?.") || isP(toks[i + 1], ":"); }

const CONTROL = new Set(["if", "for", "while", "switch", "with", "catch"]);
const TICK = "__tick()";

// Index of the last token of the expression that starts at token `start`.
function exprEnd(toks, match, start) {
  const hop = (j) => { while (match[j] > j) j = match[j]; return j; };   // skip a bracketed group (a template with several ${…} is a chain of them)
  let end = start, ternary = 0;
  for (let j = start; j < toks.length; j = hop(j) + 1) {
    const u = toks[j];
    if (u.type === "punct" && (u.v === ")" || u.v === "]" || u.v === "}" || u.v === "," || u.v === ";")) break;
    if (u.type === "tpl" && u.v[0] === "}") break;                       // the } that closes the ${…} we are inside
    if (isP(u, "?")) ternary++;
    if (isP(u, ":")) { if (!ternary) break; ternary--; }
    if (j > start && u.nl && endsValue(toks[end]) && startsStatement(u)) break;
    end = hop(j);
  }
  return end;
}

// Is the { or [ at `open` a destructuring pattern rather than a literal?
function isPattern(toks, match, parent, open) {
  const prev = toks[open - 1], next = toks[match[open] + 1], p = parent[open];
  if (isP(prev, "=")) return false;                                      // a value or a default value
  if (isP(next, "=") || isId(next, "of") || isId(next, "in")) return true;
  if (p === undefined) return false;
  if (isP(toks[p], "(")) { const after = toks[match[p] + 1], q = toks[p - 1]; return isP(after, "=>") || (isP(after, "{") && !(q && q.type === "id" && CONTROL.has(q.v) && q.v !== "catch")); }
  return isP(toks[p], "{") || isP(toks[p], "[") ? isPattern(toks, match, parent, p) : false;
}

// Return src with a tick in every loop iteration and function call, __own() around whatever an object spread
// or rest copies (a hidden loop over its keys), and __list() around the list handed to f.apply(x, list).
export function instrument(src) {
  const { toks, match } = tokenize(src), ins = [], doTail = new Set();
  const put = (pos, text, open) => ins.push({ pos, text, order: open ? 1 : 0, i: ins.length });
  const wrap = (a, b, before, after) => { put(toks[a].s, before, true); put(toks[b].e, after, false); };   // tokens a..b inclusive
  const hop = (j) => { while (match[j] > j) j = match[j]; return j; };
  const parent = [], open = [], copied = new Set(), atStart = new Map();   // atStart: { of a body -> names of rest objects made on the way in
  toks.forEach((t, i) => { if (match[i] < i && t.type === "punct") open.pop(); parent[i] = open[open.length - 1]; if (match[i] > i && t.type === "punct") open.push(i); });
  // A function's first statement, but after "use strict" and friends, which only count when they come first.
  const enter = (i) => {
    let at = toks[i].e, j = i + 1, bare = false;
    while (toks[j] && toks[j].type === "str" && (isP(toks[j + 1], ";") || isP(toks[j + 1], "}") || (toks[j + 1] && toks[j + 1].nl && startsStatement(toks[j + 1])))) { bare = !isP(toks[j + 1], ";"); at = bare ? toks[j].e : toks[j + 1].e; j += bare ? 1 : 2; }
    put(at, (bare ? ";" : "") + TICK + ";" + owned(i), true);
  };
  const owned = (i) => (atStart.get(i) || []).map((name) => "__own(" + name + ");").join("");

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], next = toks[i + 1];
    if (t.type === "id" && !isMember(toks, i)) {
      if (t.v === "do" && isP(next, "{")) { put(next.e, TICK + ";", true); if (isId(toks[match[i + 1] + 1], "while")) doTail.add(match[i + 1] + 1); }
      else if (t.v === "while" && isP(next, "(") && !doTail.has(i)) wrap(i + 2, match[i + 1] - 1, "((", ") && " + TICK + ")");
      else if (t.v === "for" && (isP(next, "(") || (isId(next, "await") && isP(toks[i + 2], "(")))) {
        const open = isP(next, "(") ? i + 1 : i + 2, close = match[open], semis = []; let word = -1;
        for (let j = open + 1; j < close; j = hop(j) + 1) {
          if (isP(toks[j], ";")) semis.push(j);
          else if (word < 0 && j > open + 1 && (isId(toks[j], "of") || isId(toks[j], "in"))) word = j;
        }
        if (semis.length === 2) { if (semis[1] === semis[0] + 1) put(toks[semis[0]].e, TICK, true); else wrap(semis[0] + 1, semis[1] - 1, "((", ") && " + TICK + ")"); }
        else if (word > 0 && toks[word].v === "in") wrap(word + 1, close - 1, "__keys(", ")");
        // for…of needs nothing here: iterating is charged by chargeBuiltins (or by the generator's own loops)
      }
    }
    // function bodies: `=> {`, `function f(…) {`, `method(…) {`
    if (isP(t, "{")) {
      const p = toks[i - 1];
      if (isP(p, "=>")) enter(i);
      else if (isP(p, ")")) {
        const o = match[i - 1], q = toks[o - 1], control = q && q.type === "id" && !isP(toks[o - 2], ".") && (CONTROL.has(q.v) || (q.v === "await" && isId(toks[o - 2], "for")));
        if (q && !control) enter(i); else if (atStart.has(i)) put(t.e, owned(i), true);
      }
    }
    // object spread and rest: only a literal or a pattern can have ... directly inside {}
    if (isP(t, "...") && isP(toks[parent[i]], "{")) {
      let top = parent[i];
      if (!isPattern(toks, match, parent, top)) wrap(i + 1, exprEnd(toks, match, i + 1), "__own(", ")");
      else {
        while (parent[top] !== undefined && !isP(toks[match[top] + 1], "=") && (isP(toks[parent[top]], "{") || isP(toks[parent[top]], "["))) top = parent[top];
        const rest = toks[i + 1], p = parent[top], after = isP(toks[p], "(") ? match[p] + 1 : -1, body = isP(toks[after], "=>") ? after + 1 : after;
        if (rest && rest.type === "id" && toks[body]) atStart.set(body, [...(atStart.get(body) || []), rest.v]);    // function f({ a, ...rest }) {   for (const { ...x } of xs) {
        const eq = match[top] + 1; if (isP(toks[eq], "=") && !copied.has(eq)) { copied.add(eq); wrap(eq + 1, exprEnd(toks, match, eq + 1), "__own(", ")"); }
      }
    }
    // arrow with an expression body: `=> expr`
    if (isP(t, "=>") && next && !isP(next, "{")) {
      wrap(i + 1, exprEnd(toks, match, i + 1), "(" + TICK + ", " + (atStart.get(i + 1) || []).map((name) => "__own(" + name + "), ").join(""), ")");
    }
    // f.apply(x, list), Reflect.apply(f, x, list): charge the list
    if (isId(t, "apply") && isP(toks[i - 1], ".") && isP(next, "(")) {
      let arg = i + 2; for (let skip = isId(toks[i - 2], "Reflect") ? 2 : 1; skip > 0 && arg > 0; skip--) { const comma = isP(toks[arg], "...") || isP(toks[arg], ")") ? -1 : exprEnd(toks, match, arg) + 1; arg = isP(toks[comma], ",") ? comma + 1 : -1; }
      if (arg > 0 && !isP(toks[arg], ")") && !isP(toks[arg], "...")) wrap(arg, exprEnd(toks, match, arg), "__list(", ")");
    }
  }
  ins.sort((a, b) => a.pos - b.pos || a.order - b.order || a.i - b.i);
  let out = "", at = 0; for (const x of ins) { out += src.slice(at, x.pos) + x.text; at = x.pos; }
  return out + src.slice(at);
}
function endsValue(t) { return t.type !== "punct" ? !(t.type === "id" && KEYWORDS_BEFORE_REGEX.has(t.v)) : [")", "]", "}", "++", "--"].includes(t.v); }
function startsStatement(t) { return t.type === "id" ? !["in", "instanceof"].includes(t.v) : t.type === "num" || t.type === "str" || isP(t, "{") || isP(t, "++") || isP(t, "--") || isP(t, "!") || isP(t, "~"); }

// Does this code call the given hook itself? Reads tokens, so a mention in a comment or string, a method
// (list.count()) or the author's own function of that name does not count.
export function callsHook(src, name) {
  let toks, match; try { ({ toks, match } = tokenize(src)); } catch { return new RegExp("\\b" + name + "\\s*\\(").test(src); }
  const own = toks.some((t, i) => isId(t, name) && ((toks[i - 1] && ["function", "let", "const", "var"].includes(toks[i - 1].v)) || isP(toks[i + 1], "=")));
  return !own && toks.some((t, i) => isId(t, name) && isP(toks[i + 1], "(") && !isP(toks[i - 1], ".") && !isP(toks[i - 1], "?.") && !isP(toks[match[i + 1] + 1], "{"));   // name(…) { is a method being defined
}

// Turn pasted source into a function. Accepts an expression ("(a) => …", "function f(a) {…}") or a whole
// snippet with helpers (see entryPoint for which one runs).
export function compile(src, names, values) {
  const make = (body) => new Function(...names, body)(...values);
  let f, first, expression = src;
  try { const { toks } = tokenize(src); let k = toks.length; while (k && isP(toks[k - 1], ";")) k--; if (k) expression = src.slice(0, toks[k - 1].e); } catch { /* let the real compiler complain */ }
  try { f = make("return (" + expression + "\n);"); } catch (e) { if (!(e instanceof SyntaxError)) throw e; first = e; }
  if (first) {
    let entry; try { entry = entryPoint(src); } catch { throw first; }
    if (!entry) throw first;
    f = make(src + "\n;return " + entry + ";");
  }
  if (typeof f !== "function") throw new TypeError("that is " + (f === undefined ? "nothing" : "a " + typeof f) + ", not a function");
  return f;
}
// Which top-level function of a snippet should run? One called solve/solution/main/run if there is one,
// else the one no other function uses (a helper is whatever the others call), else the last.
export function entryPoint(src) {
  const { toks, match } = tokenize(src), found = [];
  for (let i = 0; i < toks.length; i = (match[i] > i ? match[i] : i) + 1) {
    const t = toks[i]; if (t.type !== "id") continue;
    if (t.v === "function") {
      const at = isP(toks[i + 1], "*") ? i + 2 : i + 1, n = toks[at];
      if (n && n.type === "id" && !isP(toks[i - 1], "=") && isP(toks[at + 1], "(")) { const body = match[at + 1] + 1; found.push({ name: n.v, from: i, to: match[body] || body }); i = found[found.length - 1].to; }
    } else if ((t.v === "const" || t.v === "let" || t.v === "var") && isP(toks[i + 2], "=")) {
      const v = toks[i + 3], after = isP(v, "(") ? toks[match[i + 3] + 1] : toks[i + 4];
      if (isId(v, "function") || isId(v, "async") || isP(after, "=>")) { found.push({ name: toks[i + 1].v, from: i, to: exprEnd(toks, match, i + 3) }); i = found[found.length - 1].to; }
    }
  }
  const named = found.find((f) => /^(solve|solution|main|run)$/i.test(f.name)); if (named) return named.name;
  const own = (g, name) => { for (let j = g.from + 1; j <= g.to; j++) if (isId(toks[j], name) && (["let", "const", "var"].includes(toks[j - 1].v) || (isP(toks[j - 1], ",") || isP(toks[j - 1], "(")) && j < g.params)) return true; return false; };
  for (const g of found) { let j = g.from; while (j < g.to && !isP(toks[j], "(")) j++; g.params = match[j] || g.from; }
  const used = (f) => found.some((g) => { if (g === f || own(g, f.name)) return false; for (let j = g.from; j <= g.to; j++) if (isId(toks[j], f.name) && !isP(toks[j - 1], ".") && !isP(toks[j - 1], "?.")) return true; return false; });
  const top = found.filter((f) => !used(f)), pick = top.length ? top : found;
  return pick.length ? pick[pick.length - 1].name : null;
}
// The name to show for pasted code, or null for an anonymous function.
export function functionName(src) { try { return entryPoint(src.trim().replace(/^\(\s*(?=(async\s+)?function\b)/, "").replace(/\)\s*;*\s*$/, (m) => (/^\s*\(\s*(async\s+)?function\b/.test(src) ? "" : m))); } catch { return null; } }

// Can this regex match nowhere but at the very start (/^#/)? Then a miss costs one look, not a scan.
function onlyAtStart(re) {
  const s = re.source; if (s[0] !== "^" || re.multiline) return false;
  for (let i = 0, depth = 0, cls = false; i < s.length; i++) { const c = s[i]; if (c === "\\") i++; else if (cls) cls = c !== "]"; else if (c === "[") cls = true; else if (c === "(") depth++; else if (c === ")") depth--; else if (c === "|" && !depth) return false; }
  return true;
}

// How many values are inside this one, all levels together?
function weigh(root, keysOf) {
  const seen = new Set(), todo = [root]; let k = 0;
  while (todo.length && k < 5e6) { const v = todo.pop(); k++; if (v === null || typeof v !== "object" || seen.has(v)) continue; seen.add(v); if (ArrayBuffer.isView(v)) k += v.length || 0; else if (v instanceof Map) k += 2 * v.size; else if (v instanceof Set) k += v.size; else { const ks = keysOf(v); for (let i = 0; i < ks.length; i++) todo.push(v[ks[i]]); } }
  return k;
}

// While pasted code runs, make built-in methods report the work they hide. Returns a function that puts
// everything back. Costs are the textbook ones (elements looked at, copied or moved).
export function chargeBuiltins(count) {
  const undo = [], nativeSrc = Function.prototype.toString, has = String.prototype.includes, keysOf = Object.keys, call = Reflect.apply;   // the originals: ours must stay unbilled
  const isNative = (f) => typeof f === "function" && call(has, call(nativeSrc, f, []), ["[native code]"]);
  const patch = (obj, names, make) => {
    for (let i = 0; i < names.length; i++) {                      // (no for…of in here: once iterators are patched it would bill us)
      const name = names[i], d = Object.getOwnPropertyDescriptor(obj, name); if (!d || typeof d.value !== "function") continue;
      Object.defineProperty(obj, name, { ...d, value: make(d.value, name) }); undo.push(() => Object.defineProperty(obj, name, d));
    }
  };
  const after = (cost) => (orig) => function (...a) { const r = call(orig, this, a); count(cost(this, r, a)); return r; };
  const len = (self) => self.length, result = (_, r) => r.length;
  const Typed = Object.getPrototypeOf(Uint8Array.prototype), indexOfA = Array.prototype.indexOf, indexOfT = Typed.indexOf;

  for (const [P, find] of [[Array.prototype, indexOfA], [Typed, indexOfT]]) {
    patch(P, ["includes"], (orig) => function (...a) { const r = call(orig, this, a); let n = this.length; if (r) { const at = call(find, this, a); if (at >= 0) n = at + 1; } count(n); return r; });
    patch(P, ["indexOf"], after((s, r) => (r < 0 ? s.length : r + 1)));
    patch(P, ["lastIndexOf"], after((s, r) => (r < 0 ? s.length : s.length - r)));
    patch(P, ["reverse", "toReversed", "join", "fill", "copyWithin", "with"], after(len));
    patch(P, ["slice", "concat", "flat", "toSpliced"], after(result));
    // Callbacks that are our own instrumented code tick for themselves; native ones (Number, Boolean) cannot.
    patch(P, ["map", "forEach", "filter", "some", "every", "find", "findIndex", "findLast", "findLastIndex", "reduce", "reduceRight", "flatMap"],
      (orig) => function (cb, ...rest) { return call(orig, this, [isNative(cb) ? function (...a) { count(1); return call(cb, this, a); } : cb, ...rest]); });
  }
  const text = (a, b) => { count(1); const x = `${a}`, y = `${b}`; return x < y ? -1 : x > y ? 1 : 0; };
  // the order typed arrays use natively: -0 before 0, NaN last
  const numeric = (a, b) => { count(1); if (a !== a) return b !== b ? 0 : 1; if (b !== b) return -1; if (a < b) return -1; if (a > b) return 1; return a === 0 && !Object.is(a, b) ? (Object.is(a, -0) ? -1 : 1) : 0; };
  const sorter = (plain) => (orig) => function (cmp) { return call(orig, this, [cmp === undefined ? plain : isNative(cmp) ? (a, b) => { count(1); return cmp(a, b); } : cmp]); };
  patch(Array.prototype, ["sort", "toSorted"], sorter(text)); patch(Typed, ["sort", "toSorted"], sorter(numeric));
  patch(Array.prototype, ["shift"], (orig) => function () { count(Math.max(1, this.length)); return call(orig, this, []); });
  patch(Array.prototype, ["unshift"], after(len));
  patch(Array.prototype, ["splice"], (orig) => function (...a) { const n = this.length, at = a.length ? Math.trunc(Number(a[0])) || 0 : n; count(Math.max(1, n - (at < 0 ? Math.max(0, n + at) : Math.min(at, n)))); return call(orig, this, a); });
  patch(Typed, ["set"], after((_, r, a) => a[0].length));

  // for…of, spread, destructuring, new Set(array), Array.from(iterable): all go through these next()s.
  const iterators = [[][Symbol.iterator](), new Set()[Symbol.iterator](), new Map()[Symbol.iterator](), ""[Symbol.iterator]()];
  for (let i = 0; i < iterators.length; i++) {
    patch(Object.getPrototypeOf(iterators[i]), ["next"], (orig) => function () { const r = call(orig, this, []); if (!r.done) count(1); return r; });
  }
  patch(Array, ["from"], (orig) => function (src, cb, ...rest) { const r = call(orig, this, [src, cb, ...rest]); if (src != null && typeof src[Symbol.iterator] !== "function" && (!cb || isNative(cb))) count(r.length); return r; });

  const S = String.prototype;
  // A regex reports through exec, which test, match, replace, split and search all go through.
  patch(RegExp.prototype, ["exec"], (orig) => function (s) {
    const from = this.global || this.sticky ? this.lastIndex : 0, r = call(orig, this, [s]);
    count(Math.max(1, r ? r.index + r[0].length - from : this.sticky || onlyAtStart(this) ? 1 : String(s).length - from)); return r;
  });
  const isRegex = (a) => a.length > 0 && a[0] instanceof RegExp;
  patch(S, ["indexOf", "includes", "lastIndexOf"], after((s, r, a) => (typeof r === "number" && r >= 0 ? r : s.length) + (String(a[0]).length || 1)));
  patch(S, ["startsWith", "endsWith"], after((_, r, a) => String(a[0]).length || 1));
  patch(S, ["split", "replace", "replaceAll", "match", "matchAll", "search"], after((s, _, a) => (isRegex(a) ? 0 : s.length || 1)));
  patch(S, ["toLowerCase", "toUpperCase", "trim", "normalize", "localeCompare"], after((s) => s.length || 1));
  patch(S, ["slice", "substring", "substr", "repeat", "padStart", "padEnd", "concat"], after((_, r) => r.length || 1));
  patch(Object, ["keys", "values", "entries", "getOwnPropertyNames"], after(result));
  patch(Object, ["assign"], (orig) => function (t, ...src) { for (const s of src) if (s && typeof s === "object") count(Reflect.ownKeys(s).length); return call(orig, this, [t, ...src]); });
  patch(Set.prototype, ["union", "symmetricDifference"], after((s, _, a) => s.size + (a[0].size || 0)));
  patch(Set.prototype, ["intersection", "isDisjointFrom"], after((s, _, a) => Math.min(s.size, a[0].size)));
  patch(Set.prototype, ["difference", "isSubsetOf"], after((s) => s.size)); patch(Set.prototype, ["isSupersetOf"], after((_, r, a) => a[0].size));
  let owner = globalThis; while (owner && !Object.prototype.hasOwnProperty.call(owner, "structuredClone")) owner = Object.getPrototypeOf(owner);
  if (owner) patch(owner, ["structuredClone"], after((_, r) => weigh(r, keysOf)));
  patch(JSON, ["stringify"], after((_, r) => (r ? r.length : 1)));
  patch(JSON, ["parse"], after((_, r, a) => String(a[0]).length));
  return () => { while (undo.length) undo.pop()(); };
}
