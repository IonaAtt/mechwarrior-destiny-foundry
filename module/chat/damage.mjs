/**
 * Damage: rolling hit locations and Missile dice, applying damage to
 * Hardware and characters, critical hits and MechWarrior damage.
 */
import { MWD, SYSTEM_ID } from "../config.mjs";
import { d6, dice, rollFormula, sum } from "../dice.mjs";
import {
  locationForRoll, kickLocation, legToArm, missileDamage, infernoHeat, applyHardwareDamage,
  resolveCritical, clusters
} from "../rules/hardware.mjs";
import { personalDamage, kiaDifficulty } from "../rules/condition.mjs";
import { getCard, saveCard } from "./card.mjs";
import { emitToGM } from "../socket.mjs";

const loc = (key) => game.i18n.localize(MWD.locations[key] ?? key);

/* -------------------------------------------- */
/*  Rolling damage                              */
/* -------------------------------------------- */

/** Hit location on the target for a 2D6 roll (or a fixed kind of roll). */
function rollLocation(target, mode = "2d6") {
  const locations = target?.system.locations ?? [];
  if (mode === "kick" && target?.system.hwType === "mech") {
    const r = d6();
    return { location: kickLocation(r), roll: null, rollText: `1D6: ${r}` };
  }
  for (let i = 0; i < 20; i++) {
    const r = rollFormula("2d6");
    let l = locationForRoll(locations, r);
    if (!l) return { location: null, roll: r, rollText: `2D6: ${r}` };
    let key = l.key;
    if (mode === "noLegs" && key.endsWith("Leg")) continue;
    if (mode === "legsToArms") key = legToArm(key);
    return { location: key, roll: r, rollText: `2D6: ${r}` };
  }
  return { location: "torso", roll: null, rollText: "" };
}

