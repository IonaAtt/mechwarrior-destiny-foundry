/**
 * Requests that only a GM can carry out (editing other people's chat cards,
 * damaging Actors a player doesn't own, the GM's Plot Point pool).
 */
import { SYSTEM_ID } from "./config.mjs";

const CHANNEL = `system.${SYSTEM_ID}`;
const handlers = {};

/** True on the one client that acts for the GMs. */
export function isActiveGM() {
  return game.user.isGM && game.users.activeGM?.id === game.user.id;
}

export function registerSocketHandler(action, fn) {
  handlers[action] = fn;
}

export function initSocket() {
  game.socket.on(CHANNEL, async (data) => {
    if (!isActiveGM()) return;
    const fn = handlers[data?.action];
    if (fn) await fn(data.payload ?? {}, data.userId);
  });
}

/** Run an action as GM: directly if this user is the active GM, else through the socket. */
export async function emitToGM(action, payload) {
  if (isActiveGM()) return handlers[action]?.(payload, game.user.id);
  if (!game.users.activeGM) {
    ui.notifications.warn(game.i18n.localize("MWD.Warn.NoGM"));
    return null;
  }
  game.socket.emit(CHANNEL, { action, payload, userId: game.user.id });
  return null;
}
