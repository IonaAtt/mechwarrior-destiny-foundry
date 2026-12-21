import { MWD } from "../config.mjs";
import { trackState, meleeDamageBonus } from "../rules/condition.mjs";
import { twGunnery, twPiloting, asSkill, SPA_LIMITS, consciousnessTarget } from "../rules/tabletop.mjs";
import { cpSpent, spaConflicts } from "../rules/spas.mjs";

const fields = foundry.data.fields;

const int = (initial = 0, options = {}) =>
  new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial, ...options });
const text = (initial = "") => new fields.StringField({ required: true, blank: true, initial });
const html = () => new fields.HTMLField({ required: true, blank: true, initial: "" });

/** One damage track of the Condition Monitor. */
function track() {
  return new fields.SchemaField({
    damage: int(0),
    // Boxes lost for good ("I'll never be the same").
    lost: int(0),
    // Physical hits taken after being Staggered (each one calls for an EDG+EDG Test).
    overflow: int(0)
  });
}

/**
 * Player characters and NPCs ("character" and "npc" Actor types).
 * NPCs use the same data with a shorter sheet.
 */
export class CharacterData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const attribute = (initial = 1) => int(initial, { min: 0, max: 12 });
    return {
      attributes: new fields.SchemaField({
        str: attribute(),
        rfl: attribute(),
        int: attribute(),
        wil: attribute(),
        cha: attribute(),
        edg: attribute()
      }),
      // Edge points still available this session.
      edge: new fields.SchemaField({ value: int(1) }),
      plotPoints: new fields.SchemaField({ value: int(MWD.plotPoints.start, { max: 99 }) }),
      condition: new fields.SchemaField({ physical: track(), fatigue: track() }),
      status: new fields.SchemaField({
        unconscious: new fields.BooleanField({ initial: false }),
        knockedOut: new fields.BooleanField({ initial: false }),
        dead: new fields.BooleanField({ initial: false })
      }),
      // Trait effects the system automates.
      adjust: new fields.SchemaField({
        painResistance: new fields.BooleanField({ initial: false }),
        // Unlucky: 6s on Edge rerolls count as 1s.
        unlucky: new fields.BooleanField({ initial: false }),
        // -1 Toughness, +1 Glass Jaw.
        damage: new fields.NumberField({ required: true, integer: true, initial: 0, min: -3, max: 3 }),
        // Extra modifier the player wants on every roll (temporary effects).
        rolls: new fields.NumberField({ required: true, integer: true, initial: 0, min: -10, max: 10 })
      }),
      details: new fields.SchemaField({
        faction: text(),
        rank: text(),
        age: text(),
        heightWeight: text(),
        experience: new fields.StringField({ required: true, initial: "regular", choices: Object.keys(MWD.experienceLevels) }),
        xp: int(0, { max: 99999 }),
        tags: text(),
        cues: new fields.ArrayField(new fields.StringField({ required: true, blank: true })),
        disposition: html(),
        history: html(),
        personality: html(),
        lifeModules: new fields.SchemaField({
          faction: text(),
          childhood: text(),
          education: text(),
          realLife: text()
        }),
        notes: html()
      }),
      // Tabletop Integration: the character in a Total Warfare / Alpha Strike game.
      tabletop: new fields.SchemaField({
        // Gunnery/Piloting specialty used to work out the TW skills.
        specialty: new fields.StringField({ required: true, initial: "battlemech", choices: Object.keys(MWD.specialties) }),
        plotPoints: int(0, { max: 5 }),
        pilotHits: int(0, { max: 6 }),
        crewStunned: int(0, { max: 6 }),
        battleXP: int(0, { max: 9999 }),
        fame: new fields.SchemaField({ total: int(0, { max: 99999 }), current: int(0, { max: 99999 }) }),
        // Lifetime counts for Medals.
        counts: new fields.SchemaField({
          lightMech: int(0, { max: 9999 }),
          mediumMech: int(0, { max: 9999 }),
          heavyMech: int(0, { max: 9999 }),
          assaultMech: int(0, { max: 9999 }),
          headHits: int(0, { max: 9999 }),
          crits: int(0, { max: 9999 }),
          snakeEyes: int(0, { max: 9999 }),
          pilotDamage: int(0, { max: 9999 })
        }),
        // Gunnery/Piloting already improved with Battle XP since the last game.
        improved: new fields.BooleanField({ initial: false }),
        medals: text(),
        notes: html()
      })
    };
  }

  prepareDerivedData() {
    const a = this.attributes;
    this.physical = trackState(this.condition.physical.damage, a.str, {
      ignoreFirst: this.adjust.painResistance, lostBoxes: this.condition.physical.lost
    });
    this.fatigue = trackState(this.condition.fatigue.damage, a.wil, {
      ignoreFirst: this.adjust.painResistance, lostBoxes: this.condition.fatigue.lost
    });
    this.woundModifier = this.physical.modifier + this.fatigue.modifier;
    this.meleeBonus = meleeDamageBonus(a.str);
    this.defenseBonus = a.rfl * 2;
    // Token bars: boxes still free on each track.
    this.health = { value: this.physical.capacity - this.physical.damage, max: this.physical.capacity };
    this.stamina = { value: this.fatigue.capacity - this.fatigue.damage, max: this.fatigue.capacity };
    this.incapacitated = this.physical.staggered || this.fatigue.staggered || this.status.knockedOut
      || this.status.unconscious || this.status.dead;
    this.tw = this.#tabletopStats();
  }

  /** TW/AS skills and SPA budget (Importing a MechWarrior: Destiny Character, p. 175). */
  #tabletopStats() {
    const rfl = this.attributes.rfl;
    const spec = this.tabletop.specialty;
    const gun = this.findSkill?.("gunnery", spec);
    const pil = this.findSkill?.("piloting", spec);
    const gunneryTotal = (gun?.system.rating ?? 0) + rfl;
    const pilotingTotal = (pil?.system.rating ?? 0) + rfl;
    const spas = this.parent?.items?.filter((i) => i.type === "spa") ?? [];
    const limits = SPA_LIMITS[this.details.experience] ?? SPA_LIMITS.regular;
    const hits = this.tabletop.pilotHits;
    return {
      gunneryTotal,
      pilotingTotal,
      gunnery: twGunnery(gunneryTotal),
      piloting: twPiloting(pilotingTotal),
      as: asSkill(gunneryTotal),
      cpSpent: cpSpent(spas.map((i) => i.system)),
      cpLimit: limits.cp,
      spaCount: spas.length,
      spaMax: limits.max,
      conflicts: spaConflicts(spas.map((i) => i.system.key)),
      activeSpas: spas.filter((i) => !i.system.lost),
      conTarget: consciousnessTarget(hits),
      dead: hits >= 6
    };
  }

  /** Active (not lost) SPA Item with this catalog key, if any. */
  spa(key) {
    return this.tw?.activeSpas.find((i) => i.system.key === key) ?? null;
  }

  /** Equipped personal armor (an Item of type "armor"). */
  get armor() {
    return this.parent.items.find((i) => i.type === "armor" && i.system.equipped && i.system.pips.value > 0)
      ?? this.parent.items.find((i) => i.type === "armor" && i.system.equipped) ?? null;
  }

  /**
   * Best skill Item for a skill key (and Hardware specialty, for Gunnery and Piloting).
   * Returns null when the character is untrained.
   */
  findSkill(key, specialty = null) {
    const skills = this.parent.items.filter((i) => i.type === "skill" && i.system.key === key);
    if (!specialty || !MWD.hardwareSkills.includes(key)) {
      return skills.sort((x, y) => y.system.rating - x.system.rating)[0] ?? null;
    }
    return skills.find((s) => s.system.specialty === specialty)
      ?? skills.find((s) => !s.system.specialty) ?? null;
  }

  /** Bonus of a skill (rating + linked Attribute), or the Attribute alone when untrained. */
  skillBonus(key, specialty = null) {
    const skill = this.findSkill(key, specialty);
    if (skill) return { bonus: skill.system.rating + (this.attributes[skill.system.attribute] ?? 0), skill, trained: true };
    const attr = MWD.skills[key] ?? "rfl";
    return { bonus: this.attributes[attr] ?? 0, skill: null, trained: false };
  }
}
