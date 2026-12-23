// Accessibility helpers: keyboard-navigable segmented controls and a CSS-variable reader.

// Wire a segmented control (a group of <button> with aria-pressed). Click or arrow-key to select;
// onChange(selectedButton) fires with the chosen button. Returns a setter to select by data value.
export function wireSegGroup(group, dataKey, onChange) {
  const all = () => Array.from(group.querySelectorAll("button"));     // looked up each time: some groups are rebuilt
  function select(b, fire = true) {
    if (!b) return;
    all().forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
    if (fire) onChange(b);
  }
  group.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) select(b); });
  group.addEventListener("keydown", (e) => {
    const btns = all(), idx = btns.indexOf(document.activeElement);
    if (idx < 0) return;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); const n = btns[(idx + 1) % btns.length]; n.focus(); select(n); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); const p = btns[(idx - 1 + btns.length) % btns.length]; p.focus(); select(p); }
  });
  return {
    selectByValue(v, fire = false) { select(all().find((b) => b.dataset[dataKey] === v), fire); }
  };
}

// Rebuild a segmented control's buttons from a list of {value,label} (used when an algorithm
// supplies custom input-shape options, e.g. graphs use sparse/dense instead of sorted/reversed).
export function setSegOptions(group, dataKey, options) {
  group.innerHTML = "";
  options.forEach((opt, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset[dataKey] = opt.value;
    b.textContent = opt.label;
    b.setAttribute("aria-pressed", i === 0 ? "true" : "false");
    group.appendChild(b);
  });
}

export function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name);
  return (v && v.trim()) || fallback;
}
