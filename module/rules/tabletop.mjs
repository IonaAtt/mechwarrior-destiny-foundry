/**
 * Tabletop Integration (MechWarrior: Destiny pp. 175–194) and the Total
 * Warfare rules the Special Pilot Abilities refer to.
 *
 * No Foundry dependency, so it can be tested with plain Node.
 */

/* -------------------------------------------- */
/*  Importing a MechWarrior: Destiny character   */
/* -------------------------------------------- */

/** TW Gunnery Skill from Destiny Gunnery + RFL. */
export function twGunnery(total) {
  if (total >= 10) return 0;
  return { 9: 1, 8: 2, 7: 3, 6: 3, 5: 4, 4: 4, 3: 5 }[total] ?? 6;
}

/** TW Piloting/Driving Skill from Destiny Piloting + RFL. */
export function twPiloting(total) {
  if (total >= 10) return 0;
  return { 9: 1, 8: 2, 7: 3, 6: 4, 5: 5, 4: 5, 3: 6 }[total] ?? 6;
}

/** Alpha Strike Skill from Destiny Gunnery + RFL (same steps as TW Gunnery). */
export const asSkill = twGunnery;

/** Special Pilot Abilities an imported character may take, by experience level. */
export const SPA_LIMITS = {
  green: { cp: 0, max: 0 },
  regular: { cp: 2, max: 1 },
  veteran: { cp: 4, max: 2 },
  elite: { cp: 4, max: 2 }
};

/** Plot Points at the start of a TW/AS game: the character's Edge, at most 5. */
export const TW_PLOT = { max: 5, gmStart: 0 };
export function startingPlotPoints(edg) {
  return Math.min(TW_PLOT.max, Math.max(0, edg));
}

/* -------------------------------------------- */
/*  Plot Points in Total Warfare and Alpha Strike */
/* -------------------------------------------- */

/** What players can spend a Plot Point on in TW/AS games. "self" uses only work on your own unit. */
export const TW_PLOT_USES = {
  avoidAmmo: { group: "defensive", self: true },
  avoidCrit: { group: "defensive", self: true },
  avoidFall: { group: "defensive", self: true },
  avoidShutdown: { group: "defensive", self: true },
  alterTerrain: { group: "defensive" },
  takeHit: { group: "defensive", self: true },
  triggerAmmo: { group: "offensive" },
  triggerCrit: { group: "offensive" },
  triggerFall: { group: "offensive" },
  triggerShutdown: { group: "offensive" },
  glitch: { group: "offensive" },
  blowLimb: { group: "offensive" },
  boost: { group: "neutral", self: true },
  reroll: { group: "neutral" },
  pushLimit: { group: "neutral", self: true },
  initiative: { group: "neutral", cost: 2 }
};

/** What the GM can spend Plot Points on (only against the player characters). */
export const TW_GM_PLOT_USES = ["avoidAmmo", "avoidCrit", "avoidFall", "avoidShutdown", "boost", "reroll"];

/* -------------------------------------------- */
/*  Pilot damage                                */
/* -------------------------------------------- */

/** Consciousness Roll target after each point of pilot damage (6 is death). */
export const CONSCIOUSNESS = [3, 5, 7, 10, 11];

export function consciousnessTarget(hits) {
  if (hits <= 0) return null;
  if (hits >= 6) return Infinity;
  return CONSCIOUSNESS[hits - 1];
}

/** Penalty to Secondary Skill Tests in TW play: –1 per box of pilot damage. */
export const secondarySkillPenalty = (hits) => -Math.max(0, hits);

/** Physical damage pips when going back to Destiny: 3 per point of pilot damage (or Crew Stunned critical). */
export const pipsFromPilotDamage = (hits) => 3 * Math.max(0, hits);

/* -------------------------------------------- */
/*  Battle XP, Post-Battle Actions and Fame      */
/* -------------------------------------------- */

