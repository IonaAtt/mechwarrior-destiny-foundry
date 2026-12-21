/**
 * Tabletop Integration: playing a Total Warfare / Alpha Strike battle with a
 * MechWarrior: Destiny character. The battle itself is played with the TW/AS
 * rules (on the table, or in Foundry with the TW record of the unit); this
 * module keeps the character side (TW skills, Plot Points, pilot damage,
 * Special Pilot Abilities, Battle XP, Fame) and rolls the TW dice that the
 * Special Pilot Abilities change.
 */
import { MWD, SYSTEM_ID } from "./config.mjs";
import { rollD6, sum, signed, d6 } from "./dice.mjs";
import { emitToGM, registerSocketHandler } from "./socket.mjs";
import { addCondition, damageHardware } from "./chat/damage.mjs";
import { rollSkillTest } from "./rolls.mjs";
import { locationForRoll } from "./rules/hardware.mjs";
import * as TT from "./rules/tabletop.mjs";
import { SPAS, spaHas } from "./rules/spas.mjs";

const { DialogV2 } = foundry.applications.api;
const i18n = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const CARD_TEMPLATE = `systems/${SYSTEM_ID}/templates/chat/tw-card.hbs`;

/* -------------------------------------------- */
/*  Small form helpers                          */
/* -------------------------------------------- */

async function formDialog(title, content, okLabel = "MWD.Roll.Roll") {
  return DialogV2.prompt({
    window: { title },
    classes: ["mwd-dialog"],
    position: { width: 460 },
    content: `<div class="mwd-form">${content}</div>`,
    ok: {
      label: i18n(okLabel),
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    },
    rejectClose: false
  });
}

const options = (entries, selected) => Object.entries(entries).map(([v, t]) =>
  `<option value="${esc(v)}" ${String(v) === String(selected) ? "selected" : ""}>${esc(t)}</option>`).join("");
const select = (name, label, entries, selected) =>
  `<div class="form-group"><label>${esc(label)}</label><select name="${name}">${options(entries, selected)}</select></div>`;
const number = (name, label, value = 0, extra = "") =>
  `<div class="form-group"><label>${esc(label)}</label><input type="number" name="${name}" value="${value}" step="1" ${extra}></div>`;
const check = (name, label, checked = false) =>
  `<div class="form-group"><label>${esc(label)}</label><input type="checkbox" name="${name}" ${checked ? "checked" : ""}></div>`;
const hint = (text) => `<p class="mwd-hint">${text}</p>`;

/** Character behind a roll: the actor itself, or the pilot of a unit. */
function pilotOf(actor) {
  if (!actor) return null;
  if (actor.type === "hardware") return actor.system.pilotActor;
  return actor;
}

/** Linked unit of a character (the first one they pilot). */
function unitOf(actor) {
  if (!actor) return null;
  if (actor.type === "hardware") return actor;
  return actor.pilotedHardware?.[0] ?? null;
}

/** Active SPA (not lost to pilot damage) of the character with this key. */
function spa(pilot, key) {
  return pilot?.system.spa?.(key) ?? null;
}

/** Active SPAs of the character that do something for this kind of roll. */
function spasWith(pilot, auto) {
  return (pilot?.system.tw?.activeSpas ?? []).filter((i) => spaHas(i.system, auto));
}

export const spaName = (key) => i18n(`MWD.SPA.${key}.name`);

/* -------------------------------------------- */
/*  Settings: the GM's Plot Point pool for TW   */
/* -------------------------------------------- */

export function registerTabletopSettings() {
  game.settings.register(SYSTEM_ID, "gmPlotPointsTW", {
    name: "MWD.TW.GMPool",
    scope: "world",
    config: false,
    type: Number,
    default: TT.TW_PLOT.gmStart,
    onChange: () => ui.actors?.render()
  });
  registerSocketHandler("gmPoolTW", ({ delta }) => changeTWGMPool(delta));
  registerSocketHandler("saveTWCard", async ({ messageId, card }) => {
    const message = game.messages.get(messageId);
    if (message) await writeCard(message, card);
  });
}

export const getTWGMPool = () => game.settings.get(SYSTEM_ID, "gmPlotPointsTW");

export async function changeTWGMPool(delta) {
  if (!game.user.isGM) return emitToGM("gmPoolTW", { delta });
  return game.settings.set(SYSTEM_ID, "gmPlotPointsTW", Math.max(0, getTWGMPool() + delta));
}

/* -------------------------------------------- */
/*  Starting and ending a battle                 */
/* -------------------------------------------- */

/**
 * New TW/AS battle (GM): every character starts with Plot Points equal to
 * their Edge (max 5), Lucky rerolls come back, the GM pool goes to 0.
 */
