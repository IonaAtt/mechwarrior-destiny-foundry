/**
 * Constants of the MechWarrior: Destiny (unofficial) system.
 * This file has no Foundry dependency so the rules can be tested with plain Node.
 * Labels are localization keys (lang/es.json, lang/en.json).
 */
export const SYSTEM_ID = "mechwarrior-destiny-unofficial";

export const MWD = {
  attributes: {
    str: "MWD.Attr.str",
    rfl: "MWD.Attr.rfl",
    int: "MWD.Attr.int",
    wil: "MWD.Attr.wil",
    cha: "MWD.Attr.cha",
    edg: "MWD.Attr.edg"
  },

  /** Skills of the Cue System and their linked Attribute. "knowledge" is free text. */
  skills: {
    athletics: "str",
    supportWeapons: "str",
    escapeArtist: "rfl",
    gunnery: "rfl",
    meleeCombat: "rfl",
    piloting: "rfl",
    projectileWeapons: "rfl",
    smallArms: "rfl",
    stealth: "rfl",
    zeroG: "rfl",
    art: "int",
    artillery: "int",
    communications: "int",
    computers: "int",
    demolitions: "int",
    investigation: "int",
    knowledge: "int",
    medTech: "int",
    navigation: "int",
    perception: "int",
    science: "int",
    tactics: "int",
    technician: "int",
    tracking: "int",
    animalHandling: "wil",
    survival: "wil",
    acting: "cha",
    disguise: "cha",
    leadership: "cha",
    negotiation: "cha",
    protocol: "cha",
    streetwise: "cha",
    intimidation: "cha"
  },

  /** Skills that must name the kind of Hardware they apply to. */
  hardwareSkills: ["gunnery", "piloting"],

  experienceLevels: {
    green: "MWD.Exp.green",
    regular: "MWD.Exp.regular",
    veteran: "MWD.Exp.veteran",
    elite: "MWD.Exp.elite"
  },

  /** Opposing dice by Test difficulty. */
  difficulties: {
    easy: { dice: 2, label: "MWD.Diff.easy" },
    average: { dice: 3, label: "MWD.Diff.average" },
    hard: { dice: 4, label: "MWD.Diff.hard" }
  },

  /** Common Attribute-only Tests. */
  attributeTests: {
    catching: ["rfl", "rfl"],
    judging: ["cha", "cha"],
    lifting: ["str", "str"],
    memory: ["int", "int"],
    luck: ["edg", "edg"]
  },

  weaponTypes: {
    B: "MWD.WType.B",
    E: "MWD.WType.E",
    M: "MWD.WType.M",
    X: "MWD.WType.X"
  },

  personalRanges: ["close", "near", "far"],
  mechRanges: ["pointblank", "short", "medium", "long"],

  /** Movement needed to move from one 'Mech-Scale range to the next one out. */
  mechRangeStep: { pointblank: 1, short: 2, medium: 3 },

  hardwareTypes: {
    mech: "MWD.HwType.mech",
    vehicle: "MWD.HwType.vehicle",
    aerospace: "MWD.HwType.aerospace",
    personal: "MWD.HwType.personal"
  },

  /** Which Gunnery/Piloting specialty drives each kind of Hardware. */
  hardwareSpecialty: {
    mech: "battlemech",
    vehicle: "vehicle",
    aerospace: "aerospace",
    personal: "vehicle"
  },

  specialties: {
    battlemech: "MWD.Spec.battlemech",
    vehicle: "MWD.Spec.vehicle",
    aerospace: "MWD.Spec.aerospace"
  },

  weightClasses: {
    light: "MWD.Weight.light",
    medium: "MWD.Weight.medium",
    heavy: "MWD.Weight.heavy",
    assault: "MWD.Weight.assault"
  },

  /**
   * Default locations of each kind of Hardware: hit numbers on 2D6, the
   * location that takes transferred damage, and the 2D6 results that also
   * call for a critical-hit check.
   */
  locationTemplates: {
    mech: [
      { key: "head", hits: [12], critOn: [] },
      { key: "rightArm", hits: [3, 4], transfer: "torso", critOn: [] },
      { key: "torso", hits: [2, 6, 7, 8], critOn: [2] },
      { key: "leftArm", hits: [10, 11], transfer: "torso", critOn: [] },
      { key: "rightLeg", hits: [5], transfer: "torso", critOn: [] },
      { key: "leftLeg", hits: [9], transfer: "torso", critOn: [] }
    ],
    vehicle: [
      { key: "front", hits: [2, 4, 7], critOn: [2] },
      { key: "rightSide", hits: [5, 6], critOn: [] },
      { key: "leftSide", hits: [8, 9], critOn: [] },
      { key: "turret", hits: [10, 11, 12], critOn: [12] },
      { key: "rear", hits: [3], critOn: [] }
    ],
    aerospace: [
      { key: "nose", hits: [2, 7, 12], critOn: [] },
      { key: "rightWing", hits: [4, 5, 6], critOn: [] },
      { key: "leftWing", hits: [8, 9, 10], critOn: [] },
      { key: "aft", hits: [3, 11], critOn: [] }
    ]
  },

  locations: {
    head: "MWD.Loc.head",
    rightArm: "MWD.Loc.rightArm",
    leftArm: "MWD.Loc.leftArm",
    torso: "MWD.Loc.torso",
    rightLeg: "MWD.Loc.rightLeg",
    leftLeg: "MWD.Loc.leftLeg",
    front: "MWD.Loc.front",
    rightSide: "MWD.Loc.rightSide",
    leftSide: "MWD.Loc.leftSide",
    turret: "MWD.Loc.turret",
    rotor: "MWD.Loc.rotor",
    rear: "MWD.Loc.rear",
    nose: "MWD.Loc.nose",
    rightWing: "MWD.Loc.rightWing",
    leftWing: "MWD.Loc.leftWing",
    aft: "MWD.Loc.aft"
  },

  /** Heat levels by number of Heat tokens (5 or more is Critical). */
  heatLevels: ["blue", "green", "yellow", "orange", "red", "critical"],

  /** Physical attacks a 'Mech can make (ram is for combat vehicles). */
  physicalAttacks: {
    punch: "MWD.Phys.punch",
    kick: "MWD.Phys.kick",
    hatchet: "MWD.Phys.hatchet",
    push: "MWD.Phys.push",
    charge: "MWD.Phys.charge",
    dfa: "MWD.Phys.dfa",
    ram: "MWD.Phys.ram"
  },

  /** Condition Monitor: four rows of three boxes, then Staggered, then KIA/Knocked Out. */
  conditionRows: 4,
  conditionRowSize: 3,
  /** Consciousness Check target for each completely filled row, then Staggered. */
  conCheck: [3, 5, 7, 10, 11],

  plotPoints: { start: 3, max: 5, gmStart: 1 }
};
