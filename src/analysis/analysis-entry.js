// Public namespace of the analysis layer (pure statistics over measured points; no DOM).
// The UI imports from here; tests import from here.
export { fitSeries, predictAt, evaluate, whyNoFit, confidenceBand, growthStep, growthRank, isExponential } from "./fit.js";
export { diagnose, separatingSize } from "./diagnostics.js";
export { expectedFor, expectedSpaceFor, isClose, agreement, plainReading, formulaText, forecast, perOpSeries, compareSeries, rankSeries, sameGrowth } from "./verdict.js";
export { MODELS, LABELS, MODEL_KEYS, ADJ, modelByKey, logBasis } from "./models.js";
