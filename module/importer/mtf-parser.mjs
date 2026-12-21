/**
 * Parser for MegaMek .mtf ('Mech) files.
 *
 * Pure JavaScript with no Foundry dependencies, so it can be tested with Node.
 * It turns the text of an .mtf file into a plain "unit" object; mech-builder.mjs
 * then turns that object into Foundry Actor and Item data.
 *
 * Format reference: MegaMek's MtfFile.java and MekBay's mtf-parser.ts (GPL-3.0).
 */

import { EquipmentDatabase } from "./equipment-db.mjs";

/** Location codes used by the system, with the names .mtf files use. */
export const MTF_LOCATIONS = {
  "Head": "hd",
  "Center Torso": "ct",
  "Left Torso": "lt",
  "Right Torso": "rt",
  "Left Arm": "la",
  "Right Arm": "ra",
  "Left Leg": "ll",
  "Right Leg": "rl",
  "Center Leg": "cl",
  "Front Left Leg": "fll",
  "Front Right Leg": "frl",
  "Rear Left Leg": "rll",
  "Rear Right Leg": "rrl"
};

/** Armor line prefixes in .mtf files. */
const ARMOR_KEYS = {
  "HD": ["hd", "front"], "CT": ["ct", "front"], "LT": ["lt", "front"], "RT": ["rt", "front"],
  "LA": ["la", "front"], "RA": ["ra", "front"], "LL": ["ll", "front"], "RL": ["rl", "front"],
  "CL": ["cl", "front"],
  "FLL": ["fll", "front"], "FRL": ["frl", "front"], "RLL": ["rll", "front"], "RRL": ["rrl", "front"],
  "RTC": ["ct", "rear"], "RTL": ["lt", "rear"], "RTR": ["rt", "rear"]
};

/** Locations each chassis configuration has, in record-sheet order. */
export const CONFIG_LOCATIONS = {
  biped: ["hd", "ct", "lt", "rt", "la", "ra", "ll", "rl"],
  lam: ["hd", "ct", "lt", "rt", "la", "ra", "ll", "rl"],
  tripod: ["hd", "ct", "lt", "rt", "la", "ra", "ll", "rl", "cl"],
  quad: ["hd", "ct", "lt", "rt", "fll", "frl", "rll", "rrl"],
  quadvee: ["hd", "ct", "lt", "rt", "fll", "frl", "rll", "rrl"]
};

/** Internal structure by tonnage: [head, center torso, side torso, arm, leg]. */
const INTERNAL_STRUCTURE = {
  10: [3, 4, 3, 1, 2], 15: [3, 5, 4, 2, 3], 20: [3, 6, 5, 3, 4], 25: [3, 8, 6, 4, 6],
  30: [3, 10, 7, 5, 7], 35: [3, 11, 8, 6, 8], 40: [3, 12, 10, 6, 10], 45: [3, 14, 11, 7, 11],
  50: [3, 16, 12, 8, 12], 55: [3, 18, 13, 9, 13], 60: [3, 20, 14, 10, 14], 65: [3, 21, 15, 10, 15],
  70: [3, 22, 15, 11, 15], 75: [3, 23, 16, 12, 16], 80: [3, 25, 17, 13, 17], 85: [3, 27, 18, 14, 18],
  90: [3, 29, 19, 15, 19], 95: [3, 30, 20, 16, 20], 100: [3, 31, 21, 17, 21],
  105: [4, 32, 22, 17, 22], 110: [4, 33, 23, 18, 23], 115: [4, 35, 24, 19, 24], 120: [4, 36, 25, 20, 25],
  125: [4, 38, 26, 21, 26], 130: [4, 39, 27, 21, 27], 135: [4, 41, 28, 22, 28], 140: [4, 42, 29, 23, 29],
  145: [4, 44, 31, 24, 31], 150: [4, 45, 32, 25, 32], 155: [4, 47, 33, 26, 33], 160: [4, 48, 34, 26, 34],
  165: [4, 50, 35, 27, 35], 170: [4, 51, 36, 28, 36], 175: [4, 53, 37, 29, 37], 180: [4, 54, 38, 30, 38],
  185: [4, 56, 39, 31, 39], 190: [4, 57, 40, 31, 40], 195: [4, 59, 41, 32, 41], 200: [4, 60, 42, 33, 42]
};

