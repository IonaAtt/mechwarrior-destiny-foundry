/**
 * Special Pilot Abilities (MechWarrior: Destiny pp. 177–188) for Tabletop
 * Integration. Names are the book's; the summaries in lang/*.json are our
 * own short wording of each effect, not the book's text.
 *
 * units: who can use it. refs: rulebook pages the ability builds on.
 * auto: what the Total Warfare dice helper does with it.
 * choice: the ability needs something chosen when bought (a weapon, a range...).
 */
export const SPAS = {
  animalMimicry: { cp: 2, units: "mech", refs: "TO 211–213", auto: ["psrQuad"] },
  antagonizer: { cp: 3, units: "any" },
  bloodStalker: { cp: 2, units: "any", auto: ["bloodStalker"] },
  clusterHitter: { cp: 2, units: "any", auto: ["cluster+1"] },
  combatIntuition: { cp: 3, units: "any" },
  crossCountry: { cp: 2, units: "vehicle" },
  demoralizer: { cp: 3, units: "any" },
  dodge: { cp: 2, units: "mech" },
  eaglesEyes: { cp: 2, units: "any" },
  environmentalSpecialist: { cp: 2, units: "any", choice: "environment", auto: ["psrEnvironment", "toHitEnvironment"] },
  fistFire: { cp: 2, units: "mech" },
  forwardObserver: { cp: 1, units: "any" },
  heavyLifter: { cp: 1, units: "mech", refs: "TW 261; TO 92–99" },
  hopper: { cp: 1, units: "mech" },
  hotDog: { cp: 2, units: "mechAero", auto: ["heat-1"] },
  humanTRO: { cp: 1, units: "any", choice: "unitType", refs: "TW 123–124", auto: ["crit+1"] },
  ironWill: { cp: 2, units: "any", refs: "TO 212" },
  jumpingJack: { cp: 2, units: "mech", auto: ["jumpingJack"] },
  lucky: { cp: 1, maxCp: 4, units: "any", auto: ["lucky"] },
  maneuveringAce: { cp: 2, units: "nonInfantry", refs: "TW 50; TO 25", auto: ["psrSkid"] },
  marksman: { cp: 2, units: "any", refs: "TW 143", auto: ["aimed"] },
  meleeMaster: { cp: 2, units: "mech" },
  meleeSpecialist: { cp: 1, units: "mech", auto: ["melee"] },
  multiTasker: { cp: 2, units: "any", refs: "TW 109–110", auto: ["multiTasker"] },
  naturalGrace: { cp: 3, units: "mech", auto: ["psrFall"] },
  obliqueArtilleryman: { cp: 1, units: "any", refs: "TO 179–186" },
  obliqueAttacker: { cp: 1, units: "any", refs: "TW 111; TO 179–186", auto: ["obliqueAttacker"] },
  rangeMaster: { cp: 2, units: "any", choice: "range", auto: ["rangeMaster"] },
  sandblaster: { cp: 2, units: "any", choice: "weapon", auto: ["sandblaster"] },
  sharpshooter: { cp: 4, units: "any", refs: "TW 123–124, 143, 206", auto: ["aimed", "sharpshooter"] },
  slugger: { cp: 1, units: "mech", refs: "TW 145–146" },
  sniper: { cp: 3, units: "any", auto: ["sniper"] },
  speedDemon: { cp: 2, units: "any" },
  standAside: { cp: 1, units: "any" },
  streetFighter: { cp: 2, units: "mech" },
  swordsman: { cp: 2, units: "mech", refs: "TW 143" },
  tacticalGenius: { cp: 3, units: "any" },
  dragRacer: { cp: 3, units: "vehicle", terrain: true, refs: "TW 50", auto: ["psrTerrain"] },
  forestRanger: { cp: 3, units: "nonAir", terrain: true, auto: ["psrTerrain"] },
  frogman: { cp: 3, units: "mech", terrain: true, refs: "TO 42–43", auto: ["psrTerrain"] },
  mountaineer: { cp: 3, units: "nonAir", terrain: true, auto: ["psrTerrain"] },
  nightwalker: { cp: 3, units: "nonAir", terrain: true },
  swampBeast: { cp: 3, units: "nonAir", terrain: true, auto: ["psrTerrain"] },
  weaponSpecialist: { cp: 3, units: "any", choice: "weapon", auto: ["weaponSpecialist"] },
  zweihander: { cp: 2, units: "mech", refs: "TW 145–146" },
  dustOff: { cp: 2, units: "air", air: true },
  goldenGoose: { cp: 3, units: "air", air: true },
  groundHugger: { cp: 2, units: "air", air: true },
  rideTheWash: { cp: 4, units: "air", air: true },
  shakyStick: { cp: 2, units: "air", air: true },
  windWalker: { cp: 2, units: "air", air: true },
  lightHorseman: { cp: 2, units: "infantry", infantry: true, refs: "TO 294–295" },
  footCavalry: { cp: 1, units: "infantry", infantry: true },
  heavyHorse: { cp: 2, units: "infantry", infantry: true, refs: "TO 294–295" },
  urbanGuerrilla: { cp: 1, units: "infantry", infantry: true }
};

/** Abilities that can't be combined (Cluster Hitter with Oblique Attacker or Sandblaster; Slugger with Zweihander). */
export const SPA_EXCLUSIVE = [
  ["clusterHitter", "obliqueAttacker"],
  ["clusterHitter", "sandblaster"],
  ["slugger", "zweihander"]
];

/** Pairs of SPAs a character has that break SPA_EXCLUSIVE. */
export function spaConflicts(keys) {
  const set = new Set(keys);
  return SPA_EXCLUSIVE.filter(([a, b]) => set.has(a) && set.has(b));
}

/** True when the ability (an SPA Item's system data) does something in the dice helper. */
export function spaHas(spa, auto) {
  return (SPAS[spa.key]?.auto ?? []).includes(auto);
}

/** CP spent on a list of SPA Items' system data (Lucky costs what was paid for it). */
export function cpSpent(spas) {
  return spas.reduce((s, spa) => s + (Number(spa.cp) || 0), 0);
}
