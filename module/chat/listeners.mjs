/**
 * Buttons on chat cards: Edge rerolls, applying damage, follow-up effects.
 */
import { SYSTEM_ID } from "../config.mjs";
import { rollD6, sum } from "../dice.mjs";
import { getCard, outcome, saveCard } from "./card.mjs";
import { applyCardDamage, damagePilot, fall } from "./damage.mjs";
import { spendEdge, spendPlotPoint } from "../plot-points.mjs";

const i18n = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

export function onRenderChatMessage(message, html) {
  const root = html instanceof HTMLElement ? html : html[0];
  if (!root) return;
  for (const button of root.querySelectorAll("[data-mwd-action]")) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      onAction(message, button.dataset).catch((err) => {
        console.error(err);
        ui.notifications.error(err.message);
      });
    });
  }
}

async function onAction(message, data) {
  switch (data.mwdAction) {
    case "edge": return edgeReroll(message, data.side, data.mode);
    case "apply": return applyCardDamage(message, data.variant ?? "normal");
    case "fail": return failAction(message);
    case "fight": return fightThroughIt(message);
  }
}

/** Spend Edge to reroll your own dice or force the opponent to reroll theirs. */
async function edgeReroll(message, sideKey, mode) {
  const card = getCard(message);
  const side = card?.[sideKey];
  if (!side || side.edgeUsed) return;
  const actor = side.edgeActor ? await fromUuid(side.edgeActor) : null;
  if (!actor?.isOwner) return ui.notifications.warn(i18n("MWD.Warn.NotYourEdge"));
  const targetKey = mode === "self" ? sideKey : (sideKey === "a" ? "b" : "a");
  const target = card[targetKey];
  if (!target) return;

  const boxes = target.dice.map((d, i) =>
    `<label class="mwd-die-pick"><input type="checkbox" name="d${i}" checked> <span class="mwd-die">${d}</span></label>`).join("");
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: i18n("MWD.Edge.Title") },
    content: `<div class="mwd-form"><p>${i18n(mode === "self" ? "MWD.Edge.PickOwn" : "MWD.Edge.PickOther")}</p><div class="mwd-dice-row">${boxes}</div>
      <p class="mwd-hint">${i18n("MWD.Edge.Left", { n: actor.system.edge.value })}</p></div>`,
    ok: { label: i18n("MWD.Edge.Spend"), callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
    rejectClose: false
  });
  if (!picked) return;
  const indexes = target.dice.map((_, i) => i).filter((i) => picked[`d${i}`]);
  if (!indexes.length) return;
  if (!await spendEdge(actor)) return;

  const { roll, results } = await rollD6(indexes.length);
  game.dice3d?.showForRoll(roll, game.user, true);
  const unlucky = mode === "self" && actor.system.adjust?.unlucky;
  indexes.forEach((di, n) => {
    target.dice[di] = unlucky && results[n] === 6 ? 1 : results[n];
  });
  side.edgeUsed = true;
  card.edgeLog = [...(card.edgeLog ?? []), i18n(mode === "self" ? "MWD.Edge.LogOwn" : "MWD.Edge.LogOther", { name: actor.name })];
  await saveCard(message, card);
}

/** Extra effect of a failed Test (falls, MechWarrior damage). */
async function failAction(message) {
  const card = getCard(message);
  if (!card || card.failDone || outcome(card).success) return;
  const hardware = card.hardwareUuid ? await fromUuid(card.hardwareUuid) : null;
  if (!hardware?.isOwner) return ui.notifications.warn(i18n("MWD.Warn.NotOwner"));
  card.failDone = true;
  await saveCard(message, card);
  if (card.failAction === "fall") return fall(hardware);
  if (card.failAction === "pilotDamage") {
    const lines = await damagePilot(hardware, 3, i18n("MWD.Roll.FallPilot"));
    return ChatMessage.implementation.create({
      content: `<div class="mwd-report"><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul></div>`,
      speaker: ChatMessage.implementation.getSpeaker({ actor: hardware })
    });
  }
}

/** Fight Through It: a Plot Point adds WIL to a failed CON Check. */
async function fightThroughIt(message) {
  const con = message.getFlag(SYSTEM_ID, "con");
  if (!con || con.success || con.fought) return;
  const pilot = await fromUuid(con.pilotUuid);
  if (!pilot?.isOwner) return ui.notifications.warn(i18n("MWD.Warn.NotOwner"));
  if (!await spendPlotPoint(pilot, "fightThrough")) return;
  const total = sum(con.dice) + pilot.system.attributes.wil;
  const success = total >= con.target;
  if (success) await pilot.update({ "system.status.unconscious": false });
  if (message.isOwner) await message.setFlag(SYSTEM_ID, "con", { ...con, fought: true });
  return ChatMessage.implementation.create({
    content: `<div class="mwd-report">${i18n(success ? "MWD.Con.FightOk" : "MWD.Con.FightFail", { name: pilot.name, total, target: con.target })}</div>`,
    speaker: ChatMessage.implementation.getSpeaker({ actor: pilot })
  });
}
