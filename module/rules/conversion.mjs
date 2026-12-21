/**
 * Hardware Conversion Rules for 'Mech-Scale Combat (MechWarrior: Destiny,
 * pp. 79–82): turn Total Warfare stats into Destiny-scale Hardware.
 *
 * No Foundry dependency, so it can be tested with plain Node.
 *
 * Damage, Heat and Max damage follow the book's formulas (TW damage ÷ 3
 * rounded up, TW heat ÷ 5 rounded to nearest). The range profile of each
 * weapon is estimated from its TW ranges, and the base damage of cluster
 * missile launchers comes from their rack size; both are a starting point
 * the gamemaster can edit on the Weapon Group.
 */

/** Round to the nearest whole number, halves up. */
export const roundNearest = (x) => Math.floor(x + 0.5);

/** Movement from TW Walking/Cruising/Safe Thrust MP. */
export function destinyMovement(walkMP) {
  const mp = Math.max(0, Math.floor(walkMP));
  if (mp >= 10) return 5;
  return [0, 1, 1, 1, 2, 3, 3, 4, 4, 4][mp];
}

/** Heat Dissipation: heat the sinks dissipate per turn ÷ 5, to the nearest whole number. */
export function destinyHeatDissipation(twDissipation) {
  return roundNearest(Math.max(0, twDissipation) / 5);
}

/** Armor or Structure of one section: TW value ÷ 3, to the nearest whole number, minimum 1. */
export function destinyPoints(twValue, { roundUp = false } = {}) {
  const v = Math.max(0, twValue) / 3;
  return Math.max(1, roundUp ? Math.ceil(v) : roundNearest(v));
}

/** Weight class of a 'Mech by tonnage. */
export function mechWeightClass(tons) {
  if (tons < 40) return "light";
  if (tons < 60) return "medium";
  if (tons < 80) return "heavy";
  return "assault";
}

/** Hardware Points of a 'Mech by weight class (Hardware Costs, p. 76). */
export const MECH_HARDWARE_POINTS = { light: 1, medium: 2, heavy: 3, assault: 4 };

/**
 * Range profile ('Mech-Scale range modifiers) estimated from TW ranges.
 * @param {number} minRange TW minimum range (0 if none)
 * @param {number} longRange last hex of TW long range
 * @returns {{pointblank:number|null, short:number|null, medium:number|null, long:number|null}}
 *   0 is "OK", null is "can't reach".
 */
export function rangeProfile(minRange, longRange) {
  const L = Math.max(0, longRange);
  return {
    pointblank: minRange > 0 ? -2 : 0,
    short: 0,
    medium: L <= 6 ? null : (L <= 18 ? -2 : 0),
    long: L <= 12 ? null : (L <= 18 ? -4 : -2)
  };
}

/** Worst value of each range band (what a mixed Weapon Group gets). */
export function worstProfile(profiles) {
  const out = { pointblank: 0, short: 0, medium: 0, long: 0 };
  for (const p of profiles) {
    for (const band of Object.keys(out)) {
      if (out[band] === null) continue;
      if (p[band] === null || p[band] === undefined) out[band] = null;
      else out[band] = Math.min(out[band], p[band]);
    }
  }
  return out;
}

const profileKey = (p) => ["pointblank", "short", "medium", "long"].map((b) => p[b] ?? "x").join("/");

/** Base damage of the cluster launchers in the book's 3025 table, by rack size. */
const SRM_BASE = { 2: 1, 4: 1, 6: 2 };
const LRM_BASE = { 5: 1, 10: 1, 15: 2, 20: 4 };

/**
 * Classify a TW weapon (from the equipment catalog) for conversion.
 * @param {object} eq catalog entry ({name, flags, weapon: {damage, heat, ranges, minRange, rackSize, ammoType}})
 * @returns {object} weapon stats used by the converter
 */
