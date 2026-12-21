"""Build data/equipment.json from MekBay's equipment catalog.

Usage: python3 -I tools/build-equipment.py <mekbay>/public/online-assets/static/equipment.json data/equipment.json
Source data: MegaMek (CC BY-NC-SA 4.0 / GPL-3.0). Keeps only what the Foundry system needs.
"""
import json, sys

src, dst = sys.argv[1], sys.argv[2]
raw = json.load(open(src, encoding="utf-8"))["equipment"]
out = {}
for key, e in raw.items():
    flags = e.get("flags", [])
    # Skip Battle Armor / ProtoMek-only weapons; keep anything a 'Mech can mount.
    if ("F_BA_WEAPON" in flags or "F_PROTO_WEAPON" in flags) and "F_MEK_WEAPON" not in flags:
        continue
    stats = e.get("stats", {})
    item = {
        "type": e["type"],
        "name": e["name"],
        "techBase": e.get("tech", {}).get("base", "All"),
        "tonnage": stats.get("tonnage"),
        "slots": stats.get("criticalSlots"),
    }
    if e.get("shortName"): item["shortName"] = e["shortName"]
    if e.get("aliases"): item["aliases"] = e["aliases"]
    if stats.get("explosive"): item["explosive"] = True
    if stats.get("hittable") is False: item["hittable"] = False
    if stats.get("toHitModifier"): item["toHitModifier"] = stats["toHitModifier"]
    if flags: item["flags"] = flags
    if e.get("modes") and any(e["modes"]): item["modes"] = e["modes"]
    w = e.get("weapon")
    if w:
        item["weapon"] = {k: w[k] for k in ("damage", "rackSize", "ammoType", "heat", "ranges", "minRange", "explosionDamage") if k in w}
    a = e.get("ammo")
    if a:
        item["ammo"] = {k: a[k] for k in ("type", "rackSize", "damagePerShot", "shots", "munitionType") if k in a}
    out[key] = item

json.dump({"source": "MegaMek equipment catalog via MekBay (CC BY-NC-SA 4.0)", "equipment": out},
          open(dst, "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
print(len(out), "items")
