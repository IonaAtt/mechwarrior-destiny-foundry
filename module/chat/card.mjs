/**
 * Roll cards: every Test and attack is an opposed 2D6 roll stored in the
 * chat message flags, so Edge rerolls and damage can be applied later.
 */
import { SYSTEM_ID } from "../config.mjs";
import { sum, signed } from "../dice.mjs";
import { emitToGM } from "../socket.mjs";

const TEMPLATE = `systems/${SYSTEM_ID}/templates/chat/roll-card.hbs`;

export function getCard(message) {
  return message?.getFlag(SYSTEM_ID, "card") ?? null;
}

/** Work out the result of a card from its dice. */
export function outcome(card) {
  const a = card.a;
  const natural = sum(a.dice);
  const totalA = natural + a.bonus;
  const totalB = card.b ? sum(card.b.dice) + card.b.bonus : null;
  let success = card.b ? totalA >= totalB : true;
  let reason = null;
  if (card.autoFail) {
    success = false;
    reason = card.autoFail;
  } else if (a.dice.length === 2 && natural === 2) {
    success = false;
    reason = "MWD.Chat.Natural2";
  } else if (card.requireNatural && natural < card.requireNatural) {
    success = false;
    reason = "MWD.Chat.NeedNatural";
  }
  return { natural, totalA, totalB, success, reason };
}

/** HTML content of a card. */
export async function renderCard(card) {
  const result = outcome(card);
  const side = (s, total) => s && {
    ...s,
    total,
    bonusLabel: signed(s.bonus),
    parts: (s.parts ?? []).filter((p) => p.value).map((p) => ({ ...p, valueLabel: signed(p.value) }))
  };
  const isAttack = ["personal", "ranged", "physical"].includes(card.kind);
  const context = {
    card,
    a: side(card.a, result.totalA),
    b: side(card.b, result.totalB),
    result,
    resultLabel: game.i18n.localize(result.success
      ? (isAttack ? "MWD.Chat.Hit" : "MWD.Chat.Success")
      : (isAttack ? "MWD.Chat.Miss" : "MWD.Chat.Failure")),
    reasonLabel: result.reason ? game.i18n.format(result.reason, { n: card.requireNatural ?? "" }) : null,
    edgeA: !card.a.edgeUsed && card.a.edgeActor,
    edgeB: card.b && !card.b.edgeUsed && card.b.edgeActor,
    damage: card.damage,
    showDamage: result.success && card.damage && !card.applied,
    applied: card.applied
  };
  return foundry.applications.handlebars.renderTemplate(TEMPLATE, context);
}

/** Post a new roll card. */
export async function postCard(card, { rolls = [], speaker } = {}) {
  await prepareDamage(card);
  const content = await renderCard(card);
  return ChatMessage.implementation.create({
    content,
    rolls,
    speaker: speaker ?? ChatMessage.implementation.getSpeaker(),
    flags: { [SYSTEM_ID]: { card } }
  });
}

/**
 * Save a changed card. Players can't edit messages they didn't write, so
 * the active GM does it for them.
 */
export async function saveCard(message, card) {
  await prepareDamage(card);
  if (message.isOwner) {
    const content = await renderCard(card);
    return message.update({ content, [`flags.${SYSTEM_ID}.card`]: card });
  }
  return emitToGM("saveCard", { messageId: message.id, card });
}

/** Handler run by the GM for saveCard requests. */
export async function gmSaveCard({ messageId, card }) {
  const message = game.messages.get(messageId);
  if (!message) return;
  const content = await renderCard(card);
  return message.update({ content, [`flags.${SYSTEM_ID}.card`]: card });
}

/** Roll damage the first time a card is a success (see combat.mjs). */
async function prepareDamage(card) {
  if (!card.damageSpec || card.damage) return;
  if (!outcome(card).success) return;
  const { rollDamage } = await import("./damage.mjs");
  card.damage = await rollDamage(card.damageSpec);
}
