/**
 * Dialogs and roll cards for Tests, Personal Combat and 'Mech-Scale Combat.
 */
import { MWD } from "./config.mjs";
import { rollD6, signed } from "./dice.mjs";
import { postCard } from "./chat/card.mjs";
import {
  rangeModifier, rangeLabel, mechRangeFromSpaces, personalRangeFromSpaces, heatAttackModifier, physicalDamage
} from "./rules/hardware.mjs";
import { meleeDamageBonus } from "./rules/condition.mjs";

const { DialogV2 } = foundry.applications.api;
const i18n = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

/** Show a form dialog and return its data, or null if closed. */
async function formDialog(title, content, okLabel = "MWD.Roll.Roll") {
  return DialogV2.prompt({
    window: { title },
    classes: ["mwd-dialog"],
    content: `<div class="mwd-form">${content}</div>`,
    ok: {
      label: i18n(okLabel),
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    },
    rejectClose: false
  });
}

function selectField(name, label, options, selected) {
  const opts = Object.entries(options).map(([value, text]) =>
    `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(text)}</option>`).join("");
  return `<div class="form-group"><label>${esc(label)}</label><select name="${name}">${opts}</select></div>`;
}

function numberField(name, label, value = 0) {
  return `<div class="form-group"><label>${esc(label)}</label><input type="number" name="${name}" value="${value}" step="1"></div>`;
}

function checkField(name, label, checked = false) {
  return `<div class="form-group"><label>${esc(label)}</label><input type="checkbox" name="${name}" ${checked ? "checked" : ""}></div>`;
}

function difficultyOptions() {
  return Object.fromEntries(Object.entries(MWD.difficulties).map(([k, v]) => [k, `${i18n(v.label)} (${v.dice}D6)`]));
}

/** First token this user is targeting, and its Actor. */
export function currentTarget() {
  const token = game.user.targets.first() ?? null;
  return token ? { token, actor: token.actor } : { token: null, actor: null };
}

/** Grid spaces between two tokens (0 when adjacent), or null without a scene. */
function spacesBetween(a, b) {
  if (!a || !b || !canvas?.grid) return null;
  try {
    const path = canvas.grid.measurePath([a.center, b.center]);
    return Math.max(0, (path.spaces ?? Math.round(path.distance / canvas.grid.distance)) - 1);
  } catch {
    return null;
  }
}

/** Character who can spend Edge for a roll (characters, or the pilot of a unit). */
function edgeActorFor(actor) {
  if (!actor) return null;
  if (actor.type === "hardware") return actor.system.pilotActor?.uuid ?? null;
  return actor.uuid;
}

/** Common roll modifiers of a character: wounds and the sheet's extra modifier. */
function characterParts(actor, { noWounds = false } = {}) {
  const parts = [];
  if (!noWounds && actor.system.woundModifier) parts.push({ label: i18n("MWD.Mod.Wounds"), value: actor.system.woundModifier });
  if (actor.system.adjust.rolls) parts.push({ label: i18n("MWD.Mod.Sheet"), value: actor.system.adjust.rolls });
  return parts;
}

const total = (parts) => parts.reduce((s, p) => s + (Number(p.value) || 0), 0);

/** The opposing side of a Test: the GM's 2D6/3D6/4D6. */
async function difficultySide(difficulty) {
  const diff = MWD.difficulties[difficulty] ?? MWD.difficulties.average;
  const { roll, results } = await rollD6(diff.dice);
  return {
    side: { name: `${i18n("MWD.Roll.Difficulty")}: ${i18n(diff.label)}`, bonus: 0, parts: [], dice: results, edgeActor: null, gm: true },
    roll
  };
}

/* -------------------------------------------- */
/*  Tests                                       */
/* -------------------------------------------- */

/**
 * Skill Test from a skill Item, or untrained from a skill key.
 * @param {Actor} actor character
 * @param {Item|string} skill skill Item or skill key
 */
