import { MWD, SYSTEM_ID } from "../config.mjs";
import { SPAS } from "../rules/spas.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
const i18n = (k) => game.i18n.localize(k);

/** Range value options: OK, modifiers from +2 to -4, or can't reach. */
function rangeOptions() {
  const out = { "": "—", 0: "OK" };
  for (const n of [2, 1, -1, -2, -3, -4]) out[n] = n > 0 ? `+${n}` : `–${Math.abs(n)}`;
  return out;
}

/** One sheet for every Item type. */
export class MWDItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mwd", "mwd-item"],
    position: { width: 520, height: "auto" },
    window: { resizable: true },
    form: { submitOnChange: true }
  };

  static PARTS = {
    sheet: { template: `systems/${SYSTEM_ID}/templates/item/item-sheet.hbs` }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.document;
    const system = item.system;
    const TextEditor = foundry.applications.ux.TextEditor.implementation;
    const owner = item.parent;
    const locationKeys = owner?.type === "hardware"
      ? owner.system.locations.map((l) => l.key)
      : Object.keys(MWD.locations);
    const ranges = item.type === "weaponGroup" ? MWD.mechRanges : MWD.personalRanges;

    return Object.assign(context, {
      item,
      system,
      editable: this.isEditable,
      isType: { [item.type]: true },
      fields: system.schema.fields,
      attributeOptions: Object.fromEntries(Object.entries(MWD.attributes).map(([k, v]) => [k, i18n(v)])),
      skillOptions: Object.fromEntries(Object.keys(MWD.skills).map((k) => [k, i18n(`MWD.Skill.${k}`)])),
      specialtyOptions: { "": "—", ...Object.fromEntries(Object.entries(MWD.specialties).map(([k, v]) => [k, i18n(v)])) },
      showSpecialty: item.type === "skill" && MWD.hardwareSkills.includes(system.key),
      typeOptions: { "": "—", ...Object.fromEntries(Object.entries(MWD.weaponTypes).map(([k, v]) => [k, `${k} – ${i18n(v)}`])) },
      ranges: ranges.map((r) => ({ key: r, label: i18n(`MWD.Range.${r}`), value: system.ranges?.[r] ?? "" })),
      rangeOptions: rangeOptions(),
      hasRanges: item.type === "weapon" || item.type === "weaponGroup",
      locations: locationKeys.map((k) => ({ key: k, label: i18n(MWD.locations[k] ?? k), checked: system.locations?.includes(k) })),
      spaOptions: {
        custom: i18n("MWD.TW.SpaCustom"),
        ...Object.fromEntries(Object.keys(SPAS).map((k) => [k, i18n(`MWD.SPA.${k}.name`)]))
      },
      isLucky: item.type === "spa" && system.key === "lucky",
      spaSummary: item.type === "spa" && SPAS[system.key] ? i18n(`MWD.SPA.${system.key}.text`) : "",
      spaUnits: item.type === "spa" && SPAS[system.key] ? i18n(`MWD.TW.Units.${SPAS[system.key].units}`) : "",
      spaRefs: item.type === "spa" ? (SPAS[system.key]?.refs ?? "") : "",
      enrichedDescription: system.description !== undefined
        ? await TextEditor.enrichHTML(system.description, { relativeTo: item, secrets: item.isOwner }) : null
    });
  }

  /** Locations come from checkboxes; empty range selects mean "can't reach". */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    if (data.locFlags) {
      data.system ??= {};
      data.system.locations = Object.entries(data.locFlags).filter(([, v]) => v).map(([k]) => k);
      delete data.locFlags;
    }
    const ranges = data.system?.ranges;
    if (ranges) {
      for (const [k, v] of Object.entries(ranges)) ranges[k] = v === "" || v === null ? null : Number(v);
    }
    if (data.system && "maxDamage" in data.system && (data.system.maxDamage === "" || data.system.maxDamage === undefined)) {
      data.system.maxDamage = null;
    }
    // A new skill key brings its linked Attribute.
    if (this.document.type === "skill" && data.system?.key && data.system.key !== this.document.system.key) {
      data.system.attribute = MWD.skills[data.system.key] ?? data.system.attribute;
    }
    return data;
  }
}
