import { MWD } from "../config.mjs";
import { heatLevel, maxMovement } from "../rules/hardware.mjs";

const fields = foundry.data.fields;

const int = (initial = 0, options = {}) =>
  new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial, ...options });
const text = (initial = "") => new fields.StringField({ required: true, blank: true, initial });
const pips = () => new fields.SchemaField({ value: int(0), max: int(0) });

function location() {
  return new fields.SchemaField({
    key: new fields.StringField({ required: true, initial: "torso" }),
    hits: new fields.ArrayField(new fields.NumberField({ integer: true, min: 2, max: 12 })),
    critOn: new fields.ArrayField(new fields.NumberField({ integer: true, min: 2, max: 12 })),
    transfer: text(),
    armor: pips(),
    structure: pips(),
    destroyed: new fields.BooleanField({ initial: false })
  });
}

/** Default locations for a kind of Hardware, with empty Armor and Structure. */
export function defaultLocations(type) {
  const template = MWD.locationTemplates[type === "personal" ? "vehicle" : type] ?? [];
  return template.map((t) => ({
    key: t.key,
    hits: [...t.hits],
    critOn: [...(t.critOn ?? [])],
    transfer: t.transfer ?? "",
    armor: { value: 0, max: 0 },
    structure: { value: 0, max: 0 },
    destroyed: false
  }));
}

/**
 * 'Mechs, combat vehicles, aerospace fighters and personal vehicles
 * (the "Hardware" section of a character sheet), as their own Actor so they
 * can have a token on the map.
 */