/** Battle XP earned (p. 191). */
export const BATTLE_XP = {
  survived: 1,
  lightMech: 1, mediumMech: 2, heavyMech: 3, assaultMech: 4,
  lightVehicle: 1, mediumVehicle: 1, heavyVehicle: 2, assaultVehicle: 2,
  lightFighter: 1, mediumFighter: 2, heavyFighter: 3,
  infantry: 1,
  crippled: 1,
  retreated: 1,
  objective: 1
};

/** Battle XP for unused Plot Points: 1 per 2. */
export const xpForPlotPoints = (n) => Math.floor(Math.max(0, n) / 2);

/** A kill shared by several characters: divided and rounded down, minimum 1. */
export const sharedKill = (xp, characters) => Math.max(1, Math.floor(xp / Math.max(1, characters)));

/** Post-Battle Actions with a fixed cost (p. 192). */
export const POST_BATTLE = {
  improveTW: 5,
  rearm: 1,
  repairLightMediumMech: 2, repairHeavyAssaultMech: 3,
  repairLightMediumVehicle: 1, repairHeavyAssaultVehicle: 2,
  repairLightFighter: 1, repairMediumFighter: 2, repairHeavyFighter: 3,
  buyLightMech: 4, buyMediumMech: 6, buyHeavyMech: 8, buyAssaultMech: 10,
  buyLightVehicle: 2, buyMediumVehicle: 4, buyHeavyVehicle: 6, buyAssaultVehicle: 8,
  buyLightFighter: 4, buyMediumFighter: 6, buyHeavyFighter: 8
};

/** Heal pilot damage: 1 Battle XP per 2 boxes, rounded up. */
export const healCost = (boxes) => Math.ceil(Math.max(0, boxes) / 2);

/** Rebuild a destroyed unit: its repair cost + 1. Salvage: half the repair cost, rounded up. */
export const rebuildCost = (repair) => repair + 1;
export const salvageCost = (repair) => Math.ceil(repair / 2);

/** Buy a new SPA: CP cost × 5. */
export const spaCost = (cp) => Math.max(0, cp) * 5;

/** Destiny XP cost to raise a Skill to a new rating (p. 77): 1.5 × new rating, rounded up. */
export const destinySkillXP = (newRating) => Math.ceil(newRating * 1.5);

/** Improving a Destiny character's Gunnery/Piloting with Battle XP: double the Destiny cost. */
export const improveDestinyCost = (newRating) => destinySkillXP(newRating) * 2;

/** Leftover Battle XP becomes Destiny XP: half, rounded down. */
export const destinyXPFromBattleXP = (bxp) => Math.floor(Math.max(0, bxp) / 2);

/** Fame and Fortune rewards (p. 193). "relative" entries add to a 'Mech's Fame value. */
export const FAME = {
  lightMech: 1, mediumMech: 2, heavyMech: 3, assaultMech: 4,
  vehicle: 1, fighter: 2, emplacement: 1,
  davidGoliath: 2,
  bully: -2,
  killPilot: 1,
  killEjected: -4,
  limbBlown: 1,
  stillStanding: 1,
  dfa: 2,
  improvised: 1,
  leftField: -2
};

/** Fame to Battle XP: 10 Fame for 1 Battle XP. Cheat Death needs 25 current Fame and spends it all. */
export const FAME_PER_XP = 10;
export const CHEAT_DEATH_FAME = 25;

/** Medal tiers by lifetime count (p. 194). */
export const MEDALS = {
  fame: { bronze: 25, silver: 50, gold: 100 },
  lightMech: { bronze: 5, silver: 10, gold: 20 },
  mediumMech: { bronze: 5, silver: 10, gold: 20 },
  heavyMech: { bronze: 5, silver: 10, gold: 20 },
  assaultMech: { bronze: 5, silver: 10, gold: 20 },
  headHits: { bronze: 5, silver: 10, gold: 25 },
  crits: { bronze: 25, silver: 50, gold: 100 },
  snakeEyes: { bronze: 5, silver: 10, gold: 25 },
  pilotDamage: { bronze: 5, silver: 10, gold: 25 }
};

