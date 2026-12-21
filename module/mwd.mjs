/**
 * MechWarrior: Destiny (unofficial) game system for Foundry VTT v14.
 * Entry point: data models, sheets, chat cards and GM requests.
 */
import { MWD, SYSTEM_ID } from "./config.mjs";
import { CharacterData } from "./data/character.mjs";
import { HardwareData } from "./data/hardware.mjs";
import { SkillData, TraitData, WeaponData, ArmorData, GearData, WeaponGroupData, SpaData } from "./data/items.mjs";
import { MWDActor, MWDItem } from "./documents.mjs";
import { CharacterSheet } from "./sheets/character-sheet.mjs";
import { HardwareSheet } from "./sheets/hardware-sheet.mjs";
import { MWDItemSheet } from "./sheets/item-sheet.mjs";
import { initSocket, registerSocketHandler } from "./socket.mjs";
import { gmSaveCard } from "./chat/card.mjs";
import { applyDamageAsOwner, addCondition, conCheck } from "./chat/damage.mjs";
import { onRenderChatMessage } from "./chat/listeners.mjs";
import { registerPlotPointSettings, addDirectoryButtons, newSession, changeGMPool } from "./plot-points.mjs";
import * as rolls from "./rolls.mjs";
import * as tabletop from "./tabletop.mjs";
import { openImportDialog, importMtfFiles } from "./importer/import-mtf.mjs";

Hooks.once("init", () => {
  CONFIG.MWD = MWD;
  CONFIG.Actor.documentClass = MWDActor;
  CONFIG.Item.documentClass = MWDItem;

  Object.assign(CONFIG.Actor.dataModels, { character: CharacterData, npc: CharacterData, hardware: HardwareData });
  Object.assign(CONFIG.Item.dataModels, {
    skill: SkillData, trait: TraitData, weapon: WeaponData, armor: ArmorData, gear: GearData, weaponGroup: WeaponGroupData, spa: SpaData
  });
  CONFIG.Actor.trackableAttributes = {
    character: { bar: ["health", "stamina"], value: ["plotPoints.value", "edge.value"] },
    npc: { bar: ["health", "stamina"], value: [] },
    hardware: { bar: ["heatBar", "durability"], value: ["heat.value", "maxMovement"] }
  };

  const { DocumentSheetConfig } = foundry.applications.apps;
  DocumentSheetConfig.registerSheet(Actor, SYSTEM_ID, CharacterSheet, {
    types: ["character", "npc"], makeDefault: true, label: "MWD.SheetName.Character"
  });
  DocumentSheetConfig.registerSheet(Actor, SYSTEM_ID, HardwareSheet, {
    types: ["hardware"], makeDefault: true, label: "MWD.SheetName.Hardware"
  });
  DocumentSheetConfig.registerSheet(Item, SYSTEM_ID, MWDItemSheet, {
    makeDefault: true, label: "MWD.SheetName.Item"
  });

  registerPlotPointSettings();
  tabletop.registerTabletopSettings();
  registerSocketHandler("saveCard", gmSaveCard);
  registerSocketHandler("applyDamage", applyDamageAsOwner);
  registerSocketHandler("pilotDamage", async ({ pilotId, amount }) => {
    const pilot = game.actors.get(pilotId);
    if (!pilot) return;
    await addCondition(pilot, "physical", Math.max(0, amount + pilot.system.adjust.damage));
    await conCheck(pilot);
  });

  // For macros: game.mwd.rolls.rollSkillTest(actor, item) and so on.
  game.mwd = { rolls, newSession, changeGMPool, tabletop, openImportDialog, importMtfFiles };
});

Hooks.once("ready", () => {
  initSocket();
});

Hooks.on("renderChatMessageHTML", onRenderChatMessage);
Hooks.on("renderChatMessageHTML", tabletop.onRenderTWCard);
Hooks.on("renderActorDirectory", addDirectoryButtons);
Hooks.on("renderActorDirectory", tabletop.addTabletopDirectoryButtons);
Hooks.on("renderActorDirectory", addImportButton);

/** "Import .mtf" button in the Actors tab, for users who can create Actors. */
function addImportButton(app, html) {
  if (!game.user.can("ACTOR_CREATE")) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const actions = root?.querySelector(".header-actions");
  if (!actions || actions.querySelector(".mwd-import-mtf")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.classList.add("mwd-import-mtf");
  button.innerHTML = `<i class="fa-solid fa-file-import"></i> ${game.i18n.localize("MWD.Import.Button")}`;
  button.addEventListener("click", () => openImportDialog());
  actions.append(button);
}
