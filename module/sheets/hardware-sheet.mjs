import { MWD, SYSTEM_ID } from "../config.mjs";
import { tabClasses, pips, clickPip, parseNumberList } from "./base.mjs";
import { rangeLabel } from "../rules/hardware.mjs";
import { signed } from "../dice.mjs";
import { defaultLocations } from "../data/hardware.mjs";
import { rangedAttack, physicalAttack, rollCrewTest } from "../rolls.mjs";
import { jump, endNarration, standUp, eject, repairAll } from "../hardware-actions.mjs";
import { fall } from "../chat/damage.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const i18n = (k) => game.i18n.localize(k);

/** Sheet of 'Mechs, combat vehicles, aerospace fighters and personal vehicles. */
export class HardwareSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mwd", "mwd-hardware"],
    position: { width: 780, height: 820 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      fire: HardwareSheet.#onFire,
      physical: HardwareSheet.#onPhysical,
      crewTest: HardwareSheet.#onCrewTest,
      jump: HardwareSheet.#onJump,
      endNarration: HardwareSheet.#onEndNarration,
      standUp: HardwareSheet.#onStandUp,
      fall: HardwareSheet.#onFall,
      eject: HardwareSheet.#onEject,
      repair: HardwareSheet.#onRepair,
      heatPip: HardwareSheet.#onHeatPip,
      locPip: HardwareSheet.#onLocPip,
      sharedPip: HardwareSheet.#onSharedPip,
      createGroup: HardwareSheet.#onCreateGroup,
      editItem: HardwareSheet.#onEditItem,
      deleteItem: HardwareSheet.#onDeleteItem,
      toggleGroup: HardwareSheet.#onToggleGroup,
      resetLocations: HardwareSheet.#onResetLocations,
      openPilot: HardwareSheet.#onOpenPilot,
      toggleStatus: HardwareSheet.#onToggleStatus
    }
  };

  static PARTS = {
    sheet: { template: `systems/${SYSTEM_ID}/templates/actor/hardware-sheet.hbs`, scrollable: [".mwd-body"] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const system = actor.system;
    const type = system.hwType;
    const TextEditor = foundry.applications.ux.TextEditor.implementation;
    const locLabel = (key) => (type === "vehicle" && system.vtol && key === "turret") ? i18n("MWD.Loc.rotor") : i18n(MWD.locations[key] ?? key);

    const locations = system.locations.map((l, index) => ({
      index,
      key: l.key,
      label: locLabel(l.key),
      hits: l.hits.join(", "),
      critOn: l.critOn.join(", "),
      hitsLabel: l.hits.map((h) => `${h}${l.critOn.includes(h) ? "*" : ""}`).join(","),
      armor: pips(l.armor.value, l.armor.max),
      structure: type === "aerospace" ? [] : pips(l.structure.value, l.structure.max),
      armorValue: l.armor.value,
      armorMax: l.armor.max,
      structureValue: l.structure.value,
      structureMax: l.structure.max,
      destroyed: l.destroyed,
      ammo: system.ammo.includes(l.key)
    }));

    const groups = actor.items.filter((i) => i.type === "weaponGroup")
      .sort((a, b) => (b.system.primary - a.system.primary) || (a.sort - b.sort))
      .map((i) => ({
        id: i.id,
        name: i.name,
        primary: i.system.primary,
        damage: i.system.damageLabel,
        max: i.system.maxDamage,
        types: i.system.types,
        heat: i.system.heatLabel,
        loc: i.system.locations.map((k) => locLabel(k)).join(", "),
        ranges: MWD.mechRanges.map((r) => rangeLabel(i.system.ranges[r])),
        destroyed: i.system.destroyed,
        notes: i.system.notes
      }));

    const pilot = system.pilotActor;
    const pilotOptions = { "": i18n("MWD.Hw.NoPilot") };
    for (const a of game.actors.filter((a) => a.type !== "hardware" && a.testUserPermission(game.user, "LIMITED"))) pilotOptions[a.id] = a.name;

    const heat = Array.from({ length: 6 }, (_, i) => ({
      index: i, key: MWD.heatLevels[i], label: i18n(`MWD.Heat.${MWD.heatLevels[i]}`), on: i === Math.min(system.heat.value, 5)
    }));

    const gunnery = system.crewBonus("gunnery");
    const piloting = system.defenseBonus();
    const tabs = tabClasses(this, ["combat", "setup", "notes"], "combat");

    return Object.assign(context, {
      actor,
      system,
      editable: this.isEditable,
      tabs,
      type,
      isMech: type === "mech",
      isVehicle: type === "vehicle" || type === "personal",
      isAero: type === "aerospace",
      isPersonal: type === "personal",
      locations,
      groups,
      heat,
      pilot: pilot ? { id: pilot.id, name: pilot.name, img: pilot.img } : null,
      pilotOptions,
      pilotId: system.pilot ?? "",
      gunneryBonus: signed(gunnery.bonus),
      pilotingBonus: signed(piloting.bonus),
      durability: pips(system.durability.value, system.durability.max),
      sharedStructure: pips(system.structure.value, system.structure.max),
      typeOptions: Object.fromEntries(Object.entries(MWD.hardwareTypes).map(([k, v]) => [k, i18n(v)])),
      weightOptions: Object.fromEntries(Object.entries(MWD.weightClasses).map(([k, v]) => [k, i18n(v)])),
      meleeOptions: { none: "—", hatchet: i18n("MWD.Phys.hatchet"), sword: i18n("MWD.Phys.sword") },
      crits: Object.entries(system.crits).filter(([, v]) => v > 0).map(([k, v]) => ({ label: i18n(`MWD.CritCount.${k}`), value: v })),
      statusList: ["shutdown", "prone", "jumping", "jumped", "disengaged", "destroyed"].map((k) => ({
        key: k, label: i18n(`MWD.Status.${k}`), on: system.status[k]
      })),
      enrichedNotes: await TextEditor.enrichHTML(system.notes, { relativeTo: actor, secrets: actor.isOwner }),
      fields: system.schema.fields
    });
  }

  /** Rebuild arrays edited in the form (locations, ammo) and clean the pilot field. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const sys = data.system ?? {};
    if (sys.locations && !Array.isArray(sys.locations)) {
      const current = foundry.utils.deepClone(this.document.system._source.locations);
      for (const [index, changes] of Object.entries(sys.locations)) {
        const loc = current[Number(index)];
        if (!loc) continue;
        if ("hitsText" in changes) loc.hits = parseNumberList(changes.hitsText);
        if ("critText" in changes) loc.critOn = parseNumberList(changes.critText);
        if (changes.armor?.max !== undefined) {
          loc.armor.max = Number(changes.armor.max) || 0;
          loc.armor.value = Math.min(loc.armor.value, loc.armor.max);
        }
        if (changes.structure?.max !== undefined) {
          loc.structure.max = Number(changes.structure.max) || 0;
          loc.structure.value = Math.min(loc.structure.value, loc.structure.max);
        }
      }
      sys.locations = current;
    }
    if (data.ammoFlags) {
      sys.ammo = Object.entries(data.ammoFlags).filter(([, v]) => v).map(([k]) => k);
      delete data.ammoFlags;
    }
    if ("pilot" in sys && !sys.pilot) sys.pilot = null;
    data.system = sys;
    return data;
  }

  /* ---------------------------------------- */

  static async #onFire(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) return rangedAttack(this.document, item);
  }

  static async #onPhysical() {
    return physicalAttack(this.document);
  }

  static async #onCrewTest(event, target) {
    return rollCrewTest(this.document, target.dataset.skill);
  }

  static async #onJump() {
    return jump(this.document);
  }

  static async #onEndNarration() {
    return endNarration(this.document);
  }

  static async #onStandUp() {
    return standUp(this.document);
  }

  static async #onFall() {
    return fall(this.document);
  }

  static async #onEject() {
    return eject(this.document);
  }

  static async #onRepair() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: i18n("MWD.Hw.Repair") }, content: `<p>${i18n("MWD.Hw.RepairConfirm")}</p>`, rejectClose: false
    });
    if (ok) return repairAll(this.document);
  }

  static async #onHeatPip(event, target) {
    await this.document.update({ "system.heat.value": Number(target.dataset.index) });
  }

  static async #onLocPip(event, target) {
    const { index, kind, pip } = target.dataset;
    const locations = foundry.utils.deepClone(this.document.system._source.locations);
    const loc = locations[Number(index)];
    if (!loc) return;
    loc[kind].value = clickPip(loc[kind].value, Number(pip));
    loc.destroyed = this.document.system.hwType !== "aerospace" && loc.structure.max > 0 && loc.structure.value === 0;
    await this.document.update({ "system.locations": locations });
  }

  static async #onSharedPip(event, target) {
    const path = `system.${target.dataset.kind}.value`;
    const current = foundry.utils.getProperty(this.document, path);
    await this.document.update({ [path]: clickPip(current, Number(target.dataset.pip)) });
  }

  static async #onCreateGroup() {
    const [item] = await this.document.createEmbeddedDocuments("Item", [{
      name: i18n("MWD.New.weaponGroup"), type: "weaponGroup",
      system: { locations: [this.document.system.locations[0]?.key].filter(Boolean) }
    }]);
    item?.sheet.render(true);
  }

  static #onEditItem(event, target) {
    this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId)?.sheet.render(true);
  }

  static async #onDeleteItem(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: i18n("MWD.Sheet.Delete") },
      content: `<p>${game.i18n.format("MWD.Sheet.DeleteConfirm", { name: foundry.utils.escapeHTML(item.name) })}</p>`,
      rejectClose: false
    });
    if (ok) await item.delete();
  }

  static async #onToggleGroup(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) await item.update({ "system.destroyed": !item.system.destroyed });
  }

  static async #onResetLocations() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: i18n("MWD.Hw.ResetLocations") }, content: `<p>${i18n("MWD.Hw.ResetLocationsConfirm")}</p>`, rejectClose: false
    });
    if (ok) await this.document.update({ "system.locations": defaultLocations(this.document.system.hwType) });
  }

  static #onOpenPilot() {
    this.document.system.pilotActor?.sheet.render(true);
  }

  static async #onToggleStatus(event, target) {
    const key = target.dataset.status;
    await this.document.update({ [`system.status.${key}`]: !this.document.system.status[key] });
  }
}
