// Public namespace of the analysis layer (pure statistics over measured points; no DOM).
// The controller imports from here; tests import from here.
export { fitSeries, predictAt } from "./fit.js";
export { bootstrapFit } from "./bootstrap.js";
export { diagnose } from "./diagnostics.js";
export { expectedFor, expectedSpaceFor, isClose, agreement, plainReading, forecast, perOpSeries, amortizedReading, compareSeries } from "./verdict.js";
export { MODELS, LABELS, MODEL_KEYS, ADJ, modelByKey } from "./models.js";