/** Highest medal tier reached for a count, or null. */
export function medalTier(kind, count) {
  const tiers = MEDALS[kind];
  if (!tiers) return null;
  if (count >= tiers.gold) return "gold";
  if (count >= tiers.silver) return "silver";
  if (count >= tiers.bronze) return "bronze";
  return null;
}

/* -------------------------------------------- */
/*  Total Warfare dice                           */
/* -------------------------------------------- */

/** Target movement modifier by hexes moved (TW p. 108). */
export function targetMovementModifier(hexes, { jumped = false } = {}) {
  let mod = 0;
  if (hexes >= 25) mod = 6;
  else if (hexes >= 18) mod = 5;
  else if (hexes >= 10) mod = 4;
  else if (hexes >= 7) mod = 3;
  else if (hexes >= 5) mod = 2;
  else if (hexes >= 3) mod = 1;
  return mod + (jumped ? 1 : 0);
}

/** Attacker movement modifier. Jumping Jack turns the +3 for jumping into +1. */
export function attackerMovementModifier(mode, { jumpingJack = false } = {}) {
  switch (mode) {
    case "walked": return 1;
    case "ran": return 2;
    case "jumped": return jumpingJack ? 1 : 3;
    default: return 0;
  }
}

/** Range modifier (TW): Short +0, Medium +2, Long +4, Extreme +6. */
export const RANGE_MODS = { short: 0, medium: 2, long: 4, extreme: 6 };

/**
 * Range modifier with the Sniper and Range Master SPAs.
 * @param {string} band short | medium | long | extreme
 * @param {{sniper?: boolean, rangeMaster?: string}} spas rangeMaster is the band chosen
 */
export function rangeModifier(band, { sniper = false, rangeMaster = "" } = {}) {
  let use = band;
  if (rangeMaster && rangeMaster !== "short") {
    if (band === rangeMaster) use = "short";
    else if (band === "short") use = rangeMaster;
  }
  const mod = RANGE_MODS[use] ?? 0;
  return sniper ? Math.floor(mod / 2) : mod;
}

/** Minimum range modifier: +1 per hex inside the minimum range (TW p. 115). */
export function minimumRangeModifier(minRange, distance) {
  if (!minRange || distance > minRange) return 0;
  return minRange - distance + 1;
}

/** Heat to-hit modifier (TW heat scale). */
export function heatToHit(heat) {
  if (heat >= 24) return 4;
  if (heat >= 17) return 3;
  if (heat >= 13) return 2;
  if (heat >= 8) return 1;
  return 0;
}

/** Roll needed to avoid shutdown (null: no roll, Infinity: automatic). */
export function shutdownTarget(heat) {
  if (heat >= 30) return Infinity;
  if (heat >= 26) return 10;
  if (heat >= 22) return 8;
  if (heat >= 18) return 6;
  if (heat >= 14) return 4;
  return null;
}

/** Roll needed to avoid an ammo explosion from heat. */
export function ammoExplosionTarget(heat) {
  if (heat >= 28) return 8;
  if (heat >= 23) return 6;
  if (heat >= 19) return 4;
  return null;
}

/** Secondary target modifier (TW pp. 109–110); Multi-Tasker lowers it by 1. */
export function secondaryTargetModifier(arc, { multiTasker = false } = {}) {
  if (!arc || arc === "none") return 0;
  const base = arc === "front" ? 1 : 2;
  return Math.max(0, base - (multiTasker ? 1 : 0));
}

/**
 * Every to-hit modifier of a TW weapon attack.
 * @returns {{label: string, value: number}[]} label is a short key, localized by the caller
 */
