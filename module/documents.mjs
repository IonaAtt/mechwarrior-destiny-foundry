import { MWD } from "./config.mjs";
import { defaultLocations } from "./data/hardware.mjs";

/** Actor document: sensible defaults when an Actor is created. */
export class MWDActor extends Actor {
  async _preCreate(data, options, user) {
    if ((await super._preCreate(data, options, user)) === false) return false;
    const changes = {};
    if (this.type === "character") {
      changes["prototypeToken.actorLink"] = true;
      changes["prototypeToken.disposition"] = CONST.TOKEN_DISPOSITIONS.FRIENDLY;
    }
    if (this.type === "hardware") {
      if (!data.system?.locations?.length) changes["system.locations"] = defaultLocations(this.system.hwType);
      changes["prototypeToken.bar1"] = { attribute: "heatBar" };
    } else {
      changes["prototypeToken.bar1"] = { attribute: "health" };
      changes["prototypeToken.bar2"] = { attribute: "stamina" };
    }
    this.updateSource(changes);
  }

  /** Hardware units a character is piloting. */
  get pilotedHardware() {
    if (this.type === "hardware") return [];
    return game.actors.filter((a) => a.type === "hardware" && a.system.pilot === this.id);
  }
}

/** Item document: Gunnery and Piloting get a default specialty. */
export class MWDItem extends Item {
  async _preCreate(data, options, user) {
    if ((await super._preCreate(data, options, user)) === false) return false;
    if (this.type === "skill" && data.system?.key && !data.system?.attribute) {
      this.updateSource({ "system.attribute": MWD.skills[data.system.key] ?? "int" });
    }
  }
}