export async function rollSkillTest(actor, skill, { difficulty = null, modifier = null, label = null, failAction = null, hardwareUuid = null } = {}) {
  const isItem = typeof skill !== "string";
  const key = isItem ? skill.system.key : skill;
  const attr = isItem ? skill.system.attribute : (MWD.skills[key] ?? "int");
  const name = isItem ? skill.name : i18n(`MWD.Skill.${key}`);
  if (difficulty === null) {
    const data = await formDialog(i18n("MWD.Roll.TestTitle", { name }),
      selectField("difficulty", i18n("MWD.Roll.Difficulty"), difficultyOptions(), "average")
      + numberField("modifier", i18n("MWD.Roll.Modifier"), 0));
    if (!data) return null;
    difficulty = data.difficulty;
    modifier = data.modifier;
  }
  const parts = [{ label: i18n(MWD.attributes[attr]), value: actor.system.attributes[attr] }];
  if (isItem) parts.unshift({ label: name, value: skill.system.rating });
  parts.push(...characterParts(actor));
  if (modifier) parts.push({ label: i18n("MWD.Roll.Modifier"), value: Number(modifier) });
  const untrained = !isItem;
  const { side: b, roll: rollB } = await difficultySide(difficulty);
  const { roll, results } = await rollD6(2);
  return postCard({
    kind: "test",
    title: label ?? i18n("MWD.Roll.TestTitle", { name }),
    subtitle: untrained ? i18n("MWD.Roll.Untrained") : null,
    a: { name: actor.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(actor) },
    b,
    autoFail: untrained && difficulty === "hard" ? "MWD.Chat.UntrainedHard" : null,
    failAction, hardwareUuid
  }, { rolls: [roll, rollB], speaker: ChatMessage.implementation.getSpeaker({ actor }) });
}

/** Attribute-only Test: two Attributes added together (or one added to itself). */
export async function rollAttributeTest(actor, attrs, { difficulty = null, modifier = null, noWounds = false, label = null } = {}) {
  const name = attrs.map((a) => i18n(MWD.attributes[a])).join(" + ");
  if (difficulty === null) {
    const data = await formDialog(i18n("MWD.Roll.TestTitle", { name }),
      selectField("difficulty", i18n("MWD.Roll.Difficulty"), difficultyOptions(), "average")
      + numberField("modifier", i18n("MWD.Roll.Modifier"), 0));
    if (!data) return null;
    difficulty = data.difficulty;
    modifier = data.modifier;
  }
  const parts = attrs.map((a) => ({ label: i18n(MWD.attributes[a]), value: actor.system.attributes[a] }));
  parts.push(...characterParts(actor, { noWounds }));
  if (modifier) parts.push({ label: i18n("MWD.Roll.Modifier"), value: Number(modifier) });
  const { side: b, roll: rollB } = await difficultySide(difficulty);
  const { roll, results } = await rollD6(2);
  return postCard({
    kind: "test",
    title: label ?? i18n("MWD.Roll.TestTitle", { name }),
    a: { name: actor.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(actor) },
    b
  }, { rolls: [roll, rollB], speaker: ChatMessage.implementation.getSpeaker({ actor }) });
}

/** Ask which Attribute-only Test to roll. */
export async function attributeTestDialog(actor) {
  const attrs = Object.fromEntries(Object.entries(MWD.attributes).map(([k, v]) => [k, i18n(v)]));
  const common = Object.fromEntries([["", "—"], ...Object.keys(MWD.attributeTests).map((k) => [k, i18n(`MWD.AttrTest.${k}`)])]);
  const data = await formDialog(i18n("MWD.Roll.AttributeTest"),
    selectField("preset", i18n("MWD.Roll.Common"), common, "")
    + selectField("a1", i18n("MWD.Roll.Attribute1"), attrs, "rfl")
    + selectField("a2", i18n("MWD.Roll.Attribute2"), attrs, "rfl")
    + selectField("difficulty", i18n("MWD.Roll.Difficulty"), difficultyOptions(), "average")
    + numberField("modifier", i18n("MWD.Roll.Modifier"), 0));
  if (!data) return null;
  const pair = MWD.attributeTests[data.preset] ?? [data.a1, data.a2];
  return rollAttributeTest(actor, pair, { difficulty: data.difficulty, modifier: data.modifier });
}