export async function startBattle() {
  if (!game.user.isGM) return;
  const ok = await DialogV2.confirm({
    window: { title: i18n("MWD.TW.StartBattle") },
    content: `<p>${i18n("MWD.TW.StartBattleText")}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  for (const actor of game.actors.filter((a) => a.type === "character")) {
    await actor.update({
      "system.tabletop.plotPoints": TT.startingPlotPoints(actor.system.attributes.edg),
      "system.tabletop.improved": false
    });
    const lucky = actor.items.filter((i) => i.type === "spa" && i.system.key === "lucky");
    if (lucky.length) {
      await actor.updateEmbeddedDocuments("Item", lucky.map((i) => ({ _id: i.id, "system.uses.value": i.system.cp, "system.uses.max": i.system.cp })));
    }
  }
  await game.settings.set(SYSTEM_ID, "gmPlotPointsTW", TT.TW_PLOT.gmStart);
  ui.notifications.info(i18n("MWD.TW.StartBattleDone"));
}

/* -------------------------------------------- */
/*  Plot Points in TW/AS games                  */
/* -------------------------------------------- */

/** Spend TW Plot Points (one per situation; the GM gains one per expenditure). */
export async function spendTWPlot(actor, use, { quiet = false } = {}) {
  const def = TT.TW_PLOT_USES[use] ?? {};
  const cost = def.cost ?? 1;
  const have = actor.system.tabletop.plotPoints;
  if (have < cost) {
    ui.notifications.warn(i18n("MWD.Warn.NoPlotPoints"));
    return false;
  }
  await actor.update({ "system.tabletop.plotPoints": have - cost });
  await changeTWGMPool(1);
  if (!quiet) {
    await ChatMessage.implementation.create({
      content: `<div class="mwd-report"><b>${i18n("MWD.TW.PlotSpent", { name: esc(actor.name), n: cost })}</b>: ${i18n(`MWD.TW.Plot.${use}.name`)}
        <div class="mwd-hint">${i18n(`MWD.TW.Plot.${use}.text`)}</div></div>`,
      speaker: ChatMessage.implementation.getSpeaker({ actor })
    });
  }
  return true;
}

/** Dialog: spend a TW Plot Point. */
export async function twPlotDialog(actor) {
  const groups = { defensive: [], offensive: [], neutral: [] };
  for (const [key, def] of Object.entries(TT.TW_PLOT_USES)) {
    const extra = [def.self ? i18n("MWD.TW.SelfOnly") : "", def.cost ? i18n("MWD.TW.CostN", { n: def.cost }) : ""].filter(Boolean).join(", ");
    groups[def.group].push(`<option value="${key}">${i18n(`MWD.TW.Plot.${key}.name`)}${extra ? ` (${extra})` : ""}</option>`);
  }
  const opts = Object.entries(groups).map(([g, list]) => `<optgroup label="${i18n(`MWD.TW.PlotGroup.${g}`)}">${list.join("")}</optgroup>`).join("");
  const data = await formDialog(i18n("MWD.TW.SpendPlot"),
    `<p>${i18n("MWD.Plot.Have", { n: actor.system.tabletop.plotPoints })}</p>
     <div class="form-group"><label>${i18n("MWD.Plot.What")}</label><select name="use">${opts}</select></div>
     ${hint(i18n("MWD.TW.OnePerSituation"))}`, "MWD.Plot.Spend");
  if (data) await spendTWPlot(actor, data.use);
}

/** GM: spend from the TW pool. */
export async function gmTWPlotDialog() {
  if (!game.user.isGM) return;
  const opts = Object.fromEntries(TT.TW_GM_PLOT_USES.map((u) => [u, i18n(`MWD.TW.Plot.${u}.name`)]));
  const data = await formDialog(i18n("MWD.TW.GMSpend"),
    `<p>${i18n("MWD.TW.GMPoolHave", { n: getTWGMPool() })}</p>${select("use", i18n("MWD.Plot.What"), opts, "reroll")}${hint(i18n("MWD.TW.GMRules"))}`,
    "MWD.Plot.Spend");
  if (!data) return;
  if (getTWGMPool() < 1) return ui.notifications.warn(i18n("MWD.Warn.NoPlotPoints"));
  await changeTWGMPool(-1);
  await ChatMessage.implementation.create({
    content: `<div class="mwd-report"><b>${i18n("MWD.TW.GMSpent")}</b>: ${i18n(`MWD.TW.Plot.${data.use}.name`)}</div>`
  });
}

/* -------------------------------------------- */
/*  TW roll cards                               */
/* -------------------------------------------- */

/** Result of a TW card from its dice. */
function cardResult(card) {
  const natural = sum(card.dice);
  const total = natural + (card.boost ?? 0);
  if (card.target === null || card.target === undefined) return { natural, total, success: null };
  return { natural, total, success: TT.twSuccess(total, card.target) };
}

async function renderTWCard(card) {
  const result = cardResult(card);
  const pilot = card.pilotUuid ? await fromUuid(card.pilotUuid) : null;
  const canPlot = pilot && !card.plotUsed && (pilot.system.tabletop?.plotPoints ?? 0) > 0;
  const lucky = pilot && card.luckyAllowed && !card.luckyUsed && result.success === false
    ? pilot.items.find((i) => i.type === "spa" && i.system.key === "lucky" && !i.system.lost && i.system.uses.value > 0) : null;
  const context = {
    card,
    result,
    targetLabel: card.target === Infinity ? "—" : card.target,
    parts: (card.parts ?? []).filter((p) => p.value).map((p) => ({ label: p.label, value: signed(p.value) })),
    resultLabel: result.success === null ? "" : i18n(result.success ? card.successLabel ?? "MWD.Chat.Success" : card.failLabel ?? "MWD.Chat.Failure"),
    showPlot: canPlot && card.target !== null && card.target !== Infinity,
    canBoost: canPlot && result.total < 12 && !(result.natural === 11 && !card.boost),
    lucky: !!lucky,
    details: result.success === false ? [] : (card.details ?? [])
  };
  return foundry.applications.handlebars.renderTemplate(CARD_TEMPLATE, context);
}

async function writeCard(message, card) {
  const content = await renderTWCard(card);
  return message.update({ content, [`flags.${SYSTEM_ID}.tw`]: card });
}

/** Post a TW roll card. */
export async function postTWCard(card, { roll = null, actor = null } = {}) {
  const content = await renderTWCard(card);
  const message = await ChatMessage.implementation.create({
    content,
    rolls: roll ? [roll] : [],
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    flags: { [SYSTEM_ID]: { tw: card } }
  });
  // Snake eyes count for the Jinxed medals.
  const pilot = card.pilotUuid ? await fromUuid(card.pilotUuid) : null;
  if (pilot?.isOwner && card.dice.length === 2 && sum(card.dice) === 2) {
    await pilot.update({ "system.tabletop.counts.snakeEyes": pilot.system.tabletop.counts.snakeEyes + 1 });
  }
  return message;
}

async function saveTWCard(message, card) {
  if (message.isOwner) return writeCard(message, card);
  return emitToGM("saveTWCard", { messageId: message.id, card });
}

/** Chat buttons of TW cards: reroll or +1 with a Plot Point, Lucky reroll. */
export function onRenderTWCard(message, html) {
  const card = message.getFlag(SYSTEM_ID, "tw");
  if (!card) return;
  const root = html instanceof HTMLElement ? html : html[0];
  for (const button of root?.querySelectorAll("[data-mwd-tw]") ?? []) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      twCardAction(message, button.dataset.mwdTw).catch((err) => {
        console.error(err);
        ui.notifications.error(err.message);
      });
    });
  }
}

async function twCardAction(message, action) {
  const card = foundry.utils.deepClone(message.getFlag(SYSTEM_ID, "tw"));
  const pilot = card.pilotUuid ? await fromUuid(card.pilotUuid) : null;
  if (!pilot?.isOwner) return ui.notifications.warn(i18n("MWD.Warn.NotOwner"));
  if (action === "reroll" || action === "boost") {
    if (card.plotUsed) return;
    if (!await spendTWPlot(pilot, action, { quiet: true })) return;
    card.plotUsed = true;
    if (action === "boost") card.boost = 1;
    else {
      const { roll, results } = await rollD6(card.dice.length);
      game.dice3d?.showForRoll(roll, game.user, true);
      card.dice = results;
    }
    card.log = [...(card.log ?? []), i18n(action === "boost" ? "MWD.TW.LogBoost" : "MWD.TW.LogReroll", { name: pilot.name })];
  } else if (action === "lucky") {
    const item = pilot.items.find((i) => i.type === "spa" && i.system.key === "lucky" && !i.system.lost && i.system.uses.value > 0);
    if (!item || card.luckyUsed) return;
    await item.update({ "system.uses.value": item.system.uses.value - 1 });
    const { roll, results } = await rollD6(card.dice.length);
    game.dice3d?.showForRoll(roll, game.user, true);
    card.dice = results;
    card.luckyUsed = true;
    card.log = [...(card.log ?? []), i18n("MWD.TW.LogLucky", { name: pilot.name })];
  }
  // A miss that becomes a hit needs its follow-up rolls now.
  if (cardResult(card).success && card.followUp && !card.details?.length) {
    card.details = await FOLLOW_UPS[card.followUp.kind]?.(card.followUp) ?? [];
  }
  return saveTWCard(message, card);
}

/* -------------------------------------------- */
/*  Follow-up rolls of a hit                     */
/* -------------------------------------------- */

const LOC = (key) => i18n(`MWD.TWLoc.${key}`);

/** Hit location, cluster hits and critical chance of a weapon hit. */
async function weaponHitDetails(f) {
  const lines = [];
  const quad = ["quad", "quadvee"].includes(f.config);
  const roll2 = () => d6() + d6();
  const location = () => {
    if (f.aimedAt) {
      const r = roll2();
      if (TT.aimedShotHits(r)) return { text: i18n("MWD.TW.AimedHit", { r, loc: LOC(f.aimedAt) }), loc: f.aimedAt };
      const l = TT.mechHitLocation(roll2(), f.arc, { quad });
      return { text: i18n("MWD.TW.AimedMiss", { r, loc: LOC(l.location) + (l.rear ? ` (${i18n("MWD.TW.Rear")})` : "") }), loc: l.location };
    }
    const r = roll2();
    const l = TT.mechHitLocation(r, f.arc, { quad });
    return { text: `${r}: ${LOC(l.location)}${l.rear ? ` (${i18n("MWD.TW.Rear")})` : ""}${l.tac ? ` – ${i18n("MWD.TW.TAC")}` : ""}`, loc: l.location };
  };
  if (f.rack > 0 || f.shots > 1) {
    const size = f.rack > 0 ? f.rack : f.shots;
    const r = roll2();
    const hits = TT.clusterHits(size, r, f.clusterMod ?? 0);
    lines.push(i18n("MWD.TW.ClusterLine", { r, mod: signed(f.clusterMod ?? 0), hits, size }));
    const perHit = f.rack > 0 ? (f.damage / f.rack) : f.damage;
    const groups = f.focus ? [hits * perHit] : TT.damageGroups(hits, perHit, f.groupOf ?? 1);
    for (const amount of groups) {
      const l = location();
      lines.push(`${i18n("MWD.TW.DamageAt", { n: amount })} ${l.text}`);
    }
  } else {
    const l = location();
    lines.push(`${i18n("MWD.TW.DamageAt", { n: f.damage })} ${l.text}`);
  }
  if (f.sharpshooter) {
    const r = roll2();
    const c = TT.criticalHits(r, { modifier: f.critMod ?? 0, location: f.aimedAt ?? "ct" });
    lines.push(i18n("MWD.TW.SharpshooterCrit", { r, result: critText(c) }));
  }
  if (f.critMod) lines.push(i18n("MWD.TW.HumanTRONote"));
  return lines;
}

const FOLLOW_UPS = { weapon: weaponHitDetails };

function critText(c) {
  if (c.blownOff) return i18n("MWD.TW.BlownOff");
  return c.crits ? i18n("MWD.TW.CritN", { n: c.crits }) : i18n("MWD.TW.NoCrit");
}

/* -------------------------------------------- */
/*  Weapon attack (to-hit)                      */
/* -------------------------------------------- */

/**
 * TW weapon attack with every modifier the SPAs touch.
 * @param {Actor} actor character or Hardware
 * @param {object} [weapon] entry of hardware.system.tw.weapons
 */
export async function twAttack(actor, weapon = null) {
  const pilot = pilotOf(actor);
  const unit = unitOf(actor);
  const gunnery = pilot?.system.tw?.gunnery ?? 4;
  const w = weapon ?? { name: i18n("MWD.TW.Weapon"), damage: 5, heat: 0, minRange: 0, rack: 0, shots: 1, short: 3, medium: 6, long: 9, type: "E" };
  const has = (k) => !!spa(pilot, k);
  const rm = spa(pilot, "rangeMaster")?.system.choice;
  const specialist = spa(pilot, "weaponSpecialist");
  const sandblaster = spa(pilot, "sandblaster");
  const isSpecialist = specialist && specialist.system.choice && w.name.toLowerCase().includes(specialist.system.choice.toLowerCase());
  const tc = unit?.system.tw?.targetingComputer ?? false;
  const cluster = w.rack > 0 || w.shots > 1;
  const canAim = (has("marksman") || has("sharpshooter") || tc || (has("clusterHitter") && cluster));
  const arcOpts = { front: i18n("MWD.TW.Arc.front"), left: i18n("MWD.TW.Arc.left"), right: i18n("MWD.TW.Arc.right"), rear: i18n("MWD.TW.Arc.rear") };
  const moveOpts = Object.fromEntries(["stationary", "walked", "ran", "jumped"].map((k) => [k, i18n(`MWD.TW.Move.${k}`)]));
  const rangeOpts = Object.fromEntries(["short", "medium", "long", "extreme"].map((k) => [k, i18n(`MWD.TW.Range.${k}`)]));
  const aimOpts = { "": i18n("MWD.TW.NoAim"), ...Object.fromEntries(TT.TW_SECTIONS.biped.map((k) => [k, LOC(k)])) };
  const spaNotes = (pilot?.system.tw?.activeSpas ?? []).filter((i) => SPAS[i.system.key]?.auto?.some((a) =>
    ["bloodStalker", "cluster+1", "crit+1", "jumpingJack", "aimed", "multiTasker", "obliqueAttacker", "rangeMaster", "sandblaster", "sharpshooter", "sniper", "weaponSpecialist", "toHitEnvironment"].includes(a)))
    .map((i) => spaName(i.system.key));

  const content = `
    <p><b>${esc(w.name)}</b> · ${i18n("MWD.TW.Gunnery")} ${gunnery} · ${w.damage} ${i18n("MWD.TW.Dmg")} · ${w.short}/${w.medium}/${w.long}${w.minRange ? ` (${i18n("MWD.TW.Min")} ${w.minRange})` : ""}</p>
    ${spaNotes.length ? hint(`${i18n("MWD.TW.SpasInPlay")}: ${spaNotes.join(", ")}`) : ""}
    ${select("attackerMove", i18n("MWD.TW.AttackerMove"), moveOpts, "stationary")}
    ${check("prone", i18n("MWD.TW.Prone"))}
    ${number("targetHexes", i18n("MWD.TW.TargetHexes"), 0, 'min="0"')}
    ${check("targetJumped", i18n("MWD.TW.TargetJumped"))}
    ${number("distance", i18n("MWD.TW.Distance"), Math.max(1, w.short), 'min="1"')}
    ${select("range", i18n("MWD.TW.RangeBand"), rangeOpts, "short")}
    ${number("terrain", i18n("MWD.TW.Terrain"), 0)}
    ${number("heat", i18n("MWD.TW.Heat"), unit?.system.tw?.heat ?? 0, 'min="0"')}
    ${select("arc", i18n("MWD.TW.TargetArc"), arcOpts, "front")}
    ${select("secondary", i18n("MWD.TW.Secondary"), { none: i18n("MWD.TW.Primary"), front: i18n("MWD.TW.SecondaryFront"), side: i18n("MWD.TW.SecondarySide") }, "none")}
    ${check("immobile", i18n("MWD.TW.Immobile"))}
    ${w.type === "M" && w.rack ? check("indirect", i18n("MWD.TW.Indirect")) + number("spotter", i18n("MWD.TW.Spotter"), 0) : ""}
    ${select("aimedAt", i18n("MWD.TW.AimedShot"), aimOpts, "")}
    ${has("bloodStalker") ? select("bloodStalker", spaName("bloodStalker"), { "": i18n("MWD.TW.NotUsed"), target: i18n("MWD.TW.BloodTarget"), other: i18n("MWD.TW.BloodOther") }, "") : ""}
    ${cluster && has("clusterHitter") ? check("focus", i18n("MWD.TW.ClusterFocus")) : ""}
    ${cluster ? number("clusterOther", i18n("MWD.TW.ClusterOther"), 0) : ""}
    ${has("environmentalSpecialist") ? check("environment", i18n("MWD.TW.InEnvironment", { env: esc(spa(pilot, "environmentalSpecialist").system.choice) })) : ""}
    ${number("other", i18n("MWD.Roll.Modifier"), 0)}
    ${hint(i18n("MWD.TW.AimHint"))}`;
  const data = await formDialog(i18n("MWD.TW.AttackTitle", { name: w.name }), content);
  if (!data) return null;

  const aimedAt = data.aimedAt || "";
  if (aimedAt && !data.immobile && !canAim) {
    ui.notifications.warn(i18n("MWD.TW.CantAim"));
    return null;
  }
  if (aimedAt === "hd" && !data.immobile) {
    ui.notifications.warn(i18n("MWD.TW.NoHeadAim"));
    return null;
  }
  const raw = TT.toHitParts({
    attackerMove: data.attackerMove,
    jumpingJack: has("jumpingJack"),
    prone: data.prone,
    targetHexes: Number(data.targetHexes) || 0,
    targetJumped: data.targetJumped,
    range: data.range,
    sniper: has("sniper"),
    rangeMaster: rm,
    minRange: w.minRange,
    distance: Number(data.distance) || 1,
    terrain: data.terrain,
    heat: Number(data.heat) || 0,
    secondary: data.secondary,
    multiTasker: has("multiTasker"),
    indirect: !!data.indirect,
    obliqueAttacker: has("obliqueAttacker"),
    spotter: data.spotter,
    immobile: !!data.immobile,
    aimed: !!aimedAt,
    aimedHead: aimedAt === "hd",
    targetingComputer: tc,
    marksmanWithTC: tc && (has("marksman") || has("sharpshooter")),
    weaponSpecialist: isSpecialist,
    bloodStalker: data.bloodStalker || "",
    other: (Number(data.other) || 0) - (data.environment ? 1 : 0)
  });
  const parts = [{ label: i18n("MWD.TW.Gunnery"), value: gunnery }, ...raw.map((p) => ({ label: i18n(`MWD.TW.Mod.${p.label}`), value: p.value }))];
  const target = parts.reduce((s, p) => s + p.value, 0);

  let clusterMod = Number(data.clusterOther) || 0;
  if (cluster && has("clusterHitter") && !data.focus) clusterMod += 1;
  if (cluster && sandblaster && (!sandblaster.system.choice || w.name.toLowerCase().includes(sandblaster.system.choice.toLowerCase()))) {
    clusterMod += TT.sandblasterBonus(data.range);
  }
  const followUp = {
    kind: "weapon",
    config: actor.type === "hardware" ? actor.system.tw.config : "biped",
    arc: data.arc,
    damage: w.damage,
    rack: w.rack,
    shots: w.shots,
    groupOf: /LRM|MML|ATM/i.test(w.name) ? 5 : 1,
    clusterMod,
    focus: !!data.focus,
    aimedAt: aimedAt || null,
    sharpshooter: !!aimedAt && has("sharpshooter"),
    critMod: has("humanTRO") ? 1 : 0
  };
  const { roll, results } = await rollD6(2);
  const card = {
    kind: "attack",
    title: i18n("MWD.TW.AttackTitle", { name: w.name }),
    subtitle: aimedAt ? i18n("MWD.TW.AimedAt", { loc: LOC(aimedAt) }) : null,
    dice: results,
    target,
    parts,
    pilotUuid: pilot?.uuid ?? null,
    luckyAllowed: true,
    successLabel: "MWD.Chat.Hit",
    failLabel: "MWD.Chat.Miss",
    followUp,
    details: []
  };
  if (cardResult(card).success) card.details = await weaponHitDetails(followUp);
  if (actor.type === "hardware" && actor.isOwner && w.heat) {
    const added = w.heat * (w.shots || 1);
    await actor.update({ "system.tw.heat": actor.system.tw.heat + added });
    card.heatNote = i18n("MWD.TW.HeatNote", { n: added, total: actor.system.tw.heat });
  }
  return postTWCard(card, { roll, actor });
}

/* -------------------------------------------- */
/*  Piloting Skill Rolls, Consciousness, heat    */
/* -------------------------------------------- */

/** Piloting Skill Roll with the SPAs that lower it. */
export async function twPilotingRoll(actor) {
  const pilot = pilotOf(actor);
  const piloting = pilot?.system.tw?.piloting ?? 5;
  const reasons = ["fall", "damage20", "kick", "skid", "terrain", "standUp", "other"];
  const spaChecks = [
    ...spasWith(pilot, "psrFall").map((i) => ({ key: i.system.key, mod: -1, when: "MWD.TW.WhenFall" })),
    ...spasWith(pilot, "psrSkid").map((i) => ({ key: i.system.key, mod: -1, when: "MWD.TW.WhenSkid" })),
    ...spasWith(pilot, "psrQuad").map((i) => ({ key: i.system.key, mod: -1, when: "MWD.TW.WhenQuad" })),
    ...spasWith(pilot, "psrTerrain").map((i) => ({ key: i.system.key, mod: -1, when: "MWD.TW.WhenTerrain" })),
    ...spasWith(pilot, "psrEnvironment").map((i) => ({ key: i.system.key, mod: 0, when: "MWD.TW.WhenEnvironment" }))
  ];
  const content = `
    <p>${i18n("MWD.TW.Piloting")} ${piloting}</p>
    ${select("reason", i18n("MWD.TW.Reason"), Object.fromEntries(reasons.map((r) => [r, i18n(`MWD.TW.PSR.${r}`)])), "fall")}
    ${number("modifier", i18n("MWD.TW.PSRMods"), 0)}
    ${spaChecks.map((s, n) => check(`spa${n}`, `${spaName(s.key)} (${s.mod ? signed(s.mod) : i18n("MWD.TW.Half")}) – ${i18n(s.when)}`)).join("")}
    ${hint(i18n("MWD.TW.PSRHint"))}`;
  const data = await formDialog(i18n("MWD.TW.PSRTitle"), content);
  if (!data) return null;
  const parts = [{ label: i18n("MWD.TW.Piloting"), value: piloting }];
  let mod = Number(data.modifier) || 0;
  spaChecks.forEach((s, n) => {
    if (!data[`spa${n}`]) return;
    if (s.mod) parts.push({ label: spaName(s.key), value: s.mod });
    else if (mod > 0) {
      const cut = -Math.ceil(mod / 2);
      parts.push({ label: spaName(s.key), value: cut });
    }
  });
  if (mod) parts.push({ label: i18n("MWD.TW.PSRMods"), value: mod });
  const target = parts.reduce((s, p) => s + p.value, 0);
  const { roll, results } = await rollD6(2);
  return postTWCard({
    kind: "psr",
    title: `${i18n("MWD.TW.PSRTitle")}: ${i18n(`MWD.TW.PSR.${data.reason}`)}`,
    dice: results,
    target,
    parts,
    pilotUuid: pilot?.uuid ?? null,
    luckyAllowed: true
  }, { roll, actor });
}

/** Consciousness Roll after pilot damage. */
export async function twConsciousnessRoll(actor) {
  const pilot = pilotOf(actor);
  if (!pilot) return ui.notifications.warn(i18n("MWD.Warn.NoPilot"));
  const hits = pilot.system.tabletop.pilotHits;
  const target = TT.consciousnessTarget(hits);
  if (target === null) return ui.notifications.info(i18n("MWD.TW.NoPilotDamage"));
  if (target === Infinity) return ChatMessage.implementation.create({
    content: `<div class="mwd-report"><b>${i18n("MWD.TW.PilotKilled", { name: esc(pilot.name) })}</b></div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor: pilot })
  });
  const { roll, results } = await rollD6(2);
  return postTWCard({
    kind: "con",
    title: i18n("MWD.TW.ConTitle", { n: hits }),
    dice: results,
    target,
    parts: [],
    pilotUuid: pilot.uuid,
    luckyAllowed: false,
    successLabel: "MWD.TW.Conscious",
    failLabel: "MWD.TW.Unconscious"
  }, { roll, actor: pilot });
}

