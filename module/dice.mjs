/**
 * Dice helpers. Main rolls use Foundry Roll objects (so Dice So Nice and the
 * chat log show them); small follow-up rolls (hit locations, Missile dice,
 * critical hits) use the same random generator synchronously.
 */

/** One D6 result from Foundry's random generator. */
export function d6() {
  const uniform = globalThis.CONFIG?.Dice?.randomUniform ?? Math.random;
  return Math.min(6, Math.floor(uniform() * 6) + 1);
}

/** Several D6 results. */
export function dice(n) {
  return Array.from({ length: Math.max(0, n) }, d6);
}

/** Total of "1d6" or "2d6". */
export function rollFormula(formula) {
  const n = Number(String(formula).split("d")[0]) || 1;
  return dice(n).reduce((a, b) => a + b, 0);
}

/** Roll nD6 with a Foundry Roll, returning the Roll and each die result. */
export async function rollD6(n) {
  const roll = await new Roll(`${n}d6`).evaluate();
  const results = roll.dice[0]?.results.map((r) => r.result) ?? [];
  return { roll, results };
}

export const sum = (list) => (list ?? []).reduce((a, b) => a + (Number(b) || 0), 0);

/** Signed number as text: "+3", "–2", "+0". */
export function signed(n) {
  const v = Number(n) || 0;
  return v < 0 ? `–${Math.abs(v)}` : `+${v}`;
}
