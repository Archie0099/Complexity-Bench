import { arrays } from "./arrays.js";
import { searching } from "./searching.js";
import { hashing } from "./hashing.js";
import { sorting } from "./sorting.js";
import { recursion } from "./recursion.js";
import { matrices } from "./matrices.js";
import { graphs } from "./graphs.js";
import { strings } from "./strings.js";
import { amortized } from "./amortized.js";
import { trees } from "./trees.js";
import { numbers } from "./numbers.js";

// The category order defines the catalogue order; ids within each category are concatenated
// automatically, so there is no hand-maintained order list that can drift out of sync with
// the algorithm definitions (a real maintenance hazard in v1).
const CATEGORIES = [arrays, searching, hashing, sorting, trees, recursion, matrices, graphs, strings, numbers, amortized];

export const ALGOS = Object.freeze(Object.assign({}, ...CATEGORIES));
export const ORDER = CATEGORIES.flatMap((c) => Object.keys(c));