/** Shutdown and ammo explosion rolls from heat (Hot Dog: –1). */
export async function twHeatRoll(actor) {
  const unit = unitOf(actor);
  const pilot = pilotOf(actor);
  const heat = unit?.system.tw?.heat ?? 0;
  const hotDog = spa(pilot, "hotDog");
  const data = await formDialog(i18n("MWD.TW.HeatTitle"),
    `${number("heat", i18n("MWD.TW.Heat"), heat, 'min="0"')}
     ${select("kind", i18n("MWD.TW.HeatCheck"), { shutdown: i18n("MWD.TW.AvoidShutdown"), ammo: i18n("MWD.TW.AvoidAmmo") }, "shutdown")}
     ${hotDog ? hint(`${spaName("hotDog")}: –1`) : ""}`);
  if (!data) return null;
  const h = Number(data.heat) || 0;
  let base = data.kind === "ammo" ? TT.ammoExplosionTarget(h) : TT.shutdownTarget(h);
  if (base === null) return ui.notifications.info(i18n("MWD.TW.NoHeatRoll"));
  const parts = [];
  if (base !== Infinity && hotDog) parts.push({ label: spaName("hotDog"), value: -1 });
  const target = base === Infinity ? Infinity : base + parts.reduce((s, p) => s + p.value, 0);
  const { roll, results } = await rollD6(2);
  return postTWCard({
    kind: "heat",
    title: `${i18n(data.kind === "ammo" ? "MWD.TW.AvoidAmmo" : "MWD.TW.AvoidShutdown")} (${i18n("MWD.TW.Heat")} ${h})`,
    subtitle: i18n("MWD.TW.BaseTarget", { n: base === Infinity ? "—" : base }),
    dice: results,
    target,
    parts,
    pilotUuid: pilot?.uuid ?? null,
    luckyAllowed: false
  }, { roll, actor });
}

