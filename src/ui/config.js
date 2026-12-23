import { expectedFor, expectedSpaceFor, LABELS } from "../analysis/analysis-entry.js";
import { functionName } from "../engine/instrument.js";
import { fmtInt, parseSizes } from "./format.js";
import { MAX_SIZE, MAX_SIZES } from "./share.js";

// From what the controls say to what the engine runs. Pure (no DOM), so every rule here is unit-tested.
//   form = { mode, algoId, contenders, dist, sizes (text), trials, seed, gen, src, expectedKey }
//   -> { engine: config for runBenchmark, series: one description per curve, share: link/save payload }

export const SHAPES = ["random", "sorted", "reversed", "nearly"];
export const SHAPE_LABEL = { random: "Random", sorted: "Sorted", reversed: "Reversed", nearly: "Nearly sorted", sparse: "Sparse", dense: "Dense", all: "All shapes" };
export const MAX_SERIES = 6;

export function shapesOf(meta) { return !meta || !meta.distAware ? [] : meta.dists || SHAPES; }

// Shapes offered for the current choice: every shape any contender understands, plus "all" for a single one.
export function shapeOptions(metas, single) {
  const all = []; for (const m of metas) for (const s of shapesOf(m)) if (!all.includes(s)) all.push(s);
  return all.length && single ? [...all, "all"] : all;
}

// Default sizes when several algorithms share one axis: the list that every one of them can finish.
export function sharedSizes(metas) {
  return metas.map((m) => m.sizes).reduce((a, b) => (a[a.length - 1] <= b[b.length - 1] ? a : b)).slice();
}

const describe = (m, i, dist, label) => ({ key: String.fromCharCode(65 + i), slot: i, id: m.id, label, dist, custom: false, note: m.note, amortized: m.amortized, expectedKey: m.expectedKey, expectedShape: m.expectedShape, spaceKey: m.spaceKey });

export function buildRun(form, byId) {
  const { sizes, bad } = parseSizes(form.sizes);
  if (bad.length) throw new Error("Can't read “" + bad[0] + "” as a size. Use numbers like 1000, 2k, 1e4 or 2^10.");
  if (sizes.length < 2) throw new Error("Enter at least 2 sizes. 5 or more gives a verdict you can rely on.");
  if (sizes.length > MAX_SIZES) throw new Error("That's " + sizes.length + " sizes; " + MAX_SIZES + " is the most this can plot.");
  if (sizes[sizes.length - 1] > MAX_SIZE) throw new Error("n = " + fmtInt(sizes[sizes.length - 1]) + " is too big for a browser tab. Stay at or below " + fmtInt(MAX_SIZE) + ".");
  const common = { sizes, trials: form.trials, seed: form.seed };
  let series, tasks, share, dist = "random";

  if (form.mode === "custom") {
    const gen = form.gen.trim(), src = form.src.trim();
    if (!src) throw new Error("Paste a function to measure first.");
    if (!gen) throw new Error("The input maker is empty. Pick one from the list.");
    const name = functionName(src), label = name ? name + "()" : "Your function";
    series = [{ key: "A", slot: 0, id: "", label, dist, custom: true, expectedKey: form.expectedKey || "", spaceKey: "", amortized: false }];
    tasks = [{ custom: true, genSrc: gen, runSrc: src, key: "A", label }];
    share = { mode: "custom", tasks, expectedKey: form.expectedKey || "", dist, ...common };
  } else {
    const ids = form.mode === "library" ? [form.algoId] : form.contenders.slice(0, MAX_SERIES), metas = ids.map((id) => byId[id]);
    if (metas.some((m) => !m)) throw new Error("Pick an algorithm first.");
    const options = shapeOptions(metas, form.mode === "library"); dist = options.includes(form.dist) ? form.dist : options[0] || "random";
    if (dist === "all") series = shapesOf(metas[0]).map((s, i) => describe(metas[0], i, s, SHAPE_LABEL[s]));
    else series = metas.map((m, i) => {
      const copies = ids.slice(0, i).filter((x) => x === m.id).length;
      // a contender that does not know this shape falls back to its own first one
      return describe(m, i, shapesOf(m).includes(dist) ? dist : shapesOf(m)[0] || "random", m.name + (copies ? " (" + (copies + 1) + ")" : ""));
    });
    tasks = series.map((s) => ({ algoId: s.id, key: s.key, dist: s.dist, label: s.label }));
    share = { mode: form.mode, tasks: ids.map((id) => ({ algoId: id })), dist, ...common };
  }
  const title = form.mode === "custom" ? series[0].label : dist === "all" ? byId[form.algoId].name + ", every input shape" : series.map((s) => s.label).join(" vs ") + (dist !== "random" ? " (" + SHAPE_LABEL[dist].toLowerCase() + ")" : "");
  return { engine: { tasks, dist, ...common }, series, share, title, mode: form.mode, dist };
}

// The textbook class for a series under the metric being shown, or null.
export function expectationFor(s, metric) {
  if (s.custom) return metric !== "space" && s.expectedKey ? { key: s.expectedKey, label: LABELS[s.expectedKey] } : null;
  if (!s.id) return null;
  return metric === "space" ? expectedSpaceFor(s, s.dist) : expectedFor(s, s.dist);
}
