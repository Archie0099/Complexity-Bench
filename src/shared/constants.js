// Shared constants - the few cross-layer magic values, in one place.
// Imported by ai/* (model ids, endpoint) and ui/* (schema/app versions).

export const APP_VERSION = "3.0.0";
export const ENGINE_VERSION = "3.0.0";
export const SCHEMA_VERSION = 2;            // SavedRun schema; migrate() upgrades older records
export const SHARE_VERSION = 2;             // URL-share payload format

export const DEFAULT_SEED = 1234567;        // default reproducible seed (any 32-bit int)

// --- AI layer (the entire network surface of the app) ---
export const ANTHROPIC_ENDPOINT = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";
export const DEFAULT_MODEL = "claude-opus-4-8";   // explains the measured verdict; never decides it
export const CHEAP_MODEL = "claude-haiku-4-5";    // cheaper option, same role
export const MODEL_CHOICES = [
  { id: DEFAULT_MODEL, label: "Claude Opus 4.8 - most capable" },
  { id: CHEAP_MODEL, label: "Claude Haiku 4.5 - fast & cheap" }
];