/** Critical hit chance roll (Human TRO +1, Swordsman's piercing strike –1 while armored). */
export async function twCritRoll(actor) {
  const pilot = pilotOf(actor);
  const tro = spa(pilot, "humanTRO");
  const data = await formDialog(i18n("MWD.TW.CritTitle"),
    `${select("location", i18n("MWD.TW.Location"), Object.fromEntries(TT.TW_SECTIONS.biped.map((k) => [k, LOC(k)])), "ct")}
     ${tro ? check("tro", `${spaName("humanTRO")} (+1)`, true) : ""}
     ${number("modifier", i18n("MWD.Roll.Modifier"), 0)}`);
  if (!data) return null;
  const mod = (data.tro ? 1 : 0) + (Number(data.modifier) || 0);
  const { roll, results } = await rollD6(2);
  const c = TT.criticalHits(sum(results), { modifier: mod, location: data.location });
  if (pilot?.isOwner && (c.crits || c.blownOff)) {
    await pilot.update({ "system.tabletop.counts.crits": pilot.system.tabletop.counts.crits + Math.max(1, c.crits) });
  }
  return postTWCard({
    kind: "crit",
    title: `${i18n("MWD.TW.CritTitle")}: ${LOC(data.location)}`,
    dice: results,
    target: null,
    parts: mod ? [{ label: i18n("MWD.Roll.Modifier"), value: mod }] : [],
    pilotUuid: pilot?.uuid ?? null,
    details: [critText(c)]
  }, { roll, actor });
}