export function toHitParts(o) {
  const parts = [];
  const add = (label, value) => { if (value) parts.push({ label, value }); };
  add("attackerMove", attackerMovementModifier(o.attackerMove, { jumpingJack: o.jumpingJack }));
  if (o.prone) add("prone", 2);
  add("targetMove", targetMovementModifier(o.targetHexes ?? 0, { jumped: o.targetJumped }));
  add("range", rangeModifier(o.range ?? "short", { sniper: o.sniper, rangeMaster: o.rangeMaster }));
  add("minRange", minimumRangeModifier(o.minRange ?? 0, o.distance ?? 99));
  add("terrain", Number(o.terrain) || 0);
  add("heat", heatToHit(o.heat ?? 0));
  add("secondary", secondaryTargetModifier(o.secondary, { multiTasker: o.multiTasker }));
  if (o.indirect) add("indirect", 1 - (o.obliqueAttacker ? 1 : 0) + (Number(o.spotter) || 0));
  if (o.immobile) add("immobile", -4);
  if (o.aimed) {
    // Aimed shot (TW pp. 110, 143): with a targeting computer or Marksman/Sharpshooter.
    if (o.aimedHead) add("aimedHead", 3);
    else if (o.immobile) add("aimed", o.targetingComputer ? -1 : 0);
    else add("aimed", 3 + (o.marksmanWithTC ? -2 : 0));
  } else if (o.targetingComputer) add("targetingComputer", -1);
  if (o.weaponSpecialist) add("weaponSpecialist", -2);
  if (o.bloodStalker === "target") add("bloodStalker", -1);
  if (o.bloodStalker === "other") add("bloodStalker", 2);
  add("other", Number(o.other) || 0);
  return parts;
}

/** Cluster Hits Table (TW p. 33): [weapon size] → hits for 2D6 results 2–12. */
const CLUSTER_SIZES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 40];
const CLUSTER_ROWS = {
  2: [1, 1, 1, 1, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9, 9, 9, 10, 10, 12],
  3: [1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9, 9, 9, 10, 10, 12],
  4: [1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12, 18],
  5: [1, 2, 2, 3, 3, 4, 4, 5, 6, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 13, 14, 15, 16, 16, 17, 17, 17, 18, 18, 24],
  6: [1, 2, 2, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 13, 14, 15, 16, 16, 17, 17, 17, 18, 18, 24],
  7: [1, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 13, 14, 15, 16, 16, 17, 17, 17, 18, 18, 24],
  8: [2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 13, 14, 15, 16, 16, 17, 17, 17, 18, 18, 24],
  9: [2, 2, 3, 4, 5, 6, 6, 7, 8, 9, 10, 11, 11, 12, 13, 14, 14, 15, 16, 17, 18, 19, 20, 21, 21, 22, 23, 23, 24, 32],
  10: [2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 10, 11, 11, 12, 13, 14, 14, 15, 16, 17, 18, 19, 20, 21, 21, 22, 23, 23, 24, 32],
  11: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 40],
  12: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 40]
};

/**
 * Missiles (or shots) that hit, from the Cluster Hits Table.
 * @param {number} size weapon size (rack, or shots for Ultra/Rotary)
 * @param {number} roll 2D6 result
 * @param {number} modifier Cluster Hitter, Sandblaster, Artemis… (result kept between 2 and 12)
 */
export function clusterHits(size, roll, modifier = 0) {
  const r = Math.min(12, Math.max(2, roll + modifier));
  let col = CLUSTER_SIZES.indexOf(size);
  if (col < 0) {
    // Sizes between columns use the next smaller one; past 40, use 40.
    col = CLUSTER_SIZES.reduce((best, s, i) => (s <= size ? i : best), 0);
  }
  return Math.min(size, CLUSTER_ROWS[r][col]);
}

/** Sandblaster bonus on the Cluster Hits Table by range band. */
export function sandblasterBonus(range) {
  if (range === "short") return 4;
  if (range === "medium") return 3;
  return 2;
}

