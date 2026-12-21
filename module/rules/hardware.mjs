/**
 * 'Mech-Scale rules: ranges, hit locations, missile damage, damage to
 * Armor/Structure, critical hits, heat and physical attacks.
 * Pure functions with no Foundry dependency.
 */
import { MWD } from "../config.mjs";

/* -------------------------------------------- */
/*  Ranges                                      */
/* -------------------------------------------- */

/** 'Mech-Scale range from the number of grid spaces between two units. */
export function mechRangeFromSpaces(between) {
  const n = Math.max(0, Math.floor(between));
  return MWD.mechRanges[Math.min(n, MWD.mechRanges.length - 1)];
}

/** Personal range from the number of grid spaces between two characters. */
export function personalRangeFromSpaces(between) {
  const n = Math.max(0, Math.floor(between));
  return MWD.personalRanges[Math.min(n, MWD.personalRanges.length - 1)];
}

/**
 * Modifier of a weapon at a range. Ranges are stored as numbers (0 = "OK")
 * or null (the weapon can't reach). Returns null when the attack is not possible.
 */
export function rangeModifier(ranges, range) {
  const value = ranges?.[range];
  if (value === null || value === undefined || value === "") return null;
  return Number(value) || 0;
}

/** Text for a range value: "OK", "+2", "–2" or "—". */
export function rangeLabel(value) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!n) return "OK";
  return n > 0 ? `+${n}` : `–${Math.abs(n)}`;
}

/* -------------------------------------------- */
/*  Heat                                        */
/* -------------------------------------------- */

export function heatLevel(tokens) {
  const n = Math.max(0, Math.min(Number(tokens) || 0, MWD.heatLevels.length - 1));
  return { index: n, key: MWD.heatLevels[n] };
}

/** Ranged attack modifier from heat (Yellow or worse). */
export function heatAttackModifier(tokens) {
  return (Number(tokens) || 0) >= 2 ? -1 : 0;
}

/** Movement penalty from heat (Green or worse). */
export function heatMovementPenalty(tokens) {
  return (Number(tokens) || 0) >= 1 ? 1 : 0;
}

/**
 * End-of-Narration cool down. Returns the new heat and the 2D6 rolls needed.
 * @param {object} s {heat, dissipation, engineHits, shutdown, ammoWeapons}
 * @returns {{heat:number, added:number, removed:number, autoShutdown:boolean,
 *   shutdownRoll:boolean, ammoRoll:boolean, restart:"auto"|"roll"|"no"|null}}
 */
export function coolDown(s) {
  const added = Math.max(0, Number(s.engineHits) || 0);
  let heat = Math.max(0, (Number(s.heat) || 0) + added);
  const removed = Math.min(heat, Math.max(0, Number(s.dissipation) || 0));
  heat -= removed;
  const result = { heat, added, removed, autoShutdown: false, shutdownRoll: false, ammoRoll: false, restart: null };
  if (heat >= 4 && s.ammoWeapons) result.ammoRoll = true;
  if (s.shutdown) {
    result.restart = heat <= 2 ? "auto" : heat <= 3 ? "roll" : "no";
  } else if (heat >= 5) {
    result.autoShutdown = true;
  } else if (heat >= 3) {
    result.shutdownRoll = true;
  }
  return result;
}

/* -------------------------------------------- */
/*  Movement                                    */
/* -------------------------------------------- */

/**
 * Maximum Movement of a unit right now.
 * @param {object} s {type, movement, heat, legHits, motiveHits, gyroHits, legDestroyed, shutdown, immobile}
 */
export function maxMovement(s) {
  if (s.shutdown && s.type !== "aerospace") return 0;
  if (s.immobile) return 0;
  if (s.type === "mech" && (Number(s.gyroHits) || 0) >= 2) return 0;
  let move = Number(s.movement) || 0;
  if (s.type === "mech" || s.type === "aerospace") move -= heatMovementPenalty(s.heat);
  move -= Number(s.legHits) || 0;
  move -= 2 * (Number(s.motiveHits) || 0);
  move -= Number(s.otherPenalty) || 0;
  if (s.legDestroyed) move = Math.min(move, 1);
  return Math.max(0, move);
}

/* -------------------------------------------- */
/*  Hit locations and missiles                  */
/* -------------------------------------------- */

/** Location whose hit numbers include the 2D6 result. */
export function locationForRoll(locations, roll) {
  return locations.find((l) => (l.hits ?? []).includes(roll)) ?? null;
}

/** Location hit by a kick on 1D6 (1–3 right leg, 4–6 left leg). */
export function kickLocation(d6) {
  return d6 <= 3 ? "rightLeg" : "leftLeg";
}

/** Swap a leg hit for the arm on the same side (punches, death from above). */
export function legToArm(key) {
  return { rightLeg: "rightArm", leftLeg: "leftArm" }[key] ?? key;
}