/* -------------------------------------------- */
/*  Pilot damage and SPAs                        */
/* -------------------------------------------- */

/**
 * One more point of pilot damage (or a Crew Stunned critical): the
 * character loses one SPA until healed, then rolls Consciousness.
 */
export async function addPilotHit(pilot, { stunned = false } = {}) {
  const tt = pilot.system.tabletop;
  const hits = Math.min(6, tt.pilotHits + (stunned ? 0 : 1));
  const update = stunned
    ? { "system.tabletop.crewStunned": tt.crewStunned + 1 }
    : { "system.tabletop.pilotHits": hits, "system.tabletop.counts.pilotDamage": tt.counts.pilotDamage + 1 };
  await pilot.update(update);
  const active = pilot.items.filter((i) => i.type === "spa" && !i.system.lost);
  if (active.length) {
    let id = active[0].id;
    if (active.length > 1) {
      const pick = await formDialog(i18n("MWD.TW.LoseSpa"),
        `<p>${i18n("MWD.TW.LoseSpaText")}</p>${select("id", i18n("MWD.TW.Spa"), Object.fromEntries(active.map((i) => [i.id, i.name])), id)}`, "MWD.TW.Lose");
      if (pick?.id) id = pick.id;
    }
    const item = pilot.items.get(id);
    await item?.update({ "system.lost": true });
    await ChatMessage.implementation.create({
      content: `<div class="mwd-report">${i18n("MWD.TW.SpaLost", { name: esc(pilot.name), spa: esc(item?.name) })}</div>`,
      speaker: ChatMessage.implementation.getSpeaker({ actor: pilot })
    });
  }
  if (!stunned) await twConsciousnessRoll(pilot);
}

