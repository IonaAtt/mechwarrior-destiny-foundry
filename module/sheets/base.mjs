/**
 * Shared bits of the sheets: tabs, pips and form data that needs reshaping
 * (arrays edited as text or checkboxes).
 */

/** Tab state for templates: { main: "active", ... }. */
export function tabClasses(app, tabs, initial) {
  const current = app.tabGroups.primary ?? initial;
  app.tabGroups.primary = current;
  return Object.fromEntries(tabs.map((t) => [t, t === current ? "active" : ""]));
}

/** Pips for a {value, max} pair: filled ones first. */
export function pips(value, max) {
  return Array.from({ length: Math.max(0, max) }, (_, i) => ({ index: i, filled: i < value }));
}

/** New value after clicking pip `index` (clicking the last filled pip empties it). */
export function clickPip(current, index) {
  return current === index + 1 ? index : index + 1;
}

/** "3, 4" → [3, 4] */
export function parseNumberList(text) {
  return String(text ?? "").split(/[\s,;]+/).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 2 && n <= 12);
}
