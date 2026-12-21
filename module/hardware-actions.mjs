/**
 * Narration steps of a unit in 'Mech-Scale Combat: jumping, cooling down,
 * shutdown and restart, standing up and ejecting.
 */
import { SYSTEM_ID } from "./config.mjs";
import { rollFormula } from "./dice.mjs";
import { coolDown, heatLevel } from "./rules/hardware.mjs";
import { damagePilot } from "./chat/damage.mjs";

const i18n = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

async function report(actor, title, lines) {
  return ChatMessage.implementation.create({
    content: `<div class="mwd-report"><h4>${title}</h4><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul></div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor })
  });
}

/** Use jump jets this Narration: +1 Heat token and a tactical position. */
export async function jump(actor) {
  const sys = actor.system;
  if (!sys.jumpJets) return ui.notifications.warn(i18n("MWD.Warn.NoJumpJets"));
  if (sys.status.jumping) return ui.notifications.info(i18n("MWD.Warn.AlreadyJumped"));
  await actor.update({ "system.status.jumping": true, "system.heat.value": sys.heat.value + 1 });
  return report(actor, i18n("MWD.Hw.Jump"), [i18n("MWD.Hw.JumpText")]);
}

/**
 * End of the pilot's Narration: cool down, check heat effects, try to restart,
 * and carry the jump over to "jumped last Narration".
 */
export async function endNarration(actor) {
  const sys = actor.system;
  const lines = [];
  const update = {
    "system.status.jumped": sys.status.jumping,
    "system.status.jumping": false
  };
  if (sys.usesHeat) {
    const r = coolDown({
      heat: sys.heat.value,
      dissipation: sys.heatDissipation,
      engineHits: sys.hwType === "mech" ? sys.crits.engine : 0,
      shutdown: sys.status.shutdown,
      ammoWeapons: sys.ammoWeapons
    });
    if (r.added) lines.push(i18n("MWD.Heat.EngineAdds", { n: r.added }));
    lines.push(i18n("MWD.Heat.Dissipated", { n: r.removed, left: r.heat }));
    const level = heatLevel(r.heat);
    lines.push(i18n("MWD.Heat.Level", { level: i18n(`MWD.Heat.${level.key}`) }));
    update["system.heat.value"] = r.heat;
    let shutdown = sys.status.shutdown;
    let destroyed = false;
    let pilotDamage = 0;

    if (r.ammoRoll) {
      const roll = rollFormula("2d6");
      if (roll >= 8) lines.push(i18n("MWD.Heat.AmmoAvoided", { r: roll }));
      else {
        lines.push(i18n("MWD.Heat.AmmoBoom", { r: roll }));
        pilotDamage += 3;
        if (sys.hwType === "mech" && sys.ammo.length && !sys.ammo.includes("torso")) {
          // The explosion happens where the ammo is: the first location with ammo.
          const key = sys.ammo[0];
          const locations = foundry.utils.deepClone(sys._source.locations).map((l) => l.key === key
            ? { ...l, destroyed: true, armor: { ...l.armor, value: 0 }, structure: { ...l.structure, value: 0 } } : l);
          update["system.locations"] = locations;
          lines.push(i18n("MWD.Crit.AmmoLoc", { loc: i18n(`MWD.Loc.${key}`) }));
        } else {
          destroyed = true;
          lines.push(i18n("MWD.Crit.AmmoUnit"));
        }
      }
    }
    if (r.autoShutdown) {
      shutdown = true;
      lines.push(i18n("MWD.Heat.AutoShutdown"));
    } else if (r.shutdownRoll) {
      const roll = rollFormula("2d6");
      if (roll >= 8) lines.push(i18n("MWD.Heat.ShutdownAvoided", { r: roll }));
      else {
        shutdown = true;
        lines.push(i18n("MWD.Heat.Shutdown", { r: roll }));
      }
    } else if (r.restart === "auto") {
      shutdown = false;
      lines.push(i18n("MWD.Heat.RestartAuto"));
    } else if (r.restart === "roll") {
      const roll = rollFormula("2d6");
      shutdown = roll < 8;
      lines.push(i18n(shutdown ? "MWD.Heat.RestartFail" : "MWD.Heat.RestartOk", { r: roll }));
    } else if (r.restart === "no") {
      lines.push(i18n("MWD.Heat.RestartTooHot"));
    }
    update["system.status.shutdown"] = shutdown;
    if (destroyed) update["system.status.destroyed"] = true;
    await actor.update(update);
    if (pilotDamage) lines.push(...await damagePilot(actor, pilotDamage, i18n("MWD.Heat.AmmoBoomShort")));
  } else {
    await actor.update(update);
    lines.push(i18n("MWD.Hw.NoHeat"));
  }

  // The pilot of an unconscious unit tries to wake up at the end of the Narration.
  const pilot = sys.pilotActor;
  if (pilot?.system.status.unconscious) lines.push(i18n("MWD.Hw.TryWake"));
  return report(actor, i18n("MWD.Hw.EndNarrationOf", { name: actor.name }), lines);
}

/** Stand up a prone 'Mech: 1 Movement and a Piloting Test; failing means a fall. */
export async function standUp(actor) {
  const { rollCrewTest } = await import("./rolls.mjs");
  const msg = await rollCrewTest(actor, "piloting", { label: i18n("MWD.Hw.StandUp"), failAction: "fall" });
  return msg;
}

/** Eject or abandon the unit: spend all Plot Points (min 1) or make an Average Piloting Test. */
export async function eject(actor) {
  const pilot = actor.system.pilotActor;
  if (pilot && pilot.system.plotPoints.value > 0 && pilot.isOwner) {
    const n = pilot.system.plotPoints.value;
    const { spendPlotPoint } = await import("./plot-points.mjs");
    for (let i = 0; i < n; i++) await spendPlotPoint(pilot, "eject", { quiet: i < n - 1 });
    await actor.update({ "system.status.destroyed": true });
    return report(actor, i18n("MWD.Hw.Eject"), [i18n("MWD.Hw.EjectPlot", { name: pilot.name, n })]);
  }
  const { rollCrewTest } = await import("./rolls.mjs");
  return rollCrewTest(actor, "piloting", { difficulty: "average", label: i18n("MWD.Hw.Eject") });
}

/** Restore Armor, Structure, criticals and heat (between battles). */
export async function repairAll(actor) {
  const locations = foundry.utils.deepClone(actor.system._source.locations).map((l) => ({
    ...l, destroyed: false, armor: { ...l.armor, value: l.armor.max }, structure: { ...l.structure, value: l.structure.max }
  }));
  await actor.update({
    "system.locations": locations,
    "system.structure.value": actor.system.structure.max,
    "system.durability.value": actor.system.durability.max,
    "system.heat.value": 0,
    "system.crits": { gyro: 0, engine: 0, legs: 0, motive: 0, movement: 0, avionics: 0 },
    "system.status": { shutdown: false, prone: false, jumped: false, jumping: false, disengaged: false, destroyed: false }
  });
  await actor.updateEmbeddedDocuments("Item", actor.items.filter((i) => i.type === "weaponGroup")
    .map((i) => ({ _id: i.id, "system.destroyed": false })));
}

export { SYSTEM_ID };