/* -------------------------------------------- */
/*  Secondary Skills                            */
/* -------------------------------------------- */

/** Destiny Skill Test during a TW battle: –1 per box of pilot damage, effect for two turns. */
export async function twSecondaryTest(actor, skill) {
  const hits = actor.system.tabletop.pilotHits;
  const data = await formDialog(i18n("MWD.Roll.TestTitle", { name: skill.name }),
    `${select("difficulty", i18n("MWD.Roll.Difficulty"), Object.fromEntries(Object.entries(MWD.difficulties).map(([k, v]) => [k, `${i18n(v.label)} (${v.dice}D6)`])), "average")}
     ${number("modifier", i18n("MWD.Roll.Modifier"), TT.secondarySkillPenalty(hits))}
     ${hint(i18n("MWD.TW.SecondaryHint"))}`);
  if (!data) return null;
  return rollSkillTest(actor, skill, {
    difficulty: data.difficulty,
    modifier: Number(data.modifier) || 0,
    label: `${i18n("MWD.TW.SecondaryTitle")}: ${skill.name}`
  });
}

/* -------------------------------------------- */
/*  After the battle                             */
/* -------------------------------------------- */

/** Earning Battle XP (p. 191). */
export async function earnBattleXP(actor) {
  const keys = Object.keys(TT.BATTLE_XP);
  const unused = actor.system.tabletop.plotPoints;
  const content = `
    ${check("survived", i18n("MWD.TW.XP.survived"), true)}
    ${keys.filter((k) => k !== "survived").map((k) => number(k, `${i18n(`MWD.TW.XP.${k}`)} (${TT.BATTLE_XP[k]})`, 0, 'min="0"')).join("")}
    ${number("shared", i18n("MWD.TW.XP.sharedAdjust"), 0)}
    ${hint(i18n("MWD.TW.XP.unused", { n: unused, xp: TT.xpForPlotPoints(unused) }))}
    ${hint(i18n("MWD.TW.XP.sharedHint"))}`;
  const data = await formDialog(i18n("MWD.TW.EarnXP"), content, "MWD.TW.Add");
  if (!data) return;
  let xp = data.survived ? TT.BATTLE_XP.survived : 0;
  for (const k of keys) if (k !== "survived") xp += (Number(data[k]) || 0) * TT.BATTLE_XP[k];
  xp += TT.xpForPlotPoints(unused) + (Number(data.shared) || 0);
  xp = Math.max(0, xp);
  const c = actor.system.tabletop.counts;
  await actor.update({
    "system.tabletop.battleXP": actor.system.tabletop.battleXP + xp,
    "system.tabletop.plotPoints": 0,
    "system.tabletop.counts.lightMech": c.lightMech + (Number(data.lightMech) || 0),
    "system.tabletop.counts.mediumMech": c.mediumMech + (Number(data.mediumMech) || 0),
    "system.tabletop.counts.heavyMech": c.heavyMech + (Number(data.heavyMech) || 0),
    "system.tabletop.counts.assaultMech": c.assaultMech + (Number(data.assaultMech) || 0)
  });
  await ChatMessage.implementation.create({
    content: `<div class="mwd-report"><b>${i18n("MWD.TW.XPEarned", { name: esc(actor.name), n: xp })}</b></div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor })
  });
}

/** Post-Battle Actions (p. 192). */
export async function postBattleDialog(actor) {
  const tt = actor.system.tabletop;
  const spec = tt.specialty;
  const gun = actor.system.findSkill("gunnery", spec);
  const pil = actor.system.findSkill("piloting", spec);
  const actions = {
    heal: i18n("MWD.TW.PB.heal", { n: TT.healCost(tt.pilotHits) }),
    improveGunnery: i18n("MWD.TW.PB.improve", { skill: gun?.name ?? i18n("MWD.Skill.gunnery"), n: TT.improveDestinyCost((gun?.system.rating ?? 0) + 1) }),
    improvePiloting: i18n("MWD.TW.PB.improve", { skill: pil?.name ?? i18n("MWD.Skill.piloting"), n: TT.improveDestinyCost((pil?.system.rating ?? 0) + 1) }),
    buySpa: i18n("MWD.TW.PB.buySpa"),
    ...Object.fromEntries(Object.entries(TT.POST_BATTLE).filter(([k]) => k !== "improveTW").map(([k, v]) => [k, `${i18n(`MWD.TW.PB.${k}`)} (${v})`])),
    rebuild: i18n("MWD.TW.PB.rebuild"),
    salvage: i18n("MWD.TW.PB.salvage")
  };
  const content = `
    <p>${i18n("MWD.TW.BattleXPHave", { n: tt.battleXP })}</p>
    ${select("action", i18n("MWD.TW.PB.action"), actions, "heal")}
    ${number("amount", i18n("MWD.TW.PB.amount"), 0, 'min="0"')}
    ${hint(i18n("MWD.TW.PB.hint"))}`;
  const data = await formDialog(i18n("MWD.TW.PostBattle"), content, "MWD.TW.PB.pay");
  if (!data) return;
  const amount = Number(data.amount) || 0;
  let cost = 0;
  const update = {};
  let text = actions[data.action];
  switch (data.action) {
    case "heal": {
      const boxes = amount > 0 ? Math.min(amount, tt.pilotHits) : tt.pilotHits;
      cost = TT.healCost(boxes);
      update["system.tabletop.pilotHits"] = tt.pilotHits - boxes;
      text = i18n("MWD.TW.PB.healed", { n: boxes });
      break;
    }
    case "improveGunnery":
    case "improvePiloting": {
      if (tt.improved) return ui.notifications.warn(i18n("MWD.TW.PB.onlyOnce"));
      const item = data.action === "improveGunnery" ? gun : pil;
      if (!item) return ui.notifications.warn(i18n("MWD.TW.PB.noSkill"));
      cost = TT.improveDestinyCost(item.system.rating + 1);
      if (cost > tt.battleXP) return ui.notifications.warn(i18n("MWD.TW.PB.notEnough"));
      await item.update({ "system.rating": item.system.rating + 1 });
      update["system.tabletop.improved"] = true;
      text = i18n("MWD.TW.PB.improved", { skill: item.name, n: item.system.rating });
      break;
    }
    case "buySpa": cost = TT.spaCost(amount); text = i18n("MWD.TW.PB.boughtSpa", { cp: amount }); break;
    case "rebuild": cost = TT.rebuildCost(amount); break;
    case "salvage": cost = TT.salvageCost(amount); break;
    default: cost = TT.POST_BATTLE[data.action] ?? 0;
  }
  if (cost > tt.battleXP) return ui.notifications.warn(i18n("MWD.TW.PB.notEnough"));
  update["system.tabletop.battleXP"] = tt.battleXP - cost;
  if (update["system.tabletop.pilotHits"] === 0) {
    // Lost SPAs come back once the character is healed.
    const lost = actor.items.filter((i) => i.type === "spa" && i.system.lost);
    if (lost.length) await actor.updateEmbeddedDocuments("Item", lost.map((i) => ({ _id: i.id, "system.lost": false })));
  }
  await actor.update(update);
  await ChatMessage.implementation.create({
    content: `<div class="mwd-report"><b>${i18n("MWD.TW.PostBattle")}</b>: ${esc(text)} (–${cost} ${i18n("MWD.TW.BattleXP")})</div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor })
  });
}