/**
 * Extra damage of the Missile dice.
 * @param {number} base   base damage of the Weapon Group
 * @param {number[]} dice one D6 result per "M"
 * @param {number|null} max Max Damage of the group
 * @returns {number[]} extra damage of each die that scores (1–3), capped by Max Damage
 */
export function missileDamage(base, dice, max) {
  const scored = dice.map((d) => (d >= 1 && d <= 3 ? d : 0));
  if (max !== null && max !== undefined && max !== "") {
    let excess = Number(base) + scored.reduce((a, b) => a + b, 0) - Number(max);
    for (let i = scored.length - 1; i >= 0 && excess > 0; i--) {
      const cut = Math.min(scored[i], excess);
      scored[i] -= cut;
      excess -= cut;
    }
  }
  return scored.filter((d) => d > 0);
}

/** Heat tokens an inferno group puts on its target: 1–3 per die, capped per launcher. */
export function infernoHeat(dice, maxPerDie = []) {
  return dice.reduce((total, d, i) => {
    const value = d >= 1 && d <= 3 ? d : 0;
    const cap = maxPerDie[i] ?? 3;
    return total + Math.min(value, cap);
  }, 0);
}

/* -------------------------------------------- */
/*  Damage to Armor and Structure               */
/* -------------------------------------------- */

/**
 * Apply damage to a unit.
 * @param {object} unit {type, vtol, locations:[{key, armor:{value}, structure:{value}, destroyed, transfer, critOn}], structure:{value} (aerospace)}
 * @param {object[]} hits [{location, amount, roll}] roll is the 2D6 hit-location result, if any
 * @returns {{unit:object, events:object[]}} a changed copy of the unit and what happened
 */
export function applyHardwareDamage(unit, hits) {
  const u = structuredClone(unit);
  const events = [];
  const byKey = Object.fromEntries(u.locations.map((l) => [l.key, l]));
  const critChecks = new Set();
  const shared = u.type === "aerospace";

  for (const hit of hits) {
    let loc = byKey[hit.location];
    let amount = Math.max(0, Number(hit.amount) || 0);
    if (!loc || !amount) continue;

    if (hit.roll && (loc.critOn ?? []).includes(hit.roll)) critChecks.add(loc.key);
    if (shared && amount >= 2) critChecks.add(loc.key);
    if (u.type === "vehicle" && !u.vtol) events.push({ type: "motiveCheck", location: loc.key });

    let guard = 0;
    while (amount > 0 && loc && guard++ < 10) {
      if (loc.destroyed) {
        const next = loc.transfer ? byKey[loc.transfer] : null;
        if (!next || next === loc) break;
        events.push({ type: "transfer", from: loc.key, to: next.key, amount });
        loc = next;
        continue;
      }
      const toArmor = Math.min(loc.armor.value, amount);
      if (toArmor) {
        loc.armor.value -= toArmor;
        amount -= toArmor;
        events.push({ type: "armor", location: loc.key, amount: toArmor });
      }
      if (!amount) break;

      const structure = shared ? u.structure : loc.structure;
      const toStructure = Math.min(structure.value, amount);
      if (toStructure) {
        structure.value -= toStructure;
        amount -= toStructure;
        events.push({ type: "structure", location: loc.key, amount: toStructure });
        critChecks.add(loc.key);
      }
      if (shared) {
        if (structure.value <= 0 && !u.destroyed) {
          u.destroyed = true;
          events.push({ type: "unitDestroyed", reason: "structure", catastrophic: true });
        }
        break;
      }
      if (structure.value <= 0 && !loc.destroyed) {
        loc.destroyed = true;
        events.push({ type: "locationDestroyed", location: loc.key });
        if (u.type === "mech") {
          if (loc.key === "head") {
            u.destroyed = true;
            events.push({ type: "unitDestroyed", reason: "head", catastrophic: true });
          } else if (loc.key === "torso") {
            u.destroyed = true;
            events.push({ type: "unitDestroyed", reason: "torso", catastrophic: false });
          } else if (loc.key.endsWith("Leg")) {
            events.push({ type: "fall", reason: "legDestroyed", location: loc.key });
          }
        } else if (u.type === "vehicle") {
          u.destroyed = true;
          events.push({ type: "unitDestroyed", reason: loc.key, catastrophic: false });
        }
      }
      if (!loc.destroyed) break;
    }
  }

  // A destroyed location has no critical slots left to check.
  for (const key of critChecks) {
    if (!byKey[key]?.destroyed || shared) events.push({ type: "critCheck", location: key });
  }
  return { unit: u, events };
}

/* -------------------------------------------- */
/*  Critical hits                               */
/* -------------------------------------------- */

