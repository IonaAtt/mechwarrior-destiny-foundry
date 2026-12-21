/**
 * Equipment catalog lookup (weapons, ammo, misc equipment).
 *
 * The data comes from data/equipment.json, built from MegaMek's catalog by
 * tools/build-equipment.py. Lookup follows MekBay's EquipmentRegistry:
 * exact internal id, then case-insensitive id, then aliases and names,
 * preferring the unit's tech base (IS or Clan).
 */
export class EquipmentDatabase {
  /** @param {Record<string, object>} equipment  Map of internal id to entry. */
  constructor(equipment) {
    this.equipment = equipment;
    this.byId = new Map();
    this.variants = new Map();
    for (const [id, item] of Object.entries(equipment)) {
      item.id = id;
      const key = id.trim().toLowerCase();
      if (!this.byId.has(key)) this.byId.set(key, item);
      this.#addVariant(key, item);
    }
    for (const item of Object.values(equipment)) {
      for (const name of [item.name, ...(item.aliases ?? [])]) {
        if (name) this.#addVariant(name.trim().toLowerCase(), item);
      }
    }
  }

  #addVariant(key, item) {
    const list = this.variants.get(key) ?? [];
    if (!list.includes(item)) list.push(item);
    this.variants.set(key, list);
  }

  /**
   * Find an equipment entry by the name used in an .mtf file.
   * @param {string} name
   * @param {"IS"|"Clan"} techBase
   */
  find(name, techBase = "IS") {
    if (!name) return null;
    if (this.equipment[name]) return this.equipment[name];
    const key = name.trim().toLowerCase();
    if (this.byId.has(key)) return this.byId.get(key);
    const list = this.variants.get(key);
    if (list?.length) {
      return list.find((i) => i.techBase === techBase)
        ?? list.find((i) => i.techBase === "All")
        ?? list[0];
    }
    // "Clan ER Large Laser" / "IS Ammo AC/20" style prefixes.
    const prefixed = key.match(/^(clan|is)\s+(.*)$/);
    if (prefixed) return this.find(prefixed[2], prefixed[1] === "clan" ? "Clan" : "IS");
    return null;
  }

  /** Load the catalog bundled with the system (Foundry only). */
  static async load(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
    const json = await response.json();
    return new EquipmentDatabase(json.equipment);
  }
}