/** Fame and Fortune (p. 193). */
export async function fameDialog(actor) {
  const tt = actor.system.tabletop;
  const opts = Object.fromEntries(Object.entries(TT.FAME).map(([k, v]) => [k, `${i18n(`MWD.TW.Fame.${k}`)} (${signed(v)})`]));
  const data = await formDialog(i18n("MWD.TW.FameTitle"), `
    <p>${i18n("MWD.TW.FameHave", { current: tt.fame.current, total: tt.fame.total })}</p>
    ${select("mode", i18n("MWD.TW.FameMode"), { add: i18n("MWD.TW.FameAdd"), convert: i18n("MWD.TW.FameConvert"), cheat: i18n("MWD.TW.FameCheat") }, "add")}
    ${select("event", i18n("MWD.TW.FameEvent"), opts, "lightMech")}
    ${number("times", i18n("MWD.TW.FameTimes"), 1, 'min="1"')}
    ${number("extra", i18n("MWD.TW.FameExtra"), 0)}
    ${hint(i18n("MWD.TW.FameHint"))}`, "MWD.TW.Apply");
  if (!data) return;
  let { current, total } = tt.fame;
  let text = "";
  const update = {};
  if (data.mode === "add") {
    const n = (TT.FAME[data.event] ?? 0) * Math.max(1, Number(data.times) || 1) + (Number(data.extra) || 0);
    current = Math.max(0, current + n);
    total = Math.max(0, total + n);
    text = i18n("MWD.TW.FameAdded", { n: signed(n), what: i18n(`MWD.TW.Fame.${data.event}`) });
  } else if (data.mode === "convert") {
    const xp = Math.floor(current / TT.FAME_PER_XP);
    if (!xp) return ui.notifications.warn(i18n("MWD.TW.FameLow"));
    current -= xp * TT.FAME_PER_XP;
    update["system.tabletop.battleXP"] = tt.battleXP + xp;
    text = i18n("MWD.TW.FameConverted", { xp });
  } else {
    if (current < TT.CHEAT_DEATH_FAME) return ui.notifications.warn(i18n("MWD.TW.FameLow"));
    text = i18n("MWD.TW.FameCheated", { n: current });
    current = 0;
  }
  update["system.tabletop.fame.current"] = current;
  update["system.tabletop.fame.total"] = total;
  await actor.update(update);
  await ChatMessage.implementation.create({
    content: `<div class="mwd-report"><b>${esc(actor.name)}</b>: ${text}</div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor })
  });
}

/**
 * Back to MechWarrior: Destiny (p. 176): leftover Battle XP becomes half as
 * much XP, pilot damage becomes 3 Physical pips each (bypassing armor), and
 * an unrepaired unit takes double the Graceful Withdrawal damage.
 */
export async function returnToDestiny(actor) {
  const tt = actor.system.tabletop;
  const unit = unitOf(actor);
  const pips = TT.pipsFromPilotDamage(tt.pilotHits + tt.crewStunned);
  const xp = TT.destinyXPFromBattleXP(tt.battleXP);
  const content = `<p>${i18n("MWD.TW.ReturnText", { xp, bxp: tt.battleXP, pips })}</p>
    ${unit ? check("unitDamage", i18n("MWD.TW.ReturnUnit", { name: esc(unit.name) })) : ""}`;
  const data = await formDialog(i18n("MWD.TW.Return"), content, "MWD.TW.Apply");
  if (!data) return;
  const lines = [i18n("MWD.TW.ReturnXP", { xp })];
  await actor.update({
    "system.details.xp": actor.system.details.xp + xp,
    "system.tabletop.battleXP": 0,
    "system.tabletop.pilotHits": 0,
    "system.tabletop.crewStunned": 0,
    "system.tabletop.plotPoints": 0
  });
  const lost = actor.items.filter((i) => i.type === "spa" && i.system.lost);
  if (lost.length) await actor.updateEmbeddedDocuments("Item", lost.map((i) => ({ _id: i.id, "system.lost": false })));
  if (pips) lines.push(...await addCondition(actor, "physical", pips));
  if (unit && data.unitDamage) lines.push(...await withdrawalDamage(unit, 6));
  await ChatMessage.implementation.create({
    content: `<div class="mwd-report"><b>${i18n("MWD.TW.Return")}: ${esc(actor.name)}</b><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul></div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor })
  });
}