/** Kind of location for the critical hit tables. */
export function critTableFor(type, key) {
  if (type === "mech") {
    if (key === "head") return null;
    if (key === "torso") return "mechTorso";
    if (key.endsWith("Arm")) return "mechArm";
    if (key.endsWith("Leg")) return "mechLeg";
    return "mechTorso";
  }
  if (type === "vehicle") {
    if (key === "front") return "vehicleFront";
    if (key === "turret") return "vehicleTurret";
    if (key === "rear") return "vehicleRear";
    if (key === "rotor") return null;
    return "vehicleSide";
  }
  if (type === "aerospace") return "aerospace";
  return null;
}

/**
 * Raw result of a critical-hit table. Returns a list of effect codes in
 * order of preference: the first one that can be applied is used.
 */
export function critOptions(table, roll) {
  switch (table) {
    case "mechTorso":
      if (roll === 1) return ["ammo", "weapon"];
      if (roll === 2) return ["weapon"];
      if (roll <= 4) return ["gyro"];
      return ["engine"];
    case "mechArm":
      return roll === 1 ? ["ammo", "weapon"] : ["weapon"];
    case "mechLeg":
      return roll === 1 ? ["ammo", "weapon"] : ["legMove"];
    case "vehicleFront":
    case "vehicleTurret":
      if (roll === 1) return ["crewHit"];
      if (roll === 2) return ["crewStunned"];
      return ["weapon"];
    case "vehicleSide":
      return ["motive"];
    case "vehicleRear":
      return roll <= 2 ? ["ammo", "moveMinus1"] : ["moveMinus1"];
    case "aerospace":
      return [{
        2: "noseWeapon", 3: "avionics", 4: "fuelTank", 5: "rightWingWeapon", 6: "rightWingWeapon",
        7: "aeroEngine", 8: "leftWingWeapon", 9: "leftWingWeapon", 10: "ammoAero", 11: "bomb", 12: "cockpit"
      }[roll]];
    default:
      return [];
  }
}

/** Dice used by each critical-hit table. */
export function critDice(table) {
  return table === "aerospace" ? "2d6" : "1d6";
}

/**
 * Resolve one critical hit, rerolling effects that can't apply.
 * @param {object} s {type, location}
 * @param {function(string):number} roll returns a result of the given formula ("1d6" or "2d6")
 * @param {object} can predicates: ammo(loc), weapon(loc), gyro(), engine()
 * @returns {{location:string, effect:string|null, rolls:number[]}}
 */
export function resolveCritical(s, roll, can) {
  let location = s.location;
  const rolls = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    const table = critTableFor(s.type, location);
    if (!table) return { location, effect: null, rolls };
    const result = roll(critDice(table));
    rolls.push(result);
    const options = critOptions(table, result);
    const effect = options.find((o) => applicable(o, location, can));
    if (effect) return { location, effect, rolls };
    // A 'Mech arm or leg that can't take the hit passes it to the torso.
    if (s.type === "mech" && location !== "torso" && (table === "mechArm" || table === "mechLeg")) location = "torso";
  }
  return { location, effect: null, rolls };
}

function applicable(effect, location, can) {
  switch (effect) {
    case "ammo":
    case "ammoAero":
      return can.ammo?.(location) ?? false;
    case "weapon":
      return can.weapon?.(location) ?? false;
    case "noseWeapon":
      return can.weapon?.("nose") ?? false;
    case "rightWingWeapon":
      return can.weapon?.("rightWing") ?? false;
    case "leftWingWeapon":
      return can.weapon?.("leftWing") ?? false;
    case "gyro":
      return can.gyro?.() ?? true;
    case "engine":
    case "aeroEngine":
      return can.engine?.() ?? true;
    case "bomb":
      return can.bomb?.() ?? false;
    default:
      return true;
  }
}

/* -------------------------------------------- */
/*  Physical attacks                            */
/* -------------------------------------------- */

/** Round to the nearest whole number (halves up). */
export function roundHalfUp(n) {
  return Math.floor(n + 0.5);
}

/**
 * Damage of a physical attack.
 * @returns {{damage:number, self:number, selfLegs:boolean}}
 */
export function physicalDamage(kind, { tonnage = 0, movement = 0, targetTonnage = 0 } = {}) {
  const t = Number(tonnage) || 0;
  const mv = Math.max(1, Number(movement) || 0);
  switch (kind) {
    case "punch":
      return { damage: roundHalfUp(t / 30), self: 0 };
    case "kick":
    case "hatchet":
      return { damage: roundHalfUp(t / 15), self: 0 };
    case "push":
      return { damage: 0, self: 0 };
    case "charge":
    case "ram":
      return { damage: roundHalfUp((t / 30) * mv), self: roundHalfUp((Number(targetTonnage) || 0) / 30) };
    case "dfa":
      return { damage: roundHalfUp((t / 30) * mv), self: roundHalfUp(t / 30), selfLegs: true };
    default:
      return { damage: 0, self: 0 };
  }
}

/** Split damage into clusters of 2 points. */
export function clusters(total, size = 2) {
  const out = [];
  let left = Math.max(0, Number(total) || 0);
  while (left > 0) {
    out.push(Math.min(size, left));
    left -= size;
  }
  return out;
}