/** Locations an item can be split across (damage transfer neighbours). */
const SPLIT_NEIGHBOURS = {
  ct: ["lt", "rt", "cl"], lt: ["ct", "la", "ll", "fll", "rll"], rt: ["ct", "ra", "rl", "frl", "rrl"],
  la: ["lt"], ra: ["rt"], ll: ["lt"], rl: ["rt"], cl: ["ct"],
  fll: ["lt"], rll: ["lt"], frl: ["rt"], rrl: ["rt"]
};

/** Critical slot names that are part of the 'Mech itself, not equipment. */
const SYSTEM_SLOTS = {
  "Life Support": "lifeSupport", "Sensors": "sensors", "Cockpit": "cockpit",
  "Gyro": "gyro", "Shoulder": "shoulder", "Upper Arm Actuator": "upperArm",
  "Lower Arm Actuator": "lowerArm", "Hand Actuator": "hand", "Hip": "hip",
  "Upper Leg Actuator": "upperLeg", "Lower Leg Actuator": "lowerLeg", "Foot Actuator": "foot",
  "Landing Gear": "landingGear", "Avionics": "avionics", "Conversion Gear": "conversionGear"
};

/** Slot names that only mark structure or armor type (they cannot be "hit"). */
const FILLER_PATTERN = /^(IS |Clan )?(Endo[- ]Steel|Endo-Composite|Ferro[- ]Fibrous|Light Ferro-Fibrous|Heavy Ferro-Fibrous|Stealth|Reactive|Reflective|Ferro-Lamellor|Composite|Reinforced|Hardened|Impact-Resistant|Anti-Penetrative Ablation|Heat-Dissipating|Ballistic-Reinforced|Primitive|Industrial|Commercial)(\s*Armor)?(\s*\((IS|Clan|Inner Sphere)\))?$/i;

/**
 * Split an .mtf slot name into the equipment name and mount modifiers.
 * Examples: "Medium Laser (R)", "ER PPC (omnipod)", "Clan Ammo LRM-20 (armored)".
 */
export function parseSlotName(raw) {
  // Superheavy 'Mechs put two items in one slot: "IS Gauss Ammo|IS Gauss Ammo".
  let name = raw.split("|")[0].trim();
  // Artillery and some weapons carry an index: "ISThumper#1".
  name = name.replace(/#\d+$/, "");
  const mods = { rear: false, omnipod: false, armored: false, turret: false, size: null };
  const sizeFirst = name.match(/:SIZE:([\d.]+)/i);
  if (sizeFirst) {
    mods.size = Number(sizeFirst[1]);
    name = (name.slice(0, sizeFirst.index) + name.slice(sizeFirst.index + sizeFirst[0].length)).trim();
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [suffix, key] of [["(R)", "rear"], ["(omnipod)", "omnipod"], ["(armored)", "armored"], ["(T)", "turret"]]) {
      if (name.toLowerCase().endsWith(suffix.toLowerCase())) {
        mods[key] = true;
        name = name.slice(0, -suffix.length).trim();
        changed = true;
      }
    }
  }
  name = name.replace(/:OMNI$/i, "").trim();
  return { name, ...mods };
}

function parseHeatSinks(text) {
  const m = text.match(/^(\d+)\s*(.*)$/);
  const count = m ? Number(m[1]) : 10;
  const typeText = (m ? m[2] : text).trim();
  let type = "single";
  if (/laser/i.test(typeText)) type = "laser";
  else if (/compact/i.test(typeText)) type = "compact";
  else if (/double/i.test(typeText)) type = /clan/i.test(typeText) ? "clanDouble" : "double";
  const perSink = ["double", "clanDouble", "laser"].includes(type) ? 2 : 1;
  return { count, type, typeText: typeText || "Single", dissipation: count * perSink };
}

function parseEngine(text) {
  const m = text.match(/^(\d+)\s*(.*)$/);
  const rating = m ? Number(m[1]) : 0;
  const typeText = (m ? m[2] : text).trim();
  let type = "fusion";
  if (/xxl/i.test(typeText)) type = "xxl";
  else if (/xl/i.test(typeText)) type = "xl";
  else if (/light/i.test(typeText)) type = "light";
  else if (/compact/i.test(typeText)) type = "compact";
  else if (/ice|internal combustion/i.test(typeText)) type = "ice";
  else if (/fuel cell/i.test(typeText)) type = "fuelCell";
  else if (/fission/i.test(typeText)) type = "fission";
  return { rating, type, typeText, clan: /clan/i.test(typeText) };
}

function normalizeConfig(text) {
  const t = text.toLowerCase();
  if (t.includes("quadvee")) return "quadvee";
  if (t.includes("quad")) return "quad";
  if (t.includes("tripod")) return "tripod";
  if (t.includes("lam")) return "lam";
  return "biped";
}