/** n 1-point damage groups, rerolling hits that would destroy or immobilize the unit. */
async function withdrawalDamage(unit, n) {
  const hits = [];
  const locs = foundry.utils.deepClone(unit.system._source.locations);
  for (let i = 0; i < n; i++) {
    for (let tries = 0; tries < 20; tries++) {
      const r = d6() + d6();
      const l = locationForRoll(locs, r);
      if (!l || l.destroyed) continue;
      const fatal = l.armor.value <= 0 && l.structure.value <= 1 && (l.key === "torso" || l.key === "head" || l.key.endsWith("Leg") || unit.system.hwType !== "mech");
      if (fatal) continue;
      if (l.armor.value > 0) l.armor.value -= 1;
      else l.structure.value -= 1;
      hits.push({ location: l.key, amount: 1 });
      break;
    }
  }
  if (!hits.length) return [];
  const lines = await damageHardware(unit, hits);
  return Array.isArray(lines) ? lines : [];
}

/* -------------------------------------------- */
/*  SPA picker                                   */
/* -------------------------------------------- */

/** Add a Special Pilot Ability from the list. */
export async function addSpaDialog(actor) {
  const tw = actor.system.tw;
  const groups = { general: [], terrain: [], air: [], infantry: [] };
  for (const [key, def] of Object.entries(SPAS)) {
    const group = def.air ? "air" : def.infantry ? "infantry" : def.terrain ? "terrain" : "general";
    const cp = def.maxCp ? `${def.cp}–${def.maxCp}` : def.cp;
    groups[group].push(`<option value="${key}">${spaName(key)} (${cp} CP)</option>`);
  }
  const opts = Object.entries(groups).map(([g, list]) => `<optgroup label="${i18n(`MWD.TW.SpaGroup.${g}`)}">${list.join("")}</optgroup>`).join("")
    + `<option value="custom">${i18n("MWD.TW.SpaCustom")}</option>`;
  const data = await formDialog(i18n("MWD.TW.AddSpa"), `
    <p>${i18n("MWD.TW.SpaBudget", { cp: tw.cpSpent, max: tw.cpLimit, n: tw.spaCount, maxN: tw.spaMax })}</p>
    <div class="form-group"><label>${i18n("MWD.TW.Spa")}</label><select name="key">${opts}</select></div>
    ${number("cp", i18n("MWD.TW.LuckyCp"), 1, 'min="1" max="4"')}
    <div class="form-group"><label>${i18n("MWD.TW.SpaChoice")}</label><input type="text" name="choice"></div>
    ${hint(i18n("MWD.TW.SpaChoiceHint"))}`, "MWD.TW.Add");
  if (!data) return;
  const def = SPAS[data.key];
  const cp = def ? (def.maxCp ? Math.min(def.maxCp, Math.max(def.cp, Number(data.cp) || 1)) : def.cp) : Math.max(0, Number(data.cp) || 0);
  const [item] = await actor.createEmbeddedDocuments("Item", [{
    name: def ? spaName(data.key) : i18n("MWD.New.spa"),
    type: "spa",
    system: {
      key: data.key,
      cp,
      choice: data.choice ?? "",
      uses: data.key === "lucky" ? { value: cp, max: cp } : { value: 0, max: 0 }
    }
  }]);
  if (!def) item?.sheet.render(true);
  const after = actor.system.tw;
  if (after.cpSpent > after.cpLimit || after.spaCount > after.spaMax) ui.notifications.warn(i18n("MWD.TW.OverBudget"));
  for (const [a, b] of after.conflicts) ui.notifications.warn(i18n("MWD.TW.SpaConflict", { a: spaName(a), b: spaName(b) }));
}

/* -------------------------------------------- */
/*  Directory buttons                            */
/* -------------------------------------------- */

export function addTabletopDirectoryButtons(app, html) {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html[0];
  if (!root || root.querySelector(".mwd-directory-tw")) return;
  const box = document.createElement("div");
  box.className = "mwd-directory mwd-directory-tw";
  box.innerHTML = `
    <span class="mwd-gm-pool" title="${i18n("MWD.TW.GMPool")}"><i class="fa-solid fa-chess-board"></i> ${i18n("MWD.TW.GMPoolShort")}: <b>${getTWGMPool()}</b></span>
    <button type="button" data-mwd="tw-minus" title="-1"><i class="fa-solid fa-minus"></i></button>
    <button type="button" data-mwd="tw-plus" title="+1"><i class="fa-solid fa-plus"></i></button>
    <button type="button" data-mwd="tw-spend" title="${i18n("MWD.TW.GMSpend")}"><i class="fa-solid fa-masks-theater"></i></button>
    <button type="button" data-mwd="tw-start"><i class="fa-solid fa-flag-checkered"></i> ${i18n("MWD.TW.StartBattle")}</button>`;
  box.querySelector('[data-mwd="tw-minus"]').addEventListener("click", () => changeTWGMPool(-1));
  box.querySelector('[data-mwd="tw-plus"]').addEventListener("click", () => changeTWGMPool(1));
  box.querySelector('[data-mwd="tw-spend"]').addEventListener("click", () => gmTWPlotDialog());
  box.querySelector('[data-mwd="tw-start"]').addEventListener("click", () => startBattle());
  const footer = root.querySelector(".directory-footer") ?? root.querySelector("footer");
  if (footer) footer.append(box);
  else root.append(box);
}