/** Damage groups of a cluster hit: LRMs in groups of 5, SRMs one per missile, others one per shot. */
export function damageGroups(hits, perHit, groupOf = 1) {
  const groups = [];
  let left = hits;
  while (left > 0) {
    const n = Math.min(groupOf, left);
    groups.push(n * perHit);
    left -= n;
  }
  return groups;
}

/** BattleMech Hit Location Table (TW p. 117). Arc: front, rear, left, right. */
const MECH_HITS = {
  front: { 2: "ct", 3: "ra", 4: "ra", 5: "rl", 6: "rt", 7: "ct", 8: "lt", 9: "ll", 10: "la", 11: "la", 12: "hd" },
  left: { 2: "lt", 3: "ll", 4: "la", 5: "la", 6: "ll", 7: "lt", 8: "ct", 9: "rt", 10: "ra", 11: "rl", 12: "hd" },
  right: { 2: "rt", 3: "rl", 4: "ra", 5: "ra", 6: "rl", 7: "rt", 8: "ct", 9: "lt", 10: "la", 11: "ll", 12: "hd" }
};
/** Punch (1D6) and kick (1D6) tables. */
const PUNCH = {
  front: { 1: "la", 2: "lt", 3: "ct", 4: "rt", 5: "ra", 6: "hd" },
  left: { 1: "lt", 2: "lt", 3: "ct", 4: "la", 5: "la", 6: "hd" },
  right: { 1: "rt", 2: "rt", 3: "ct", 4: "ra", 5: "ra", 6: "hd" }
};
const QUAD_SWAP = { la: "fll", ra: "frl", ll: "rll", rl: "rrl" };

/**
 * Hit location on a BattleMech.
 * @returns {{location: string, rear: boolean, tac: boolean}} tac: a 2 may cause a critical hit (through-armor)
 */
export function mechHitLocation(roll, arc = "front", { quad = false, table = "standard" } = {}) {
  const side = arc === "rear" ? "front" : arc;
  let location;
  if (table === "punch") location = PUNCH[side][roll];
  else if (table === "kick") {
    location = side === "left" ? "ll" : side === "right" ? "rl" : (roll <= 3 ? "rl" : "ll");
  } else location = MECH_HITS[side][roll];
  if (quad && QUAD_SWAP[location]) location = QUAD_SWAP[location];
  return {
    location,
    rear: arc === "rear" && ["ct", "lt", "rt"].includes(location),
    tac: table === "standard" && roll === 2
  };
}

/** Aimed shot location roll: 6–8 hits the chosen location. */
export const aimedShotHits = (roll) => roll >= 6 && roll <= 8;

/**
 * Determining Critical Hits Table (TW p. 124). Human TRO adds +1; Swordsman's
 * piercing strike takes –1 while the location still has armor.
 * @returns {{crits: number, blownOff: boolean}}
 */
export function criticalHits(roll, { modifier = 0, location = "ct" } = {}) {
  const r = roll + modifier;
  const torso = ["ct", "lt", "rt"].includes(location);
  if (r >= 12) return torso ? { crits: 3, blownOff: false } : { crits: 0, blownOff: true };
  if (r >= 10) return { crits: 2, blownOff: false };
  if (r >= 8) return { crits: 1, blownOff: false };
  return { crits: 0, blownOff: false };
}

/** Pass or fail a TW roll (2D6 must equal or beat the target; above 12 is impossible). */
export function twSuccess(total, target) {
  if (target > 12) return false;
  return total >= target;
}

/** Number of TW "sections" by chassis, for the record sheet. */
export const TW_SECTIONS = {
  biped: ["hd", "ct", "lt", "rt", "la", "ra", "ll", "rl"],
  quad: ["hd", "ct", "lt", "rt", "fll", "frl", "rll", "rrl"],
  tripod: ["hd", "ct", "lt", "rt", "la", "ra", "ll", "rl", "cl"]
};