/** Ask which untrained skill to use (Attribute only; Hard Tests fail). */
export async function untrainedTestDialog(actor) {
  const skills = Object.fromEntries(Object.keys(MWD.skills).map((k) => [k, `${i18n(`MWD.Skill.${k}`)} (${i18n(MWD.attributes[MWD.skills[k]])})`]));
  const data = await formDialog(i18n("MWD.Roll.Untrained"),
    selectField("skill", i18n("MWD.Sheet.Skill"), skills, "perception")
    + selectField("difficulty", i18n("MWD.Roll.Difficulty"), difficultyOptions(), "average")
    + numberField("modifier", i18n("MWD.Roll.Modifier"), 0));
  if (!data) return null;
  return rollSkillTest(actor, data.skill, { difficulty: data.difficulty, modifier: data.modifier });
}

/** Gunnery or Piloting Test of a unit's crew (falls, standing up, ejecting...). */
export async function rollCrewTest(hardware, key, { difficulty = null, label = null, failAction = null } = {}) {
  const pilot = hardware.system.pilotActor;
  const sys = hardware.system;
  let modifier = 0;
  if (difficulty === null) {
    const data = await formDialog(label ?? i18n(`MWD.Skill.${key}`),
      selectField("difficulty", i18n("MWD.Roll.Difficulty"), difficultyOptions(), "average")
      + numberField("modifier", i18n("MWD.Roll.Modifier"), 0));
    if (!data) return null;
    difficulty = data.difficulty;
    label = label ?? i18n(`MWD.Skill.${key}`);
    modifier = Number(data.modifier) || 0;
  }
  const crew = sys.crewBonus(key);
  const parts = [{ label: i18n(`MWD.Skill.${key}`), value: crew.bonus }];
  if (crew.wound) parts.push({ label: i18n("MWD.Mod.Wounds"), value: crew.wound });
  if (crew.extra) parts.push({ label: i18n("MWD.Mod.Sheet"), value: crew.extra });
  if (key === "piloting" && sys.hwType === "mech" && sys.crits.gyro) parts.push({ label: i18n("MWD.Mod.Gyro"), value: -2 });
  if (key === "piloting" && sys.hwType === "aerospace" && sys.crits.avionics) parts.push({ label: i18n("MWD.Mod.Avionics"), value: -2 * sys.crits.avionics });
  if (modifier) parts.push({ label: i18n("MWD.Roll.Modifier"), value: modifier });
  const autoFail = (sys.status.shutdown || pilot?.system.status.unconscious) ? "MWD.Chat.AutoFailCrew" : null;
  const { side: b, roll: rollB } = await difficultySide(difficulty);
  const { roll, results } = await rollD6(2);
  return postCard({
    kind: "test",
    title: label ?? i18n(`MWD.Skill.${key}`),
    subtitle: hardware.name,
    a: { name: pilot?.name ?? hardware.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(hardware) },
    b,
    autoFail,
    failAction,
    hardwareUuid: hardware.uuid
  }, { rolls: [roll, rollB], speaker: ChatMessage.implementation.getSpeaker({ actor: hardware }) });
}

/* -------------------------------------------- */
/*  Personal Combat                             */
/* -------------------------------------------- */

/** Defense side of a Personal Combat attack. */
async function personalDefense(target) {
  if (!target) return null;
  const parts = [];
  if (target.type === "hardware") {
    const pilot = target.system.pilotActor;
    const rfl = pilot ? pilot.system.attributes.rfl : target.system.crew.rfl;
    const piloting = pilot?.system.findSkill("piloting", target.system.specialty);
    const viaPiloting = piloting ? piloting.system.rating + rfl : 0;
    if (viaPiloting > rfl * 2) parts.push({ label: i18n("MWD.Skill.piloting"), value: viaPiloting });
    else parts.push({ label: i18n("MWD.Roll.RflRfl"), value: rfl * 2 });
    if (pilot?.system.woundModifier) parts.push({ label: i18n("MWD.Mod.Wounds"), value: pilot.system.woundModifier });
  } else {
    parts.push({ label: i18n("MWD.Roll.RflRfl"), value: target.system.attributes.rfl * 2 });
    parts.push(...characterParts(target));
  }
  const { roll, results } = await rollD6(2);
  return {
    side: { name: target.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(target) },
    roll
  };
}

