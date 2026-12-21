/**
 * Foundry side of the .mtf importer: pick MegaMek 'Mech files and create one
 * Destiny Hardware Actor per file, converted with the Hardware Conversion
 * Rules (module/rules/conversion.mjs). The TW record is kept on the Actor
 * for Tabletop Integration.
 */
import { SYSTEM_ID } from "../config.mjs";
import { EquipmentDatabase } from "./equipment-db.mjs";
import { parseMtf } from "./mtf-parser.mjs";
import { convertMech } from "../rules/conversion.mjs";
import { defaultLocations } from "../data/hardware.mjs";

const i18n = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
let equipmentDb = null;

/** The bundled equipment catalog, loaded once. */
export async function getEquipmentDatabase() {
  equipmentDb ??= await EquipmentDatabase.load(`systems/${SYSTEM_ID}/data/equipment.json`);
  return equipmentDb;
}

/** Ask for .mtf files and import them. */
export async function openImportDialog() {
  const { DialogV2 } = foundry.applications.api;
  const content = `<div class="mwd-form">
    <p>${i18n("MWD.Import.Hint")}</p>
    <div class="form-group"><input type="file" name="files" accept=".mtf" multiple></div>
    <p class="mwd-hint">${i18n("MWD.Import.Note")}</p></div>`;
  const files = await DialogV2.prompt({
    window: { title: i18n("MWD.Import.Title"), icon: "fa-solid fa-file-import" },
    classes: ["mwd-dialog"],
    content,
    ok: {
      label: i18n("MWD.Import.Button"),
      callback: (event, button) => [...(button.form.elements.files.files ?? [])]
    },
    rejectClose: false
  });
  if (files?.length) await importMtfFiles(files);
}

/** Actor data for a converted unit. */
export function hardwareActorData(converted) {
  const { name, system, groups } = converted;
  const locations = defaultLocations("mech").map((loc) => {
    const c = system.locations.find((l) => l.key === loc.key);
    if (!c) return loc;
    return { ...loc, armor: { value: c.armor, max: c.armor }, structure: { value: c.structure, max: c.structure } };
  });
  return {
    name: name || i18n("MWD.New.hardware"),
    type: "hardware",
    system: { ...system, locations },
    items: groups.map((g, i) => ({
      name: g.name,
      type: "weaponGroup",
      sort: (i + 1) * 100,
      system: {
        primary: g.primary,
        damage: g.damage,
        missiles: g.missiles,
        maxDamage: g.maxDamage,
        targetHeat: g.targetHeat,
        types: g.types,
        heat: g.heat,
        locations: g.locations,
        ranges: g.ranges,
        notes: g.notes ? i18n("MWD.Import.FlamerNote") : ""
      }
    }))
  };
}

/**
 * Create one Hardware Actor per .mtf file.
 * @param {File[]} files
 */
export async function importMtfFiles(files) {
  const db = await getEquipmentDatabase();
  const actors = [];
  for (const file of files) {
    try {
      const text = await file.text();
      const { unit, warnings } = parseMtf(text, db);
      const converted = convertMech(unit, db);
      const actor = await Actor.implementation.create(hardwareActorData(converted));
      actors.push(actor);
      for (const w of [...warnings, ...converted.warnings]) {
        ui.notifications.warn(`${file.name}: ${w}`);
        console.warn(`${SYSTEM_ID} | ${file.name}: ${w}`);
      }
    } catch (err) {
      console.error(`${SYSTEM_ID} | Could not import ${file.name}`, err);
      ui.notifications.error(i18n("MWD.Import.Error", { file: file.name, error: err.message }));
    }
  }
  if (actors.length) ui.notifications.info(i18n("MWD.Import.Done", { count: actors.length }));
  if (actors.length === 1) actors[0].sheet.render(true);
  return actors;
}
