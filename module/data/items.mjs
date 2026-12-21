import { MWD } from "../config.mjs";
import { SPAS } from "../rules/spas.mjs";

const fields = foundry.data.fields;

const int = (initial = 0, options = {}) =>
  new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial, ...options });
const html = () => new fields.HTMLField({ required: true, blank: true, initial: "" });
/** A range modifier: 0 is "OK", a number is a modifier, null means "can't reach". */
const range = (initial = 0) =>
  new fields.NumberField({ required: true, nullable: true, integer: true, min: -6, max: 6, initial });

export class SkillData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      key: new fields.StringField({ required: true, initial: "knowledge", choices: Object.keys(MWD.skills) }),
      attribute: new fields.StringField({ required: true, initial: "int", choices: Object.keys(MWD.attributes) }),
      rating: int(1, { max: 12 }),
      specialty: new fields.StringField({ required: true, blank: true, initial: "" }),
      description: html()
    };
  }
}

export class TraitData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      positive: new fields.BooleanField({ initial: true }),
      description: html()
    };
  }
}

/** Personal weapon (Personal Combat). */
export class WeaponData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      damage: int(2, { max: 50 }),
      fatigue: new fields.BooleanField({ initial: false }),
      type: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(MWD.weaponTypes)] }),
      skill: new fields.StringField({ required: true, initial: "smallArms", choices: Object.keys(MWD.skills) }),
      ranges: new fields.SchemaField({ close: range(0), near: range(0), far: range(null) }),
      // Extra damage against targets with no Armor left, from the weapon's notes.
      unarmoredBonus: int(0, { max: 20 }),
      effects: new fields.StringField({ required: true, blank: true, initial: "" }),
      description: html()
    };
  }

  get isMelee() {
    return this.skill === "meleeCombat";
  }
}

export class ArmorData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      pips: new fields.SchemaField({ value: int(3, { max: 50 }), max: int(3, { max: 50 }) }),
      reduction: new fields.SchemaField({
        type: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(MWD.weaponTypes)] }),
        amount: int(0, { max: 10 })
      }),
      equipped: new fields.BooleanField({ initial: true }),
      description: html()
    };
  }
}

/** Inventory item: no stats, a seed for Narrations. */
export class GearData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      quantity: int(1, { max: 9999 }),
      description: html()
    };
  }
}

/** Primary Weapon or Weapon Group of a piece of Hardware. */
export class WeaponGroupData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      primary: new fields.BooleanField({ initial: false }),
      damage: int(2, { max: 99 }),
      // One Missile die per "M" in the damage code.
      missiles: int(0, { max: 12 }),
      maxDamage: new fields.NumberField({ required: true, nullable: true, integer: true, min: 0, initial: null }),
      // Heat tokens given to the target (each "H" in the damage code: flamers).
      targetHeat: int(0, { max: 12 }),
      // Inferno SRMs: Missile dice become Heat tokens, no damage.
      inferno: new fields.BooleanField({ initial: false }),
      types: new fields.StringField({ required: true, blank: true, initial: "E" }),
      heat: int(1, { max: 12 }),
      locations: new fields.ArrayField(new fields.StringField({ required: true })),
      ranges: new fields.SchemaField({
        pointblank: range(0),
        short: range(0),
        medium: range(0),
        long: range(null)
      }),
      // Bomb, artillery or similar: no line of fire at personal targets etc. (text only).
      notes: new fields.StringField({ required: true, blank: true, initial: "" }),
      destroyed: new fields.BooleanField({ initial: false })
    };
  }

  /** Damage code as printed: "8+MM", "2H", "4". */
  get damageLabel() {
    let label = this.damage ? String(this.damage) : "";
    if (this.missiles) label += `${label ? "+" : ""}${"M".repeat(this.missiles)}`;
    if (this.targetHeat) label += "H".repeat(this.targetHeat);
    return label || "0";
  }

  get heatLabel() {
    return this.heat ? "H".repeat(this.heat) : "—";
  }
}

/** Special Pilot Ability, for Tabletop Integration (TW/AS games). */
export class SpaData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      key: new fields.StringField({ required: true, initial: "custom", choices: ["custom", ...Object.keys(SPAS)] }),
      cp: int(1, { max: 10 }),
      // Weapon, range band, environment or unit type the ability was bought for.
      choice: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Lost to pilot damage until healed between games.
      lost: new fields.BooleanField({ initial: false }),
      // Lucky: rerolls left this scenario.
      uses: new fields.SchemaField({ value: int(0, { max: 10 }), max: int(0, { max: 10 }) }),
      description: html()
    };
  }

  get catalog() {
    return SPAS[this.key] ?? null;
  }
}