/** Roll the damage of a successful attack from its damage spec. */
export async function rollDamage(spec) {
  const target = spec.targetUuid ? await fromUuid(spec.targetUuid) : null;
  const actor = target?.actor ?? target;
  const out = { kind: spec.kind, hits: [], selfHits: [], heat: 0, notes: [], targetUuid: actor?.uuid ?? null };

  if (spec.kind === "personal") {
    out.personal = { amount: spec.amount, type: spec.type, fatigue: spec.fatigue, unarmoredBonus: spec.unarmoredBonus ?? 0 };
    out.summary = game.i18n.format("MWD.Dmg.Personal", { n: spec.amount, track: game.i18n.localize(spec.fatigue ? "MWD.CM.fatigue" : "MWD.CM.physical") });
    return out;
  }

  if (!actor || actor.type !== "hardware") {
    out.notes.push(game.i18n.localize("MWD.Dmg.NoHardwareTarget"));
    out.summary = game.i18n.format("MWD.Dmg.Amount", { n: spec.base ?? spec.damage ?? 0 });
    out.noTarget = true;
    return out;
  }

  const isMech = actor.system.hwType === "mech";
  const addHit = (amount, mode = "2d6") => {
    const l = rollLocation(actor, mode);
    const hit = { location: l.location, amount, roll: l.roll, rollText: l.rollText };
    if (spec.ignoreLegs && hit.location?.endsWith("Leg")) hit.blocked = true;
    if (isMech && hit.location === "head") {
      hit.head = true;
      // A player character's Primary Weapon hits the head in full.
      if (!(spec.primary && spec.attackerIsPC)) out.headPending = true;
    }
    out.hits.push(hit);
    return hit;
  };

  if (spec.kind === "ranged") {
    if (spec.inferno && spec.missiles) {
      const d = dice(spec.missiles);
      out.heat = infernoHeat(d);
      out.missileDice = d;
      out.notes.push(game.i18n.format("MWD.Dmg.Inferno", { dice: d.join(", "), n: out.heat }));
    } else {
      if (spec.base > 0) addHit(spec.base);
      if (spec.missiles) {
        const d = dice(spec.missiles);
        out.missileDice = d;
        for (const extra of missileDamage(spec.base, d, spec.max)) addHit(extra);
      }
    }
    if (spec.targetHeat) out.heat += spec.targetHeat;
  } else if (spec.kind === "physical") {
    const mode = {
      punch: "legsToArms", kick: "kick", hatchet: "noLegs", dfa: "legsToArms", ram: "kick"
    }[spec.attack] ?? "2d6";
    const size = ["charge", "dfa", "ram"].includes(spec.attack) ? 2 : spec.damage;
    for (const part of clusters(spec.damage, size || 1)) addHit(part, mode);
    if (spec.attack === "push") out.notes.push(game.i18n.localize("MWD.Dmg.PushNote"));
    if (spec.self) {
      const attacker = await fromUuid(spec.attackerUuid);
      for (const part of clusters(spec.self)) {
        let l;
        if (spec.selfLegs) l = { location: d6() <= 3 ? "rightLeg" : "leftLeg", roll: null };
        else l = rollLocation(attacker, spec.attack === "ram" ? "kick" : "2d6");
        out.selfHits.push({ location: l.location, amount: part, roll: l.roll, rollText: l.rollText });
      }
      out.attackerUuid = spec.attackerUuid;
    }
    if (["charge", "dfa"].includes(spec.attack)) out.notes.push(game.i18n.localize("MWD.Dmg.PilotingBoth"));
  }

  const total = sum(out.hits.filter((h) => !h.blocked).map((h) => h.amount));
  out.summary = game.i18n.format("MWD.Dmg.Amount", { n: total });
  for (const h of out.hits) h.label = `${h.location ? loc(h.location) : "—"} (${h.rollText || "—"}): ${h.amount}${h.blocked ? ` — ${game.i18n.localize("MWD.Dmg.Cover")}` : ""}${h.head ? " ☠" : ""}`;
  for (const h of out.selfHits) h.label = `${loc(h.location)}: ${h.amount}`;
  if (out.heat) out.notes.push(game.i18n.format("MWD.Dmg.HeatOnTarget", { n: out.heat }));
  return out;
}

/* -------------------------------------------- */
/*  Applying damage from a card                 */
/* -------------------------------------------- */

/**
 * Button handler: apply the damage of a card.
 * @param {string} variant "normal", "glancing" or "fullHead"
 */
export async function applyCardDamage(message, variant = "normal") {
  const card = getCard(message);
  if (!card?.damage || card.applied) return;
  const target = card.damage.targetUuid ? await fromUuid(card.damage.targetUuid) : null;
  if (!target) return ui.notifications.warn(game.i18n.localize("MWD.Warn.NoTarget"));

  if (variant === "fullHead") {
    const spent = await spendPlotPointFor(card.a.edgeActor ? await fromUuid(card.a.edgeActor) : null);
    if (!spent) return;
  }

  if (target.isOwner) await applyDamageAsOwner({ messageId: message.id, variant });
  else await emitToGM("applyDamage", { messageId: message.id, variant });
}

/** Spend a Plot Point for a character, or from the GM pool for NPCs. */
async function spendPlotPointFor(actor) {
  if (actor?.type === "character" && actor.hasPlayerOwner) {
    if (!actor.isOwner) return false;
    const { spendPlotPoint } = await import("../plot-points.mjs");
    return spendPlotPoint(actor, "head");
  }
  if (!game.user.isGM) {
    ui.notifications.warn(game.i18n.localize("MWD.Warn.GMOnly"));
    return false;
  }
  const { changeGMPool, getGMPool } = await import("../plot-points.mjs");
  if (getGMPool() < 1) {
    ui.notifications.warn(game.i18n.localize("MWD.Warn.NoPlotPoints"));
    return false;
  }
  await changeGMPool(-1);
  return true;
}

