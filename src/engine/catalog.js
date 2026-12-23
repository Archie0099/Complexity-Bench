import { ALGOS, ORDER } from "./algorithms/index.js";

// Catalogue = lightweight metadata + the verbatim source of each algorithm (run/gen .toString()),
// captured so the UI can show exactly the code that ran. One source of truth: the same functions
// are executed by the runner, inlined into the worker by the build, and displayed here.
export function getCatalog() {
  return ORDER.map((id) => {
    const A = ALGOS[id];
    return {
      id,
      name: A.name,
      category: A.category,
      expected: A.expected,
      expectedKey: A.expectedKey,
      expectedShape: A.expectedShape == null ? null : A.expectedShape,   // the k of an n^k class, or the b of a bⁿ one
      spaceExpected: A.spaceExpected,
      spaceKey: A.spaceKey,
      mutates: !!A.mutates,
      distAware: !!A.distAware,
      amortized: !!A.amortized,
      dists: A.dists ? A.dists.slice() : null,     // custom input-shape buttons (e.g. graphs)
      sizeCap: A.sizeCap || null,
      note: A.note,
      sizes: A.sizes.slice(),
      genSrc: A.gen.toString(),
      runSrc: A.run.toString()
    };
  });
}