export class HardwareData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      hwType: new fields.StringField({ required: true, initial: "mech", choices: Object.keys(MWD.hardwareTypes) }),
      model: text(),
      weightClass: new fields.StringField({ required: true, initial: "medium", choices: Object.keys(MWD.weightClasses) }),
      tonnage: int(50, { max: 1000 }),
      hardwarePoints: int(1, { max: 20 }),
      movement: int(3, { max: 20 }),
      jumpJets: new fields.BooleanField({ initial: false }),
      vtol: new fields.BooleanField({ initial: false }),
      heatDissipation: int(1, { max: 20 }),
      heat: new fields.SchemaField({ value: int(0, { max: 99 }) }),
      melee: new fields.StringField({ required: true, initial: "none", choices: ["none", "hatchet", "sword"] }),
      tags: text(),
      equipment: text(),
      // Locations that carry ammunition (for ammo-explosion critical hits).
      ammo: new fields.ArrayField(new fields.StringField({ required: true })),
      locations: new fields.ArrayField(location()),
      // Shared Structure of aerospace fighters.
      structure: pips(),
      // Durability of personal vehicles (used in Personal Combat).
      durability: pips(),
      crits: new fields.SchemaField({
        gyro: int(0, { max: 2 }),
        engine: int(0, { max: 2 }),
        legs: int(0, { max: 20 }),
        motive: int(0, { max: 20 }),
        movement: int(0, { max: 20 }),
        avionics: int(0, { max: 10 })
      }),
      status: new fields.SchemaField({
        shutdown: new fields.BooleanField({ initial: false }),
        prone: new fields.BooleanField({ initial: false }),
        // Jumped during its last Narration (attackers take -1).
        jumped: new fields.BooleanField({ initial: false }),
        // Jumping during the current Narration (tactical position).
        jumping: new fields.BooleanField({ initial: false }),
        disengaged: new fields.BooleanField({ initial: false }),
        destroyed: new fields.BooleanField({ initial: false })
      }),
      pilot: new fields.ForeignDocumentField(foundry.documents.BaseActor, { idOnly: true }),
      // Bonuses used when no pilot character is linked (quick NPC units).
      crew: new fields.SchemaField({
        gunnery: int(4, { max: 20 }),
        piloting: int(4, { max: 20 }),
        rfl: int(2, { max: 12 })
      }),
      notes: new fields.HTMLField({ required: true, blank: true, initial: "" }),
      // Total Warfare record, for Tabletop Integration (filled in by the .mtf importer).
      tw: new fields.SchemaField({
        config: new fields.StringField({ required: true, initial: "biped", choices: ["biped", "quad", "tripod", "lam", "quadvee"] }),
        walk: int(0, { max: 30 }),
        run: int(0, { max: 45 }),
        jump: int(0, { max: 30 }),
        heatSinks: int(10, { max: 99 }),
        dissipation: int(10, { max: 200 }),
        heat: int(0, { max: 99 }),
        targetingComputer: new fields.BooleanField({ initial: false }),
        sections: new fields.ArrayField(new fields.SchemaField({
          key: new fields.StringField({ required: true }),
          armor: int(0, { max: 999 }),
          armorMax: int(0, { max: 999 }),
          rear: new fields.NumberField({ required: false, nullable: true, integer: true, min: 0, initial: null }),
          rearMax: new fields.NumberField({ required: false, nullable: true, integer: true, min: 0, initial: null }),
          structure: int(0, { max: 999 }),
          structureMax: int(0, { max: 999 })
        })),
        weapons: new fields.ArrayField(new fields.SchemaField({
          name: text(),
          location: text(),
          rear: new fields.BooleanField({ initial: false }),
          type: text("E"),
          damage: int(0, { max: 999 }),
          heat: int(0, { max: 99 }),
          minRange: int(0, { max: 30 }),
          // Cluster weapons: missiles per salvo (0: not a cluster weapon).
          rack: int(0, { max: 40 }),
          // Shots per turn (Ultra 2, Rotary up to 6).
          shots: int(1, { min: 1, max: 6 }),
          short: int(0, { max: 99 }),
          medium: int(0, { max: 99 }),
          long: int(0, { max: 99 })
        }))
      })
    };
  }

  prepareDerivedData() {
    const legDestroyed = this.locations.some((l) => l.key.endsWith("Leg") && l.destroyed);
    this.heatLevel = heatLevel(this.heat.value);
    this.maxMovement = maxMovement({
      type: this.hwType,
      movement: this.movement,
      heat: this.heat.value,
      legHits: this.crits.legs,
      motiveHits: this.crits.motive,
      otherPenalty: this.crits.movement,
      gyroHits: this.crits.gyro,
      legDestroyed,
      shutdown: this.status.shutdown,
      immobile: this.status.destroyed
    });
    this.usesHeat = this.hwType === "mech" || this.hwType === "aerospace";
    this.heatBar = { value: this.heat.value, max: 5 };
    this.armorTotal = this.locations.reduce((s, l) => s + l.armor.value, 0);
    this.armorMax = this.locations.reduce((s, l) => s + l.armor.max, 0);
  }

  /** Linked pilot Actor, if any. */
  get pilotActor() {
    return this.pilot ? game.actors.get(this.pilot) ?? null : null;
  }

  /** Specialty of Gunnery and Piloting that drives this unit. */
  get specialty() {
    return MWD.hardwareSpecialty[this.hwType];
  }

  /** Gunnery or Piloting bonus of whoever is at the controls. */
  crewBonus(key) {
    const pilot = this.pilotActor;
    if (pilot) {
      const result = pilot.system.skillBonus(key, this.specialty);
      return { ...result, wound: pilot.system.woundModifier, pilot, extra: pilot.system.adjust.rolls };
    }
    return { bonus: this.crew[key] ?? 0, trained: true, wound: 0, pilot: null, extra: 0 };
  }

  /** Defense bonus of the unit: Piloting + RFL, or RFL alone without Piloting. */
  defenseBonus() {
    const pilot = this.pilotActor;
    if (pilot) {
      const skill = pilot.system.findSkill("piloting", this.specialty);
      const rfl = pilot.system.attributes.rfl;
      return { bonus: (skill ? skill.system.rating : 0) + rfl, wound: pilot.system.woundModifier, pilot };
    }
    return { bonus: this.crew.piloting, wound: 0, pilot: null };
  }

  /** Weapon Groups and Primary Weapons still working. */
  get weaponGroups() {
    return this.parent.items.filter((i) => i.type === "weaponGroup");
  }

  /** True when the unit carries Ballistic or Missile weapons (ammo explosions from heat). */
  get ammoWeapons() {
    return this.ammo.length > 0 || this.weaponGroups.some((g) => /[BM]/.test(g.system.types));
  }

  location(key) {
    return this.locations.find((l) => l.key === key) ?? null;
  }
}