/** Attack with a personal weapon. */
export async function personalAttack(actor, weapon) {
  const w = weapon.system;
  const { token: targetToken, actor: target } = currentTarget();
  const myToken = actor.getActiveTokens()[0] ?? null;
  const spaces = spacesBetween(myToken, targetToken);
  const autoRange = spaces === null ? (w.isMelee ? "close" : "near") : personalRangeFromSpaces(spaces);
  const ranges = Object.fromEntries(MWD.personalRanges.map((r) => [r, `${i18n(`MWD.Range.${r}`)} (${rangeLabel(w.ranges[r])})`]));
  const data = await formDialog(i18n("MWD.Roll.AttackTitle", { name: weapon.name }),
    `<p class="mwd-target">${i18n("MWD.Roll.Target")}: <b>${esc(target?.name ?? i18n("MWD.Roll.NoTarget"))}</b></p>`
    + selectField("range", i18n("MWD.Roll.Range"), ranges, autoRange)
    + numberField("modifier", i18n("MWD.Roll.Modifier"), 0)
    + (target?.type === "hardware" ? checkField("stationary", i18n("MWD.Roll.Stationary")) : ""), "MWD.Roll.Attack");
  if (!data) return null;
  const rangeMod = rangeModifier(w.ranges, data.range);
  if (rangeMod === null) return ui.notifications.warn(i18n("MWD.Warn.OutOfRange"));

  const sb = actor.system.skillBonus(w.skill);
  const parts = [{ label: sb.skill?.name ?? `${i18n(`MWD.Skill.${w.skill}`)} (${i18n("MWD.Roll.Untrained")})`, value: sb.bonus }];
  if (rangeMod) parts.push({ label: i18n("MWD.Mod.Range"), value: rangeMod });
  parts.push(...characterParts(actor));
  if (data.modifier) parts.push({ label: i18n("MWD.Roll.Modifier"), value: Number(data.modifier) });

  const defense = data.stationary ? null : await personalDefense(target);
  const { roll, results } = await rollD6(2);
  const amount = w.damage + (w.isMelee ? meleeDamageBonus(actor.system.attributes.str) : 0);
  return postCard({
    kind: "personal",
    title: i18n("MWD.Roll.AttackTitle", { name: weapon.name }),
    subtitle: `${i18n(`MWD.Range.${data.range}`)} · ${i18n("MWD.Sheet.Damage")} ${amount}${w.fatigue ? "F" : ""}${w.type ? ` (${w.type})` : ""}`,
    a: { name: actor.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(actor) },
    b: defense?.side ?? null,
    damageSpec: target ? {
      kind: "personal", amount, type: w.type, fatigue: w.fatigue, unarmoredBonus: w.unarmoredBonus, targetUuid: target.uuid
    } : null
  }, { rolls: [roll, defense?.roll].filter(Boolean), speaker: ChatMessage.implementation.getSpeaker({ actor }) });
}

/* -------------------------------------------- */
/*  'Mech-Scale Combat                          */
/* -------------------------------------------- */

const TERRAIN = { none: 0, lightWoods: -1, heavyWoods: -2, shallowWater: -1, deepWater: -2, cover: -1 };

function terrainOptions() {
  return Object.fromEntries(Object.entries(TERRAIN).map(([k, v]) => [k, `${i18n(`MWD.Terrain.${k}`)}${v ? ` (${v})` : ""}`]));
}

/** Modifiers shared by ranged and physical attacks. */
function mechSharedParts(hardware, target, data) {
  const parts = [];
  const crew = hardware.system.crewBonus(data.skill);
  parts.push({ label: i18n(`MWD.Skill.${data.skill}`), value: crew.bonus });
  if (crew.wound) parts.push({ label: i18n("MWD.Mod.Wounds"), value: crew.wound });
  if (crew.extra) parts.push({ label: i18n("MWD.Mod.Sheet"), value: crew.extra });
  if (target?.type === "hardware") {
    const speed = hardware.system.maxMovement - target.system.maxMovement;
    if (speed) parts.push({ label: i18n("MWD.Mod.Speed"), value: speed });
    const pilot = target.system.pilotActor;
    if (target.system.status.shutdown || pilot?.system.status.unconscious) parts.push({ label: i18n("MWD.Mod.Helpless"), value: 2 });
  }
  if (TERRAIN[data.terrain]) parts.push({ label: i18n(`MWD.Terrain.${data.terrain}`), value: TERRAIN[data.terrain] });
  if (data.modifier) parts.push({ label: i18n("MWD.Roll.Modifier"), value: Number(data.modifier) });
  return { parts, crew };
}