export function describeWeapon(eq, { location = "", rear = false } = {}) {
  const w = eq.weapon ?? {};
  const flags = eq.flags ?? [];
  const name = eq.name ?? eq.id ?? "?";
  const ammoType = String(w.ammoType ?? "NA");
  const rack = Number(w.rackSize) || 0;
  const ranges = Array.isArray(w.ranges) ? w.ranges : [0, 0, 0, 0];
  const minRange = Number(w.minRange) || 0;
  const longRange = Number(ranges[2]) || Number(ranges[1]) || Number(ranges[0]) || 0;
  let damage = typeof w.damage === "number" ? w.damage : 0;
  let heat = Number(w.heat) || 0;
  let type = "E";
  if (flags.includes("F_BALLISTIC") || /AC|GAUSS|MG|RIFLE/.test(ammoType)) type = "B";
  if (flags.includes("F_MISSILE") || /SRM|LRM|MRM|ATM|MML|ROCKET|STREAK|THUNDERBOLT|NARC/.test(ammoType)) type = "M";
  if (flags.includes("F_ENERGY") || flags.includes("F_LASER") || flags.includes("F_PPC") || flags.includes("F_FLAMER")) type = "E";

  // Missiles: catalog damage is per missile (SRM 2, LRM 1) or "variable".
  const isSrm = /SRM/.test(ammoType) && !/STREAK/.test(ammoType);
  const isLrm = /LRM/.test(ammoType) && !/STREAK/.test(ammoType);
  const isStreak = /STREAK/.test(ammoType);
  const missileLike = type === "M" && rack > 0;
  if (missileLike) {
    const perMissile = damage > 0 ? damage : (/SRM|STREAK/.test(ammoType) ? 2 : 1);
    damage = perMissile * rack;
  }
  // Ultra and rotary autocannons fire several shots a turn.
  const shots = /AC_ULTRA/.test(ammoType) ? 2 : (/AC_ROTARY/.test(ammoType) ? 6 : 1);
  const isFlamer = flags.includes("F_FLAMER") || /flamer/i.test(name);

  const out = {
    name, location, rear, type,
    twDamage: damage,
    twHeat: heat * shots,
    twMaxDamage: damage * shots,
    minRange, longRange, rack,
    ranges: [Number(ranges[0]) || 0, Number(ranges[1]) || 0, Number(ranges[2]) || 0],
    profile: rangeProfile(minRange, longRange),
    cluster: false,
    flamer: isFlamer
  };

  if ((isSrm || isLrm || /MRM|ATM|MML|ROCKET/.test(ammoType)) && missileLike && !isStreak) {
    // Cluster launcher: base damage + one Missile die, up to Max damage.
    const max = Math.max(1, Math.ceil(damage / 3));
    let base = isSrm ? SRM_BASE[rack] : (isLrm ? LRM_BASE[rack] : undefined);
    if (base === undefined) base = Math.max(1, Math.floor(max / 2));
    out.cluster = true;
    out.base = Math.min(base, max);
    out.max = max;
    out.missiles = 1;
  } else if (shots > 1) {
    // Ultra/Rotary: one shot is base damage, the extra shots are Missile dice.
    const base = Math.max(1, Math.ceil(damage / 3));
    const max = Math.max(base, Math.ceil((damage * shots) / 3));
    out.cluster = true;
    out.base = base;
    out.max = max;
    out.missiles = Math.max(1, Math.ceil((max - base) / 3));
  } else {
    out.base = Math.max(1, Math.ceil(damage / 3));
    out.max = null;
    out.missiles = 0;
  }
  return out;
}

/**
 * Damage and Heat of a Weapon Group or Primary Weapon (p. 81).
 * @param {object[]} weapons from describeWeapon
 */
export function groupStats(weapons) {
  if (!weapons.length) return { damage: 0, missiles: 0, maxDamage: null, heat: 0, targetHeat: 0 };
  const heat = roundNearest(weapons.reduce((s, w) => s + w.twHeat, 0) / 5);
  if (weapons.length === 1) {
    const w = weapons[0];
    return {
      damage: w.base,
      missiles: w.missiles,
      maxDamage: w.cluster ? w.max : null,
      heat,
      targetHeat: 0
    };
  }
  const plain = weapons.filter((w) => !w.cluster);
  const cluster = weapons.filter((w) => w.cluster);
  const plainDamage = plain.length ? Math.ceil(plain.reduce((s, w) => s + w.twDamage, 0) / 3) : 0;
  if (!cluster.length) return { damage: plainDamage, missiles: 0, maxDamage: null, heat, targetHeat: 0 };
  const base = plainDamage + cluster.reduce((s, w) => s + w.base, 0);
  const missiles = cluster.reduce((s, w) => s + w.missiles, 0);
  const maxDamage = base + cluster.reduce((s, w) => s + (w.max - w.base), 0);
  return { damage: base, missiles, maxDamage, heat, targetHeat: 0 };
}

