// Theme handling. Three themes are defined in styles.css under [data-theme=...] selectors; this
// module just toggles the attribute on <html> and reports the resolved choice. The chart reads CSS
// variables on every draw, so switching theme re-colors the canvas for free.

export const THEMES = ["dark", "light", "contrast"];
export const THEME_LABELS = { dark: "Dark", light: "Light", contrast: "High contrast" };

export function applyTheme(name) {
  const t = THEMES.includes(name) ? name : "dark";
  document.documentElement.setAttribute("data-theme", t);
  return t;
}

// Pick the initial theme: a saved preference wins; otherwise honor the OS color scheme; else dark.
export function initialTheme(prefs) {
  if (prefs && THEMES.includes(prefs.theme)) return prefs.theme;
  try { if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) return "light"; } catch { /* ignore */ }
  return "dark";
}