/** Runs on a client that owns the target (or the GM). */
export async function applyDamageAsOwner({ messageId, variant }) {
  const message = game.messages.get(messageId);
  const card = getCard(message);
  if (!card?.damage || card.applied) return;
  const dmg = card.damage;
  const target = await fromUuid(dmg.targetUuid);
  if (!target) return;
  const lines = [];

  if (dmg.kind === "personal") {
    if (target.type === "hardware") lines.push(...await damageDurability(target, dmg.personal.amount));
    else lines.push(...await damageCharacter(target, dmg.personal));
  } else if (target.type === "hardware") {
    const hits = dmg.hits.filter((h) => !h.blocked && h.location).map((h) => ({
      ...h, amount: h.head && dmg.headPending && variant !== "fullHead" ? 1 : h.amount
    }));
    lines.push(...await damageHardware(target, hits, { heat: dmg.heat, headHit: hits.some((h) => h.head) }));
    if (dmg.selfHits?.length && dmg.attackerUuid) {
      const attacker = await fromUuid(dmg.attackerUuid);
      if (attacker) {
        lines.push(`<b>${attacker.name}</b>:`);
        lines.push(...await damageHardware(attacker, dmg.selfHits, {}));
      }
    }
  }

  card.applied = true;
  await saveCard(message, card);
  await ChatMessage.implementation.create({
    content: `<div class="mwd-report"><h4>${game.i18n.format("MWD.Dmg.Report", { name: target.name })}</h4><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul></div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor: target })
  });
}

/* -------------------------------------------- */
/*  Characters                                  */
/* -------------------------------------------- */

/**
 * Damage a character: Armor first, then the Condition Monitor.
 * @param {Actor} actor
 * @param {object} hit {amount, type, fatigue, unarmoredBonus, ignoreArmor}
 */
export async function damageCharacter(actor, hit) {
  const lines = [];
  const armorItem = hit.ignoreArmor ? null : actor.system.armor;
  const armor = armorItem ? { value: armorItem.system.pips.value, reduction: armorItem.system.reduction } : null;
  let amount = hit.amount;
  if (!hit.fatigue && hit.unarmoredBonus && (!armor || armor.value <= 0)) amount += hit.unarmoredBonus;
  const result = personalDamage({ ...hit, amount }, armor, actor.system.adjust.damage);
  if (result.armor && armorItem) {
    await armorItem.update({ "system.pips.value": armorItem.system.pips.value - result.armor });
    lines.push(game.i18n.format("MWD.Dmg.ArmorLost", { n: result.armor, armor: armorItem.name }));
  }
  if (result.condition) lines.push(...await addCondition(actor, result.track, result.condition));
  if (!result.armor && !result.condition) lines.push(game.i18n.localize("MWD.Dmg.NoEffect"));
  return lines;
}

/** Mark boxes on a Condition Monitor track and handle Staggered, KIA and Knocked Out. */
export async function addCondition(actor, track, amount) {
  const lines = [];
  const sys = actor.system;
  const state = track === "physical" ? sys.physical : sys.fatigue;
  const wasStaggered = state.staggered;
  const newDamage = Math.min(state.capacity, state.damage + amount);
  const update = { [`system.condition.${track}.damage`]: newDamage };
  lines.push(game.i18n.format("MWD.Dmg.ConditionHit", { n: amount, track: game.i18n.localize(`MWD.CM.${track}`) }));
  let kiaTest = null;
  if (wasStaggered) {
    if (track === "physical") {
      const overflow = sys.condition.physical.overflow + 1;
      update["system.condition.physical.overflow"] = overflow;
      kiaTest = kiaDifficulty(overflow);
      lines.push(game.i18n.localize("MWD.Dmg.KIARisk"));
    } else {
      update["system.status.knockedOut"] = true;
      lines.push(game.i18n.localize("MWD.Dmg.KnockedOut"));
    }
  } else if (newDamage >= state.capacity) {
    lines.push(game.i18n.localize("MWD.Dmg.Staggered"));
  }
  await actor.update(update);
  if (kiaTest) {
    const { rollAttributeTest } = await import("../rolls.mjs");
    await rollAttributeTest(actor, ["edg", "edg"], { difficulty: kiaTest, modifier: 0, noWounds: true, label: game.i18n.localize("MWD.Roll.KIA") });
  }
  return lines;
}

/** MechWarrior damage (head hits, ammo explosions, falls): 3 Physical, then a CON Check. */
export async function damagePilot(hardware, amount, reason) {
  const pilot = hardware.system.pilotActor;
  if (!pilot) return [game.i18n.format("MWD.Dmg.PilotNoSheet", { n: amount, reason })];
  const lines = [game.i18n.format("MWD.Dmg.Pilot", { name: pilot.name, n: amount, reason })];
  if (pilot.isOwner) {
    lines.push(...await addCondition(pilot, "physical", Math.max(0, amount + pilot.system.adjust.damage)));
    await conCheck(pilot);
  } else {
    await emitToGM("pilotDamage", { pilotId: pilot.id, amount });
  }
  return lines;
}

/** Consciousness Check: raw 2D6 against the CON number of the last full row. */
export async function conCheck(pilot) {
  const target = pilot.system.physical.conTarget;
  if (!target) return null;
  const { rollD6 } = await import("../dice.mjs");
  const { roll, results } = await rollD6(2);
  const total = sum(results);
  const success = total >= target;
  if (!success) await pilot.update({ "system.status.unconscious": true });
  const card = { kind: "con", pilotUuid: pilot.uuid, dice: results, target, success, wil: pilot.system.attributes.wil };
  const content = await foundry.applications.handlebars.renderTemplate(
    `systems/${SYSTEM_ID}/templates/chat/con-card.hbs`, { ...card, name: pilot.name, total });
  return ChatMessage.implementation.create({
    content, rolls: [roll],
    speaker: ChatMessage.implementation.getSpeaker({ actor: pilot }),
    flags: { [SYSTEM_ID]: { con: card } }
  });
}

/* -------------------------------------------- */
/*  Hardware                                    */
/* -------------------------------------------- */

async function damageDurability(actor, amount) {
  const value = Math.max(0, actor.system.durability.value - amount);
  await actor.update({ "system.durability.value": value });
  const lines = [game.i18n.format("MWD.Dmg.Durability", { n: amount, left: value })];
  if (!value) lines.push(game.i18n.localize("MWD.Dmg.VehicleDisabled"));
  return lines;
}

/**
 * Apply hits to a piece of Hardware, then critical hits and their effects.
 * @param {Actor} actor  Hardware Actor
 * @param {object[]} hits [{location, amount, roll, head}]
 */
export async function damageHardware(actor, hits, { heat = 0, headHit = false } = {}) {
  const sys = actor.system;
  const lines = [];
  const unit = {
    type: sys.hwType,
    vtol: sys.vtol,
    destroyed: sys.status.destroyed,
    structure: { ...sys.structure },
    locations: foundry.utils.deepClone(sys._source.locations)
  };
  const { unit: after, events } = applyHardwareDamage(unit, hits);
  const update = {
    "system.locations": after.locations,
    "system.structure.value": after.structure.value
  };
  const crits = { ...sys.crits };
  let destroyed = after.destroyed;
  let heatAdd = sys.usesHeat ? heat : 0;
  let pilotDamage = 0;
  const pilotReasons = [];
  const destroyedGroups = [];
  const destroyedLocs = new Set(after.locations.filter((l) => l.destroyed).map((l) => l.key));

  for (const e of events) {
    switch (e.type) {
      case "armor": lines.push(game.i18n.format("MWD.Dmg.EvArmor", { n: e.amount, loc: loc(e.location) })); break;
      case "structure": lines.push(game.i18n.format("MWD.Dmg.EvStructure", { n: e.amount, loc: loc(e.location) })); break;
      case "transfer": lines.push(game.i18n.format("MWD.Dmg.EvTransfer", { n: e.amount, from: loc(e.from), to: loc(e.to) })); break;
      case "locationDestroyed": lines.push(game.i18n.format("MWD.Dmg.EvLocDestroyed", { loc: loc(e.location) })); break;
      case "fall": lines.push(game.i18n.localize("MWD.Dmg.EvFall")); update["system.status.prone"] = true; break;
      case "unitDestroyed": lines.push(game.i18n.localize("MWD.Dmg.EvUnitDestroyed")); break;
      case "motiveCheck": {
        const r = rollFormula("2d6");
        if (r >= 8) {
          crits.motive += 1;
          lines.push(game.i18n.format("MWD.Dmg.EvMotive", { r }));
        }
        break;
      }
      case "critCheck": {
        const r = rollFormula("2d6");
        if (r < 8) {
          lines.push(game.i18n.format("MWD.Dmg.EvNoCrit", { loc: loc(e.location), r }));
          break;
        }
        if (sys.hwType === "vehicle" && sys.vtol && e.location === "turret") break;
        const groups = actor.items.filter((i) => i.type === "weaponGroup" && !i.system.destroyed && !destroyedGroups.includes(i.id));
        const res = resolveCritical({ type: sys.hwType, location: e.location }, rollFormula, {
          ammo: (l) => sys.hwType === "mech" ? sys.ammo.includes(l) : sys.ammo.length > 0,
          weapon: (l) => groups.some((g) => g.system.locations.includes(l)),
          gyro: () => crits.gyro < 2,
          engine: () => crits.engine < 2,
          bomb: () => /bomb/i.test(sys.equipment) || groups.some((g) => /bomb/i.test(g.name))
        });
        lines.push(game.i18n.format("MWD.Dmg.EvCrit", { loc: loc(res.location), r, rolls: res.rolls.join(", ") }));
        const effect = await applyCritEffect(actor, res, { crits, groups, destroyedGroups, destroyedLocs, update });
        lines.push(effect.text);
        if (effect.destroyed) destroyed = true;
        if (effect.pilot) {
          pilotDamage += effect.pilot;
          pilotReasons.push(effect.text);
        }
        heatAdd += effect.heat ?? 0;
        break;
      }
    }
  }

  // Locations destroyed by ammo explosions.
  update["system.locations"] = update["system.locations"].map((l) => destroyedLocs.has(l.key)
    ? { ...l, destroyed: true, armor: { ...l.armor, value: 0 }, structure: { ...l.structure, value: 0 } } : l);
  update["system.crits"] = crits;
  if (destroyed) update["system.status.destroyed"] = true;
  if (heatAdd) {
    update["system.heat.value"] = sys.heat.value + heatAdd;
    if (heat) lines.push(game.i18n.format("MWD.Dmg.HeatOnTarget", { n: heat }));
  }
  await actor.update(update);

  // Weapon Groups in destroyed locations stop working.
  const lost = actor.items.filter((i) => i.type === "weaponGroup" && !i.system.destroyed
    && (destroyedGroups.includes(i.id) || (i.system.locations.length && i.system.locations.every((l) => destroyedLocs.has(l)))));
  if (lost.length) await actor.updateEmbeddedDocuments("Item", lost.map((i) => ({ _id: i.id, "system.destroyed": true })));

  if (headHit && sys.hwType === "mech") {
    pilotDamage += 3;
    pilotReasons.push(game.i18n.localize("MWD.Dmg.HeadHit"));
  }
  if (pilotDamage) lines.push(...await damagePilot(actor, pilotDamage, pilotReasons.join("; ")));
  return lines;
}

/** Apply one critical-hit effect. Returns a description and side effects. */
async function applyCritEffect(actor, res, ctx) {
  const sys = actor.system;
  const { crits, groups, destroyedGroups, destroyedLocs } = ctx;
  const t = (key, data = {}) => game.i18n.format(`MWD.Crit.${key}`, data);
  const destroyGroupAt = (l) => {
    const inLoc = groups.filter((g) => g.system.locations.includes(l) && !destroyedGroups.includes(g.id));
    const pick = inLoc.find((g) => !g.system.primary) ?? inLoc[0];
    if (pick) destroyedGroups.push(pick.id);
    return pick ? t("Weapon", { name: pick.name }) : t("None");
  };
  switch (res.effect) {
    case null:
    case undefined: return { text: t("None") };
    case "weapon": return { text: destroyGroupAt(res.location) };
    case "noseWeapon": return { text: destroyGroupAt("nose") };
    case "rightWingWeapon": return { text: destroyGroupAt("rightWing") };
    case "leftWingWeapon": return { text: destroyGroupAt("leftWing") };
    case "gyro":
      crits.gyro += 1;
      return { text: t(crits.gyro >= 2 ? "Gyro2" : "Gyro") };
    case "engine":
      crits.engine += 1;
      return crits.engine >= 2 ? { text: t("Engine2"), destroyed: true } : { text: t("Engine") };
    case "legMove":
      crits.legs += 1;
      return { text: t("Leg") };
    case "ammo":
      if (sys.hwType === "mech" && res.location !== "torso") {
        destroyedLocs.add(res.location);
        return { text: t("AmmoLoc", { loc: loc(res.location) }), pilot: 3 };
      }
      return { text: t("AmmoUnit"), destroyed: true, pilot: 3 };
    case "ammoAero":
      return { text: t("AmmoUnit"), destroyed: true, pilot: 3 };
    case "crewHit": return { text: t("CrewHit"), pilot: 3 };
    case "crewStunned": return { text: t("CrewStunned") };
    case "motive":
      crits.motive += 1;
      return { text: t("Motive") };
    case "moveMinus1":
      crits.movement += 1;
      return { text: t("Move1") };
    case "avionics":
      crits.avionics += 1;
      return { text: t("Avionics") };
    case "fuelTank": {
      const r = rollFormula("2d6");
      return r >= 10 ? { text: t("FuelBoom", { r }), destroyed: true } : { text: t("FuelOk", { r }) };
    }
    case "aeroEngine":
      crits.engine += 1;
      crits.movement += 1;
      return crits.engine >= 2 ? { text: t("Engine2"), destroyed: true } : { text: t("AeroEngine"), heat: 2 };
    case "bomb": return { text: t("Bomb") };
    case "cockpit": return { text: t("Cockpit"), pilot: 3 };
    default: return { text: res.effect };
  }
}

/** A 'Mech falls: Punch damage to a random location and a Piloting Test to protect the pilot. */
export async function fall(actor) {
  const { physicalDamage } = await import("../rules/hardware.mjs");
  const dmg = physicalDamage("punch", { tonnage: actor.system.tonnage }).damage;
  const l = rollLocation(actor);
  const lines = [game.i18n.format("MWD.Dmg.FallHit", { n: dmg, loc: loc(l.location) })];
  lines.push(...await damageHardware(actor, [{ location: l.location, amount: dmg, roll: l.roll }]));
  await actor.update({ "system.status.prone": true });
  await ChatMessage.implementation.create({
    content: `<div class="mwd-report"><h4>${game.i18n.format("MWD.Dmg.Fall", { name: actor.name })}</h4><ul>${lines.map((x) => `<li>${x}</li>`).join("")}</ul></div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor })
  });
  const { rollCrewTest } = await import("../rolls.mjs");
  await rollCrewTest(actor, "piloting", { difficulty: "average", label: game.i18n.localize("MWD.Roll.FallPilot"), failAction: "pilotDamage" });
}
