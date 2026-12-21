import { MWD, SYSTEM_ID } from "../config.mjs";
import { tabClasses, pips, clickPip } from "./base.mjs";
import { rangeLabel } from "../rules/hardware.mjs";
import { signed } from "../dice.mjs";
import {
  rollSkillTest, attributeTestDialog, untrainedTestDialog, personalAttack, rollAttributeTest
} from "../rolls.mjs";
import { plotPointDialog } from "../plot-points.mjs";
import * as TW from "../tabletop.mjs";
import { SPAS } from "../rules/spas.mjs";
import { CONSCIOUSNESS, medalTier } from "../rules/tabletop.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const i18n = (k) => game.i18n.localize(k);

/** Sheet of player characters ("character") and NPCs ("npc"). */
export class CharacterSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mwd", "mwd-character"],
    position: { width: 760, height: 820 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      rollSkill: CharacterSheet.#onRollSkill,
      rollAttribute: CharacterSheet.#onRollAttribute,
      attributeTest: CharacterSheet.#onAttributeTest,
      untrained: CharacterSheet.#onUntrained,
      attack: CharacterSheet.#onAttack,
      createItem: CharacterSheet.#onCreateItem,
      editItem: CharacterSheet.#onEditItem,
      deleteItem: CharacterSheet.#onDeleteItem,
      toggleEquipped: CharacterSheet.#onToggleEquipped,
      conditionPip: CharacterSheet.#onConditionPip,
      armorPip: CharacterSheet.#onArmorPip,
      spendPlot: CharacterSheet.#onSpendPlot,
      changeValue: CharacterSheet.#onChangeValue,
      addCue: CharacterSheet.#onAddCue,
      deleteCue: CharacterSheet.#onDeleteCue,
      openHardware: CharacterSheet.#onOpenHardware,
      clearStatus: CharacterSheet.#onClearStatus,
      twPlot: CharacterSheet.#onTwPlot,
      twAttack: CharacterSheet.#onTwAttack,
      twPsr: CharacterSheet.#onTwPsr,
      twCon: CharacterSheet.#onTwCon,
      twCrit: CharacterSheet.#onTwCrit,
      twHeat: CharacterSheet.#onTwHeat,
      twHitPip: CharacterSheet.#onTwHitPip,
      twAddHit: CharacterSheet.#onTwAddHit,
      twStunned: CharacterSheet.#onTwStunned,
      twAddSpa: CharacterSheet.#onTwAddSpa,
      twToggleLost: CharacterSheet.#onTwToggleLost,
      twSecondary: CharacterSheet.#onTwSecondary,
      twEarnXP: CharacterSheet.#onTwEarnXP,
      twPostBattle: CharacterSheet.#onTwPostBattle,
      twFame: CharacterSheet.#onTwFame,
      twReturn: CharacterSheet.#onTwReturn
    }
  };

  static PARTS = {
    sheet: { template: `systems/${SYSTEM_ID}/templates/actor/character-sheet.hbs`, scrollable: [".mwd-body"] }
  };

  get isNpc() {
    return this.document.type === "npc";
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const system = actor.system;
    const TextEditor = foundry.applications.ux.TextEditor.implementation;
    const enrich = (html) => TextEditor.enrichHTML(html ?? "", { relativeTo: actor, secrets: actor.isOwner });

    const items = actor.items.contents.sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name));
    const skills = items.filter((i) => i.type === "skill").map((i) => ({
      id: i.id,
      name: i.name,
      rating: i.system.rating,
      attribute: i18n(`MWD.AttrShort.${i.system.attribute}`),
      bonus: signed(i.system.rating + (system.attributes[i.system.attribute] ?? 0)),
      specialty: i.system.specialty ? i18n(MWD.specialties[i.system.specialty] ?? i.system.specialty) : ""
    }));
    const weapons = items.filter((i) => i.type === "weapon").map((i) => ({
      id: i.id,
      name: i.name,
      damage: `${i.system.damage}${i.system.isMelee && system.meleeBonus ? `(+${system.meleeBonus})` : ""}${i.system.fatigue ? "F" : ""}`,
      type: i.system.type,
      ranges: MWD.personalRanges.map((r) => rangeLabel(i.system.ranges[r])),
      effects: i.system.effects
    }));
    const armor = items.filter((i) => i.type === "armor").map((i) => ({
      id: i.id,
      name: i.name,
      equipped: i.system.equipped,
      reduction: i.system.reduction.type && i.system.reduction.amount
        ? `–${i.system.reduction.amount} (${i.system.reduction.type})` : "",
      pips: pips(i.system.pips.value, i.system.pips.max)
    }));
    const traits = items.filter((i) => i.type === "trait").map((i) => ({ id: i.id, name: i.name, positive: i.system.positive }));
    const gear = items.filter((i) => i.type === "gear").map((i) => ({ id: i.id, name: i.name, quantity: i.system.quantity, showQty: i.system.quantity > 1 }));

    const track = (key, state) => {
      let index = 0;
      const rows = state.rows.map((row, r) => {
        const boxes = [];
        for (let b = 0; b < MWD.conditionRowSize; b++) {
          if (b >= row.size) boxes.push({ blocked: true });
          else {
            boxes.push({ index, filled: index < state.damage });
            index++;
          }
        }
        return { boxes, label: `${-(r + 1)}`, con: key === "physical" ? MWD.conCheck[r] : null };
      });
      const staggered = { index, filled: index < state.damage };
      return {
        key,
        rows,
        staggered,
        staggeredCon: key === "physical" ? MWD.conCheck[MWD.conditionRows] : null,
        modifier: state.modifier,
        label: i18n(`MWD.CM.${key}`),
        endLabel: i18n(key === "physical" ? "MWD.CM.kia" : "MWD.CM.ko"),
        overflow: key === "physical" ? system.condition.physical.overflow : 0
      };
    };

    const attributes = Object.keys(MWD.attributes).map((key) => ({
      key, label: i18n(`MWD.AttrShort.${key}`), name: i18n(MWD.attributes[key]), value: system.attributes[key]
    }));

    const tabs = this.isNpc ? ["main", "notes"] : ["main", "story", "tabletop", "notes"];
    const tw = system.tw;
    const hits = system.tabletop.pilotHits;
    const spas = items.filter((i) => i.type === "spa").map((i) => {
      const def = SPAS[i.system.key];
      return {
        id: i.id,
        name: i.name,
        cp: i.system.cp,
        choice: i.system.choice,
        lost: i.system.lost,
        refs: def?.refs ?? "",
        summary: def ? game.i18n.localize(`MWD.SPA.${i.system.key}.text`) : "",
        lucky: i.system.key === "lucky",
        uses: `${i.system.uses.value}/${i.system.uses.max}`
      };
    });
    const tiers = { bronze: "MWD.TW.Bronze", silver: "MWD.TW.Silver", gold: "MWD.TW.Gold" };
    const medalCounts = Object.entries(system.tabletop.counts).map(([key, value]) => {
      const tier = medalTier(key, value);
      return { key, value, label: i18n(`MWD.TW.Count.${key}`), tier, tierLabel: tier ? i18n(tiers[tier]) : "" };
    });
    const fameTier = medalTier("fame", system.tabletop.fame.total);
    if (fameTier) medalCounts.unshift({ key: "fame", value: system.tabletop.fame.total, label: i18n("MWD.TW.FameTotal"), tier: fameTier, tierLabel: i18n(tiers[fameTier]), readonly: true });
    return Object.assign(context, {
      actor,
      system,
      source: system._source,
      isNpc: this.isNpc,
      editable: this.isEditable,
      isGM: game.user.isGM,
      tabs: tabClasses(this, tabs, "main"),
      attributes,
      skills,
      weapons,
      armor,
      traits,
      positiveTraits: traits.filter((t) => t.positive),
      negativeTraits: traits.filter((t) => !t.positive),
      gear,
      monitors: [track("physical", system.physical), track("fatigue", system.fatigue)],
      wound: signed(system.woundModifier),
      experienceOptions: Object.fromEntries(Object.entries(MWD.experienceLevels).map(([k, v]) => [k, i18n(v)])),
      cues: system.details.cues.map((text, index) => ({ text, index })),
      hardware: actor.pilotedHardware.map((h) => ({ id: h.id, name: h.name, img: h.img })),
      tw,
      spas,
      overBudget: tw.cpSpent > tw.cpLimit || tw.spaCount > tw.spaMax,
      conflicts: tw.conflicts.map(([a, b]) => game.i18n.format("MWD.TW.SpaConflict", { a: TW.spaName(a), b: TW.spaName(b) })),
      conTargetLabel: tw.conTarget === Infinity ? "—" : `${tw.conTarget}+`,
      pilotHits: Array.from({ length: 6 }, (_, index) => ({ index, filled: index < hits, con: index < 5 ? `CON ${CONSCIOUSNESS[index]}+` : i18n("MWD.TW.Dead") })),
      secondarySkills: skills.filter((s) => !["gunnery", "piloting"].includes(actor.items.get(s.id)?.system.key)),
      specialtyOptions: Object.fromEntries(Object.entries(MWD.specialties).map(([k, v]) => [k, i18n(v)])),
      medalCounts: medalCounts.filter((m) => !m.readonly),
      fameTier: fameTier ? i18n(tiers[fameTier]) : "",
      enriched: {
        history: await enrich(system.details.history),
        personality: await enrich(system.details.personality),
        disposition: await enrich(system.details.disposition),
        notes: await enrich(system.details.notes)
      },
      fields: system.schema.fields
    });
  }

  /* ---------------------------------------- */

  static async #onRollSkill(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) return rollSkillTest(this.document, item);
  }

  static async #onRollAttribute(event, target) {
    const key = target.dataset.attr;
    return rollAttributeTest(this.document, [key, key]);
  }

  static async #onAttributeTest() {
    return attributeTestDialog(this.document);
  }

  static async #onUntrained() {
    return untrainedTestDialog(this.document);
  }

  static async #onAttack(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) return personalAttack(this.document, item);
  }

  static async #onCreateItem(event, target) {
    const type = target.dataset.type;
    const data = { name: game.i18n.localize(`MWD.New.${type}`), type };
    if (type === "trait") data.system = { positive: target.dataset.positive !== "false" };
    const [item] = await this.document.createEmbeddedDocuments("Item", [data]);
    item?.sheet.render(true);
  }

  static #onEditItem(event, target) {
    this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId)?.sheet.render(true);
  }

  static async #onDeleteItem(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize("MWD.Sheet.Delete") },
      content: `<p>${game.i18n.format("MWD.Sheet.DeleteConfirm", { name: foundry.utils.escapeHTML(item.name) })}</p>`,
      rejectClose: false
    });
    if (ok) await item.delete();
  }

  static async #onToggleEquipped(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) await item.update({ "system.equipped": !item.system.equipped });
  }

  static async #onConditionPip(event, target) {
    const { track, index } = target.dataset;
    const current = this.document.system.condition[track].damage;
    const value = clickPip(current, Number(index));
    const update = { [`system.condition.${track}.damage`]: value };
    // Healing below Staggered clears the extra hits and Knocked Out.
    const state = track === "physical" ? this.document.system.physical : this.document.system.fatigue;
    if (value < state.capacity) {
      if (track === "physical") update["system.condition.physical.overflow"] = 0;
      else update["system.status.knockedOut"] = false;
    }
    await this.document.update(update);
  }

  static async #onArmorPip(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return;
    await item.update({ "system.pips.value": clickPip(item.system.pips.value, Number(target.dataset.index)) });
  }

  static async #onSpendPlot() {
    return plotPointDialog(this.document);
  }

  /** +/- buttons for Edge, Plot Points and XP. */
  static async #onChangeValue(event, target) {
    const path = target.dataset.path;
    const delta = Number(target.dataset.delta) || 0;
    const max = target.dataset.max !== undefined ? Number(target.dataset.max) : Infinity;
    const value = Math.min(max, Math.max(0, (foundry.utils.getProperty(this.document, path) ?? 0) + delta));
    await this.document.update({ [path]: value });
  }

  static async #onAddCue() {
    const cues = [...this.document.system.details.cues, ""];
    await this.document.update({ "system.details.cues": cues });
  }

  static async #onDeleteCue(event, target) {
    const cues = [...this.document.system.details.cues];
    cues.splice(Number(target.dataset.index), 1);
    await this.document.update({ "system.details.cues": cues });
  }

  static #onOpenHardware(event, target) {
    game.actors.get(target.dataset.id)?.sheet.render(true);
  }

  static async #onClearStatus(event, target) {
    await this.document.update({ [`system.status.${target.dataset.status}`]: false });
  }

  /* Tabletop Integration ------------------------ */

  static #onTwPlot() { return TW.twPlotDialog(this.document); }
  static #onTwAttack() { return TW.twAttack(this.document); }
  static #onTwPsr() { return TW.twPilotingRoll(this.document); }
  static #onTwCon() { return TW.twConsciousnessRoll(this.document); }
  static #onTwCrit() { return TW.twCritRoll(this.document); }
  static #onTwHeat() { return TW.twHeatRoll(this.document); }
  static #onTwAddHit() { return TW.addPilotHit(this.document); }
  static #onTwStunned() { return TW.addPilotHit(this.document, { stunned: true }); }
  static #onTwAddSpa() { return TW.addSpaDialog(this.document); }
  static #onTwEarnXP() { return TW.earnBattleXP(this.document); }
  static #onTwPostBattle() { return TW.postBattleDialog(this.document); }
  static #onTwFame() { return TW.fameDialog(this.document); }
  static #onTwReturn() { return TW.returnToDestiny(this.document); }

  /** Clicking a pilot damage box sets the count without the SPA and CON follow-ups. */
  static async #onTwHitPip(event, target) {
    const value = clickPip(this.document.system.tabletop.pilotHits, Number(target.dataset.index));
    await this.document.update({ "system.tabletop.pilotHits": value });
  }

  static async #onTwToggleLost(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) await item.update({ "system.lost": !item.system.lost });
  }

  static async #onTwSecondary(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) return TW.twSecondaryTest(this.document, item);
  }

  /** Cues are edited one input per line; rebuild the array. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const cues = data.system?.details?.cues;
    if (cues && !Array.isArray(cues)) {
      data.system.details.cues = Object.keys(cues).sort((a, b) => a - b).map((k) => cues[k]);
    }
    return data;
  }
}
