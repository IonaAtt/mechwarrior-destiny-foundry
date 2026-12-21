/**
 * Condition Monitor rules (Physical and Fatigue tracks).
 * Pure functions with no Foundry dependency.
 */
import { MWD } from "../config.mjs";

/** Boxes crossed out of the first two rows by a low STR (Physical) or WIL (Fatigue). */
export function blockedBoxes(attribute) {
  const value = Number(attribute) || 1;
  if (value >= 5) return [0, 0];
  if (value === 4) return [1, 0];
  if (value === 3) return [1, 1];
  if (value === 2) return [2, 1];
  return [2, 2];
}

/** Usable boxes in each of the four rows. */
export function rowSizes(attribute, lostBoxes = 0) {
  const blocked = blockedBoxes(attribute);
  const sizes = Array.from({ length: MWD.conditionRows }, (_, i) => MWD.conditionRowSize - (blocked[i] ?? 0));
  // Permanent losses ("I'll never be the same") come off the first rows that still have boxes.
  let lost = Math.max(0, Number(lostBoxes) || 0);
  for (let i = 0; i < sizes.length && lost > 0; i++) {
    const take = Math.min(lost, Math.max(0, sizes[i] - (i === sizes.length - 1 ? 1 : 0)));
    sizes[i] -= take;
    lost -= take;
  }
  return sizes;
}

/** Number of boxes before the track is over: the four rows plus the Staggered box. */
export function trackCapacity(attribute, lostBoxes = 0) {
  return rowSizes(attribute, lostBoxes).reduce((a, b) => a + b, 0) + 1;
}

/**
 * Full state of one track.
 * @param {number} damage   boxes marked (0..capacity)
 * @param {number} attribute STR for Physical, WIL for Fatigue
 * @param {object} [options]
 * @param {boolean} [options.ignoreFirst] Pain Resistance: ignore the first wound modifier
 * @param {number} [options.lostBoxes] boxes lost permanently
 */
export function trackState(damage, attribute, { ignoreFirst = false, lostBoxes = 0 } = {}) {
  const sizes = rowSizes(attribute, lostBoxes);
  const capacity = sizes.reduce((a, b) => a + b, 0) + 1;
  let left = Math.max(0, Math.min(Number(damage) || 0, capacity));
  const rows = sizes.map((size) => {
    const filled = Math.min(size, left);
    left -= filled;
    return { size, filled, full: filled >= size };
  });
  const staggered = left >= 1;
  let completedRows = 0;
  for (const row of rows) {
    if (row.full) completedRows++;
    else break;
  }
  let modifier = staggered ? -MWD.conditionRows : (completedRows ? -completedRows : 0);
  if (ignoreFirst && modifier === -1) modifier = 0;
  const conTarget = staggered ? MWD.conCheck[MWD.conditionRows] : (completedRows ? MWD.conCheck[completedRows - 1] : null);
  return { rows, staggered, completedRows, modifier, capacity, conTarget, damage: Math.min(Number(damage) || 0, capacity) };
}

/** Wound modifier of a character: the worst modifier of each track, added together. */
export function woundModifier(physical, fatigue) {
  return (physical?.modifier ?? 0) + (fatigue?.modifier ?? 0);
}

/** Extra melee damage from STR: +1 for every 2 points of STR at 3 and above. */
export function meleeDamageBonus(str) {
  const value = Number(str) || 0;
  return value >= 3 ? Math.floor((value - 1) / 2) : 0;
}

/** Difficulty of the EDG+EDG Test to survive the n-th Physical hit after being Staggered. */
export function kiaDifficulty(hitsAfterStaggered) {
  const order = ["easy", "average", "hard"];
  return order[Math.min(Math.max(0, hitsAfterStaggered - 1), order.length - 1)];
}

/**
 * Damage that a hit leaves on a character after armor.
 * @param {object} hit {amount, type ("B","E","M",...), fatigue (bool)}
 * @param {object} armor {value, reduction:{type, amount}} or null
 * @param {number} adjust +1 Glass Jaw, -1 Toughness (applies to Condition Monitor damage only)
 * @returns {{armor:number, condition:number, track:"physical"|"fatigue"}}
 */
export function personalDamage(hit, armor, adjust = 0) {
  let amount = Math.max(0, Number(hit.amount) || 0);
  const track = hit.fatigue ? "fatigue" : "physical";
  let armorLoss = 0;
  if (!hit.fatigue && armor && armor.value > 0) {
    if (armor.reduction?.type && armor.reduction.type === hit.type) {
      amount = Math.max(0, amount - (Number(armor.reduction.amount) || 0));
    }
    armorLoss = Math.min(armor.value, amount);
    amount -= armorLoss;
  }
  const condition = amount > 0 ? Math.max(0, amount + (Number(adjust) || 0)) : 0;
  return { armor: armorLoss, condition, track };
}
