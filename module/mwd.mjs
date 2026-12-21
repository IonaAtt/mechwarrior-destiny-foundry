/**
 * MechWarrior: Destiny (unofficial) game system for Foundry VTT v14.
 * Entry point: data models, sheets, chat cards and GM requests.
 */
import { MWD, SYSTEM_ID } from "./config.mjs";
import { CharacterData } from "./data/character.mjs";
import { HardwareData } from "./data/hardware.mjs";
import { SkillData, TraitData, WeaponData, ArmorData, GearData, WeaponGroupData } from "./data/items.mjs";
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

Hooks.once("init", () => {
  CONFIG.MWD = MWD;
  CONFIG.Actor.documentClass = MWDActor;
  CONFIG.Item.documentClass = MWDItem;

  Object.assign(CONFIG.Actor.dataModels, { character: CharacterData, npc: CharacterData, hardware: HardwareData });
  Object.assign(CONFIG.Item.dataModels, {
    skill: SkillData, trait: TraitData, weapon: WeaponData, armor: ArmorData, gear: GearData, weaponGroup: WeaponGroupData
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
  registerSocketHandler("saveCard", gmSaveCard);
  registerSocketHandler("applyDamage", applyDamageAsOwner);
  registerSocketHandler("pilotDamage", async ({ pilotId, amount }) => {
    const pilot = game.actors.get(pilotId);
    if (!pilot) return;
    await addCondition(pilot, "physical", Math.max(0, amount + pilot.system.adjust.damage));
    await conCheck(pilot);
  });

  // For macros: game.mwd.rolls.rollSkillTest(actor, item) and so on.
  game.mwd = { rolls, newSession, changeGMPool };
});

Hooks.once("ready", () => {
  initSocket();
});

Hooks.on("renderChatMessageHTML", onRenderChatMessage);
Hooks.on("renderActorDirectory", addDirectoryButtons);