/** Defense of a unit: 2D6 + Piloting + RFL (or RFL alone). */
async function mechDefense(target) {
  if (!target) return null;
  const parts = [];
  if (target.type === "hardware") {
    const d = target.system.defenseBonus();
    parts.push({ label: i18n("MWD.Skill.piloting"), value: d.bonus });
    if (d.wound) parts.push({ label: i18n("MWD.Mod.Wounds"), value: d.wound });
  } else {
    // A character on foot defends with RFL + RFL.
    parts.push({ label: i18n("MWD.Roll.RflRfl"), value: target.system.attributes.rfl * 2 });
    parts.push(...characterParts(target));
  }
  const { roll, results } = await rollD6(2);
  return { side: { name: target.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(target) }, roll };
}

function checkCanAct(hardware) {
  const s = hardware.system;
  if (s.status.destroyed) return ui.notifications.warn(i18n("MWD.Warn.Destroyed")), false;
  if (s.status.shutdown) return ui.notifications.warn(i18n("MWD.Warn.Shutdown")), false;
  if (s.pilotActor?.system.status.unconscious) return ui.notifications.warn(i18n("MWD.Warn.Unconscious")), false;
  return true;
}

/** Fire a Primary Weapon or Weapon Group. */
export async function rangedAttack(hardware, group) {
  const g = group.system;
  if (g.destroyed) return ui.notifications.warn(i18n("MWD.Warn.GroupDestroyed"));
  if (!checkCanAct(hardware)) return null;
  const { token: targetToken, actor: target } = currentTarget();
  const spaces = spacesBetween(hardware.getActiveTokens()[0], targetToken);
  const disengaged = target?.type === "hardware" && target.system.status.disengaged;
  const autoRange = disengaged ? "long" : (spaces === null ? "medium" : mechRangeFromSpaces(spaces));
  const ranges = Object.fromEntries(MWD.mechRanges.map((r) => [r, `${i18n(`MWD.Range.${r}`)} (${rangeLabel(g.ranges[r])})`]));
  const jumped = hardware.system.status.jumping;

  const data = await formDialog(i18n("MWD.Roll.AttackTitle", { name: group.name }),
    `<p class="mwd-target">${i18n("MWD.Roll.Target")}: <b>${esc(target?.name ?? i18n("MWD.Roll.NoTarget"))}</b>${disengaged ? ` · ${i18n("MWD.Status.disengaged")}` : ""}</p>`
    + selectField("range", i18n("MWD.Roll.Range"), ranges, autoRange)
    + selectField("terrain", i18n("MWD.Roll.Terrain"), terrainOptions(), "none")
    + (jumped ? checkField("tactical", i18n("MWD.Roll.TacticalTarget"), true) : "")
    + numberField("modifier", i18n("MWD.Roll.Modifier"), 0), "MWD.Roll.Fire");
  if (!data) return null;
  const rangeMod = rangeModifier(g.ranges, data.range);
  if (rangeMod === null) return ui.notifications.warn(i18n("MWD.Warn.OutOfRange"));

  const { parts, crew } = mechSharedParts(hardware, target, { ...data, skill: "gunnery" });
  if (rangeMod) parts.splice(1, 0, { label: i18n("MWD.Mod.Range"), value: rangeMod });
  const heatMod = hardware.system.usesHeat ? heatAttackModifier(hardware.system.heat.value) : 0;
  if (heatMod) parts.push({ label: i18n("MWD.Mod.Heat"), value: heatMod });
  if (jumped) parts.push({ label: i18n("MWD.Mod.Tactical"), value: data.tactical ? 1 : -1 });
  if (target?.type === "hardware" && target.system.status.jumped) parts.push({ label: i18n("MWD.Mod.TargetJumped"), value: -1 });

  const defense = await mechDefense(target);
  const { roll, results } = await rollD6(2);

  // Firing makes heat whether it hits or not.
  if (hardware.system.usesHeat && g.heat) {
    await hardware.update({ "system.heat.value": hardware.system.heat.value + g.heat });
  }

  const pilot = crew.pilot;
  return postCard({
    kind: "ranged",
    title: i18n("MWD.Roll.AttackTitle", { name: group.name }),
    subtitle: `${hardware.name} · ${i18n(`MWD.Range.${data.range}`)} · ${g.damageLabel}${g.maxDamage !== null ? ` (${i18n("MWD.Sheet.Max")} ${g.maxDamage})` : ""}`,
    a: { name: pilot?.name ?? hardware.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(hardware) },
    b: defense?.side ?? null,
    requireNatural: disengaged ? 11 : null,
    damageSpec: {
      kind: "ranged", base: g.damage, missiles: g.missiles, max: g.maxDamage, inferno: g.inferno, targetHeat: g.targetHeat,
      primary: g.primary, attackerIsPC: !!(pilot?.type === "character" && pilot.hasPlayerOwner),
      ignoreLegs: data.terrain === "cover", targetUuid: target?.uuid ?? null
    }
  }, { rolls: [roll, defense?.roll].filter(Boolean), speaker: ChatMessage.implementation.getSpeaker({ actor: hardware }) });
}