/** Internal structure points for each location. */
export function internalStructure(mass, config, structureText = "") {
  const tons = Math.min(200, Math.max(10, Math.round(mass / 5) * 5));
  const [hd, ct, st, arm, leg] = INTERNAL_STRUCTURE[tons];
  const base = { hd, ct, lt: st, rt: st, la: arm, ra: arm, ll: leg, rl: leg, cl: leg,
    fll: leg, frl: leg, rll: leg, rrl: leg };
  let factor = 1;
  if (/reinforced/i.test(structureText)) factor = 2;
  else if (/composite/i.test(structureText) && !/endo/i.test(structureText)) factor = 0.5;
  const out = {};
  for (const loc of CONFIG_LOCATIONS[config]) out[loc] = Math.ceil(base[loc] * factor);
  return out;
}

/**
 * Parse the text of an .mtf file.
 * @param {string} text           Contents of the file.
 * @param {EquipmentDatabase} db  Equipment catalog used to recognise slot contents.
 * @returns {{unit: object, warnings: string[]}}
 */
export function parseMtf(text, db) {
  const warnings = [];
  const unit = {
    chassis: "", model: "", clanName: "", config: "biped", omni: false, techBase: "Inner Sphere",
    era: null, rulesLevel: null, role: "", source: "", mulId: null, mass: 0,
    engine: { rating: 0, type: "fusion", typeText: "" },
    structure: "", armorType: "", myomer: "", gyro: "Standard Gyro", cockpit: "Standard Cockpit",
    heatSinks: { count: 10, type: "single", typeText: "Single", dissipation: 10 },
    baseChassisHeatSinks: null, walk: 0, jump: 0,
    armor: {}, locations: {}, quirks: [], weaponQuirks: [], weaponList: [],
    fluff: {}
  };
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let currentLoc = null;
  let weaponsLeft = 0;

  const FLUFF = ["overview", "capabilities", "deployment", "history", "notes"];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      if (!line) currentLoc = null;
      continue;
    }

    // Critical slot lists ("Left Arm:" followed by up to 12 slots).
    if (currentLoc) {
      unit.locations[currentLoc].push(line);
      continue;
    }
    if (weaponsLeft > 0) {
      unit.weaponList.push(line);
      weaponsLeft--;
      continue;
    }
    const locHeader = line.match(/^([A-Za-z ]+):$/);
    if (locHeader && MTF_LOCATIONS[locHeader[1]]) {
      currentLoc = MTF_LOCATIONS[locHeader[1]];
      unit.locations[currentLoc] = [];
      continue;
    }

    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    const lower = key.toLowerCase();

    const armorMatch = key.match(/^([A-Z]+) armor$/);
    if (armorMatch && ARMOR_KEYS[armorMatch[1]]) {
      const [loc, face] = ARMOR_KEYS[armorMatch[1]];
      const num = Number(value.split(":").pop());
      unit.armor[loc] ??= { front: 0, rear: 0 };
      unit.armor[loc][face] = Number.isFinite(num) ? num : 0;
      continue;
    }

    switch (lower) {
      case "chassis": unit.chassis = value; break;
      case "model": unit.model = value; break;
      case "clanname": unit.clanName = value; break;
      case "config":
        unit.config = normalizeConfig(value);
        unit.omni = /omni/i.test(value);
        break;
      case "techbase": unit.techBase = value; break;
      case "era": unit.era = Number(value) || null; break;
      case "rules level": unit.rulesLevel = Number(value) || null; break;
      case "role": unit.role = value; break;
      case "source": unit.source = value; break;
      case "mul id": unit.mulId = Number(value) || null; break;
      case "mass": unit.mass = Number(value) || 0; break;
      case "engine": unit.engine = parseEngine(value); break;
      case "structure": unit.structure = value; break;
      case "armor": unit.armorType = value; break;
      case "myomer": unit.myomer = value; break;
      case "gyro": unit.gyro = value; break;
      case "cockpit": unit.cockpit = value; break;
      case "heat sinks": unit.heatSinks = parseHeatSinks(value); break;
      case "base chassis heat sinks": unit.baseChassisHeatSinks = Number(value) || null; break;
      case "walk mp": unit.walk = Number(value) || 0; break;
      case "jump mp": unit.jump = Number(value) || 0; break;
      case "quirk": unit.quirks.push(value); break;
      case "weaponquirk": unit.weaponQuirks.push(value); break;
      case "weapons": weaponsLeft = Number(value) || 0; break;
      default:
        if (FLUFF.includes(lower)) unit.fluff[lower] = value;
    }
  }

  if (!unit.chassis) warnings.push("No chassis name found: is this an .mtf file?");
  if (!unit.mass) warnings.push("No tonnage found.");

  unit.runMP = Math.ceil(unit.walk * 1.5);
  unit.structurePoints = internalStructure(unit.mass || 20, unit.config, unit.structure);
  unit.slots = buildSlots(unit, db, warnings);
  return { unit, warnings };
}

