/**
 * Plot Points (players and GM pool), Edge and the start of a game session.
 */
import { MWD, SYSTEM_ID } from "./config.mjs";
import { emitToGM, registerSocketHandler } from "./socket.mjs";

const i18n = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

export const PLOT_USES = [
  "shakeUp", "doubleTime", "firstAid", "takeHit", "dishCold", "head", "eject", "pushLimit",
  "fightThrough", "downgrade", "support", "twist", "other"
];

export function registerPlotPointSettings() {
  game.settings.register(SYSTEM_ID, "gmPlotPoints", {
    name: "MWD.Settings.GMPool",
    scope: "world",
    config: false,
    type: Number,
    default: MWD.plotPoints.gmStart,
    onChange: () => ui.actors?.render()
  });
  registerSocketHandler("gmPool", ({ delta }) => changeGMPool(delta));
}

export function getGMPool() {
  return game.settings.get(SYSTEM_ID, "gmPlotPoints");
}

/** Change the GM pool (GM only; players go through the socket). */
export async function changeGMPool(delta) {
  if (!game.user.isGM) return emitToGM("gmPool", { delta });
  return game.settings.set(SYSTEM_ID, "gmPlotPoints", Math.max(0, getGMPool() + delta));
}

/**
 * A player spends one Plot Point; it goes to the GM pool.
 * @returns {Promise<boolean>} whether it was spent
 */
export async function spendPlotPoint(actor, use = "other", { quiet = false } = {}) {
  const value = actor.system.plotPoints.value;
  if (value < 1) {
    ui.notifications.warn(i18n("MWD.Warn.NoPlotPoints"));
    return false;
  }
  await actor.update({ "system.plotPoints.value": value - 1 });
  await changeGMPool(1);
  if (!quiet) {
    await ChatMessage.implementation.create({
      content: `<div class="mwd-report"><b>${i18n("MWD.Plot.Spent", { name: actor.name })}</b>: ${i18n(`MWD.Plot.Use.${use}`)}</div>`,
      speaker: ChatMessage.implementation.getSpeaker({ actor })
    });
  }
  return true;
}

/** Dialog: spend a Plot Point and choose what for. First Aid heals one box at once. */
export async function plotPointDialog(actor) {
  const options = PLOT_USES.map((u) => `<option value="${u}">${i18n(`MWD.Plot.Use.${u}`)}</option>`).join("");
  const data = await foundry.applications.api.DialogV2.prompt({
    window: { title: i18n("MWD.Plot.Spend") },
    content: `<div class="mwd-form"><p>${i18n("MWD.Plot.Have", { n: actor.system.plotPoints.value })}</p>
      <div class="form-group"><label>${i18n("MWD.Plot.What")}</label><select name="use">${options}</select></div>
      <div class="form-group"><label>${i18n("MWD.Plot.HealTrack")}</label><select name="track">
        <option value="physical">${i18n("MWD.CM.physical")}</option><option value="fatigue">${i18n("MWD.CM.fatigue")}</option></select></div></div>`,
    ok: {
      label: i18n("MWD.Plot.Spend"),
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
    },
    rejectClose: false
  });
  if (!data) return;
  if (!await spendPlotPoint(actor, data.use)) return;
  if (data.use === "firstAid") {
    const path = `system.condition.${data.track}.damage`;
    await actor.update({ [path]: Math.max(0, foundry.utils.getProperty(actor, path) - 1) });
  }
}

/** Spend one point of Edge. */
export async function spendEdge(actor) {
  const value = actor.system.edge.value;
  if (value < 1) {
    ui.notifications.warn(i18n("MWD.Warn.NoEdge"));
    return false;
  }
  await actor.update({ "system.edge.value": value - 1 });
  return true;
}

/**
 * New game session (GM): every character gets back their Edge and starts
 * with 3 Plot Points; the GM pool goes back to 1.
 */
export async function newSession() {
  if (!game.user.isGM) return;
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: i18n("MWD.Plot.NewSession") },
    content: `<p>${i18n("MWD.Plot.NewSessionText")}</p>`,
    rejectClose: false
  });
  if (!ok) return;
  for (const actor of game.actors.filter((a) => a.type === "character")) {
    await actor.update({
      "system.edge.value": actor.system.attributes.edg,
      "system.plotPoints.value": MWD.plotPoints.start
    });
  }
  await game.settings.set(SYSTEM_ID, "gmPlotPoints", MWD.plotPoints.gmStart);
  ui.notifications.info(i18n("MWD.Plot.NewSessionDone"));
}

/** Buttons in the Actors tab: GM pool and new session. */
export function addDirectoryButtons(app, html) {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html[0];
  if (!root || root.querySelector(".mwd-directory")) return;
  const box = document.createElement("div");
  box.className = "mwd-directory";
  box.innerHTML = `
    <span class="mwd-gm-pool" title="${i18n("MWD.Plot.GMPool")}"><i class="fa-solid fa-masks-theater"></i> ${i18n("MWD.Plot.GMPool")}: <b>${getGMPool()}</b></span>
    <button type="button" data-mwd="pool-minus" title="-1"><i class="fa-solid fa-minus"></i></button>
    <button type="button" data-mwd="pool-plus" title="+1"><i class="fa-solid fa-plus"></i></button>
    <button type="button" data-mwd="session"><i class="fa-solid fa-rotate"></i> ${i18n("MWD.Plot.NewSession")}</button>`;
  box.querySelector('[data-mwd="pool-minus"]').addEventListener("click", () => changeGMPool(-1));
  box.querySelector('[data-mwd="pool-plus"]').addEventListener("click", () => changeGMPool(1));
  box.querySelector('[data-mwd="session"]').addEventListener("click", () => newSession());
  const footer = root.querySelector(".directory-footer") ?? root.querySelector("footer");
  if (footer) footer.append(box);
  else root.append(box);
}