/** Physical attack (punch, kick, charge...). */
export async function physicalAttack(hardware) {
  if (!checkCanAct(hardware)) return null;
  const sys = hardware.system;
  const { actor: target } = currentTarget();
  const kinds = sys.hwType === "mech"
    ? ["punch", "kick", ...(sys.melee === "hatchet" ? ["hatchet"] : []), "push", "charge", "dfa"]
    : ["ram"];
  const kindOptions = Object.fromEntries(kinds.map((k) => {
    const label = sys.melee === "sword" && k === "punch" ? i18n("MWD.Phys.sword") : i18n(MWD.physicalAttacks[k]);
    return [k, label];
  }));
  const data = await formDialog(i18n("MWD.Roll.Physical"),
    `<p class="mwd-target">${i18n("MWD.Roll.Target")}: <b>${esc(target?.name ?? i18n("MWD.Roll.NoTarget"))}</b></p>`
    + `<p class="mwd-hint">${i18n("MWD.Roll.PhysicalHint")}</p>`
    + selectField("attack", i18n("MWD.Roll.PhysicalKind"), kindOptions, kinds[0])
    + numberField("movement", i18n("MWD.Roll.MovementSpent"), sys.maxMovement)
    + selectField("terrain", i18n("MWD.Roll.Terrain"), terrainOptions(), "none")
    + numberField("modifier", i18n("MWD.Roll.Modifier"), 0), "MWD.Roll.Attack");
  if (!data) return null;
  const { parts, crew } = mechSharedParts(hardware, target, { ...data, skill: "piloting" });
  const defense = await mechDefense(target);
  const { roll, results } = await rollD6(2);
  const dmg = physicalDamage(data.attack, {
    tonnage: sys.tonnage, movement: data.movement, targetTonnage: target?.system?.tonnage ?? 0
  });
  return postCard({
    kind: "physical",
    title: `${kindOptions[data.attack]}`,
    subtitle: `${hardware.name} · ${i18n("MWD.Sheet.Damage")} ${dmg.damage}${dmg.self ? ` · ${i18n("MWD.Roll.SelfDamage")} ${dmg.self}` : ""}`,
    a: { name: crew.pilot?.name ?? hardware.name, bonus: total(parts), parts, dice: results, edgeActor: edgeActorFor(hardware) },
    b: defense?.side ?? null,
    hardwareUuid: hardware.uuid,
    damageSpec: {
      kind: "physical", attack: data.attack, damage: dmg.damage, self: dmg.self, selfLegs: dmg.selfLegs,
      attackerUuid: hardware.uuid, targetUuid: target?.uuid ?? null
    }
  }, { rolls: [roll, defense?.roll].filter(Boolean), speaker: ChatMessage.implementation.getSpeaker({ actor: hardware }) });
}

export { signed };