/**
 * Turn the raw slot names of each location into slot records and equipment mounts.
 * Consecutive slots with the same name are one mount when the equipment takes
 * that many slots (an AC/20 is 10 slots; two Medium Lasers side by side are two mounts).
 */
function buildSlots(unit, db, warnings) {
  const techBase = /clan/i.test(unit.techBase) ? "Clan" : "IS";
  const mounts = [];
  const slots = {};
  const unknown = new Set();

  for (const loc of CONFIG_LOCATIONS[unit.config]) {
    const names = unit.locations[loc] ?? [];
    slots[loc] = [];
    let open = null; // mount still collecting slots in this location

    names.forEach((raw) => {
      const slot = { name: raw, kind: "empty", system: null, mount: null, rear: false, armored: false, omnipod: false };
      slots[loc].push(slot);
      if (/^-?Empty-?$/i.test(raw) || raw === "-Empty-") { open = null; return; }

      const parsed = parseSlotName(raw);
      slot.name = parsed.name;
      slot.rear = parsed.rear;
      slot.armored = parsed.armored;
      slot.omnipod = parsed.omnipod;

      if (SYSTEM_SLOTS[parsed.name]) {
        slot.kind = "system"; slot.system = SYSTEM_SLOTS[parsed.name]; open = null; return;
      }
      if (/\bengine\b/i.test(parsed.name)) { slot.kind = "system"; slot.system = "engine"; open = null; return; }
      if (/\bgyro\b/i.test(parsed.name)) { slot.kind = "system"; slot.system = "gyro"; open = null; return; }
      if (/\bcockpit\b/i.test(parsed.name) && !db.find(parsed.name, techBase)) { slot.kind = "system"; slot.system = "cockpit"; open = null; return; }
      if (FILLER_PATTERN.test(parsed.name)) { slot.kind = "filler"; open = null; return; }

      const eq = db.find(parsed.name, techBase);
      if (!eq) {
        unknown.add(parsed.name);
        slot.kind = "equipment";
        open = null;
        return;
      }
      if (eq.type === "armor" || eq.type === "structure") { slot.kind = "filler"; open = null; return; }
      slot.kind = eq.type === "weapon" ? "weapon" : eq.type === "ammo" ? "ammo" : "equipment";
      if (eq.flags?.includes("F_HEAT_SINK") || eq.flags?.includes("F_DOUBLE_HEAT_SINK") || /heat sink/i.test(eq.name)) slot.kind = "heatSink";
      if (eq.flags?.includes("F_JUMP_JET") || /jump jet/i.test(eq.name)) slot.kind = "jumpJet";

      const needed = slotsNeeded(eq);
      // Large weapons can be split between two locations (e.g. right torso and center torso).
      const split = !open && Number.isFinite(needed)
        ? mounts.find((m) => m.equipId === eq.id && SPLIT_NEIGHBOURS[loc]?.includes(m.location)
          && m.slotCount < m.needed && !m.splitTo)
        : null;
      if (split) {
        split.splitTo = loc;
        open = split;
      }
      if (open && open.equipId === eq.id && open.rear === parsed.rear && open.slotCount < open.needed) {
        open.slotCount++;
        slot.mount = open.index;
      } else {
        open = {
          index: mounts.length, equipId: eq.id, name: eq.name, rawName: parsed.name, type: eq.type,
          location: loc, rear: parsed.rear, omnipod: parsed.omnipod, armored: parsed.armored,
          size: parsed.size, needed, slotCount: 1
        };
        mounts.push(open);
        slot.mount = open.index;
      }
      if (open.slotCount >= open.needed) open = null;
    });
  }

  if (unknown.size) warnings.push(`Unrecognised equipment: ${[...unknown].join(", ")}`);
  unit.mounts = mounts;
  return slots;
}

/**
 * How many critical slots one mount of this equipment uses on a 'Mech.
 * Equipment with "variable" slots (hatchets, MASC, TSM...) takes every
 * consecutive slot with the same name.
 */
function slotsNeeded(eq) {
  if (typeof eq.slots === "number" && eq.slots > 0) return eq.slots;
  return Infinity;
}