/**
 * Split a unit's weapons into a Primary Weapon and up to five Weapon Groups:
 * the hardest-hitting weapon (or an identical pair) is the Primary Weapon,
 * the rest is grouped by range profile, merging the closest profiles when
 * there are more than five.
 * @param {object[]} weapons from describeWeapon
 * @returns {{primary: object[], groups: object[][]}}
 */
export function assignWeaponGroups(weapons, { maxGroups = 5 } = {}) {
  const list = [...weapons];
  if (!list.length) return { primary: [], groups: [] };
  // Cluster weapons rarely land every missile, so they count for less.
  const score = (w) => w.twMaxDamage * (w.cluster && w.missiles ? 0.6 : 1);
  const byDamage = [...list].sort((a, b) => score(b) - score(a));
  const top = byDamage[0];
  const twins = list.filter((w) => w.name === top.name);
  const primary = twins.length === 2 ? twins : [top];
  const rest = list.filter((w) => !primary.includes(w));

  const buckets = new Map();
  for (const w of rest) {
    const key = `${profileKey(w.profile)}|${w.flamer ? "F" : ""}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(w);
  }
  let groups = [...buckets.values()].sort((a, b) => b.length - a.length);
  const distance = (x, y) => {
    const px = worstProfile(x.map((w) => w.profile));
    const py = worstProfile(y.map((w) => w.profile));
    let d = 0;
    for (const band of ["pointblank", "short", "medium", "long"]) {
      const a = px[band] === null ? -8 : px[band];
      const b = py[band] === null ? -8 : py[band];
      d += Math.abs(a - b);
    }
    return d;
  };
  while (groups.length > maxGroups) {
    // Merge the smallest group into the most similar other group.
    const small = groups.pop();
    let best = 0;
    let bestD = Infinity;
    groups.forEach((g, i) => {
      const d = distance(g, small);
      if (d < bestD) { bestD = d; best = i; }
    });
    groups[best] = [...groups[best], ...small];
    groups.sort((a, b) => b.length - a.length);
  }
  return { primary, groups };
}

/** Name of a Weapon Group from its weapons: "2× Medium Laser, SRM 4". */
export function groupName(weapons) {
  const counts = new Map();
  for (const w of weapons) counts.set(w.name, (counts.get(w.name) ?? 0) + 1);
  return [...counts.entries()].map(([n, c]) => (c > 1 ? `${c}× ${n}` : n)).join(", ");
}

/** Destiny 'Mech location for a TW location code. */
export const MECH_LOCATION_MAP = {
  hd: "head", ct: "torso", lt: "torso", rt: "torso",
  la: "leftArm", ra: "rightArm",
  ll: "leftLeg", rl: "rightLeg", cl: "torso",
  fll: "leftArm", frl: "rightArm", rll: "leftLeg", rrl: "rightLeg"
};

/** TW sections that give Armor/Structure to each Destiny 'Mech location (p. 80: side torsos and rear are ignored). */
const MECH_SECTION_SOURCE = {
  biped: { head: "hd", torso: "ct", rightArm: "ra", leftArm: "la", rightLeg: "rl", leftLeg: "ll" },
  quad: { head: "hd", torso: "ct", rightArm: "frl", leftArm: "fll", rightLeg: "rrl", leftLeg: "rll" }
};

/**
 * Convert a parsed .mtf unit into Destiny Hardware data.
 * @param {object} unit from parseMtf
 * @param {object} db EquipmentDatabase
 * @returns {{system: object, groups: object[], warnings: string[]}}
 */
export function convertMech(unit, db) {
  const warnings = [];
  const config = ["quad", "quadvee"].includes(unit.config) ? "quad" : "biped";
  const weightClass = mechWeightClass(unit.mass);
  const sources = MECH_SECTION_SOURCE[config];

  const locations = Object.entries(sources).map(([key, tw]) => {
    const armor = destinyPoints(unit.armor?.[tw]?.front ?? 0);
    const structure = destinyPoints(unit.structurePoints?.[tw] ?? 0);
    return { key, armor, structure };
  });

  // Weapons, one entry per mount.
  const weapons = [];
  for (const m of unit.mounts ?? []) {
    if (m.type !== "weapon") continue;
    const eq = db.equipment?.[m.equipId] ?? db.find(m.rawName ?? m.name);
    if (!eq?.weapon) continue;
    weapons.push(describeWeapon(eq, { location: m.location, rear: m.rear }));
  }
  const { primary, groups } = assignWeaponGroups(weapons);
  const toGroup = (list, isPrimary) => {
    const stats = groupStats(list);
    const flamerOnly = list.length && list.every((w) => w.flamer);
    return {
      name: groupName(list),
      primary: isPrimary,
      damage: stats.damage,
      missiles: stats.missiles,
      maxDamage: stats.maxDamage,
      heat: stats.heat,
      targetHeat: 0,
      types: [...new Set(list.map((w) => w.type))].sort().join(""),
      locations: [...new Set(list.map((w) => MECH_LOCATION_MAP[w.location] ?? "torso"))],
      ranges: worstProfile(list.map((w) => w.profile)),
      notes: flamerOnly ? "H" : "",
      tw: list.map((w) => ({ name: w.name, location: w.location, rear: w.rear }))
    };
  };
  const weaponGroups = [];
  if (primary.length) weaponGroups.push(toGroup(primary, true));
  for (const g of groups) weaponGroups.push(toGroup(g, false));

  // Equipment: ammo locations, jump jets and other notable items.
  const ammo = new Set();
  const ammoNames = new Set();
  const equipment = new Set();
  for (const m of unit.mounts ?? []) {
    if (m.type === "ammo") {
      ammo.add(MECH_LOCATION_MAP[m.location] ?? "torso");
      ammoNames.add(m.name.replace(/\s*Ammo.*$/i, "").trim() || m.name);
    } else if (m.type !== "weapon") {
      const eq = db.equipment?.[m.equipId];
      const flags = eq?.flags ?? [];
      if (flags.includes("F_HEAT_SINK") || flags.includes("F_DOUBLE_HEAT_SINK") || flags.includes("F_JUMP_JET")) continue;
      if (/heat sink|jump jet/i.test(m.name)) continue;
      equipment.add(m.name);
    }
  }
  const equipmentLines = [];
  if (unit.jump > 0) equipmentLines.push("Jump Jets");
  for (const a of ammoNames) equipmentLines.push(`Ammo: ${a}`);
  for (const e of equipment) equipmentLines.push(e);

  const name = [unit.chassis, unit.model].filter(Boolean).join(" ");
  const system = {
    hwType: "mech",
    model: unit.model ?? "",
    weightClass,
    tonnage: unit.mass,
    hardwarePoints: MECH_HARDWARE_POINTS[weightClass],
    movement: destinyMovement(unit.walk),
    jumpJets: unit.jump > 0,
    heatDissipation: destinyHeatDissipation(unit.heatSinks?.dissipation ?? 10),
    equipment: equipmentLines.join(", "),
    ammo: [...ammo],
    locations,
    tw: twRecord(unit, weapons)
  };
  if (!weapons.length) warnings.push("No weapons recognised.");
  return { name, system, groups: weaponGroups, warnings };
}

/** TW stats kept on the Hardware for Tabletop play. */
export function twRecord(unit, weapons) {
  const config = unit.config ?? "biped";
  const sections = Object.keys(unit.structurePoints ?? {});
  return {
    config,
    walk: unit.walk ?? 0,
    run: unit.runMP ?? Math.ceil((unit.walk ?? 0) * 1.5),
    jump: unit.jump ?? 0,
    heatSinks: unit.heatSinks?.count ?? 10,
    dissipation: unit.heatSinks?.dissipation ?? 10,
    heat: 0,
    sections: sections.map((key) => ({
      key,
      armor: unit.armor?.[key]?.front ?? 0,
      armorMax: unit.armor?.[key]?.front ?? 0,
      rear: ["ct", "lt", "rt"].includes(key) ? (unit.armor?.[key]?.rear ?? 0) : null,
      rearMax: ["ct", "lt", "rt"].includes(key) ? (unit.armor?.[key]?.rear ?? 0) : null,
      structure: unit.structurePoints[key],
      structureMax: unit.structurePoints[key]
    })),
    weapons: weapons.map((w) => ({
      name: w.name,
      location: w.location,
      rear: w.rear,
      type: w.type,
      damage: w.twDamage,
      heat: w.twHeat,
      minRange: w.minRange,
      rack: w.cluster ? w.rack : 0,
      shots: w.twMaxDamage && w.twDamage ? Math.round(w.twMaxDamage / w.twDamage) : 1,
      short: w.ranges[0],
      medium: w.ranges[1],
      long: w.ranges[2]
    }))
  };
}
