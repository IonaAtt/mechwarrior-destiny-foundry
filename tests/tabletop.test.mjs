/**
 * Tabletop Integration and hardware conversion tests (no Foundry needed).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { EquipmentDatabase } from "../module/importer/equipment-db.mjs";
import { parseMtf } from "../module/importer/mtf-parser.mjs";
import { convertMech, destinyMovement, destinyHeatDissipation, destinyPoints, mechWeightClass } from "../module/rules/conversion.mjs";
import {
  twGunnery, twPiloting, startingPlotPoints, consciousnessTarget, pipsFromPilotDamage, destinyXPFromBattleXP,
  targetMovementModifier, attackerMovementModifier, rangeModifier, minimumRangeModifier, heatToHit, shutdownTarget,
  toHitParts, clusterHits, mechHitLocation, aimedShotHits, criticalHits, twSuccess, medalTier
} from "../module/rules/tabletop.mjs";
import { SPAS, spaConflicts, cpSpent } from "../module/rules/spas.mjs";

const db = new EquipmentDatabase(JSON.parse(fs.readFileSync(new URL("../data/equipment.json", import.meta.url))).equipment);
const load = (name) => {
  const { unit } = parseMtf(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"), db);
  return convertMech(unit, db);
};
const byKey = (locs) => Object.fromEntries(locs.map((l) => [l.key, [l.armor, l.structure]]));

test("conversion formulas", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map(destinyMovement), [1, 1, 1, 2, 3, 3, 4, 4, 4, 5, 5]);
  assert.equal(destinyHeatDissipation(10), 2);
  assert.equal(destinyHeatDissipation(13), 3);
  assert.equal(destinyPoints(1), 1);
  assert.equal(destinyPoints(10), 3);
  assert.equal(mechWeightClass(20), "light");
  assert.equal(mechWeightClass(70), "heavy");
});

test("UrbanMech UM-R60 matches the book example", () => {
  const r = load("urbanmech-um-r60.mtf");
  assert.equal(r.warnings.length, 0);
  assert.equal(r.system.movement, 1);
  assert.equal(r.system.heatDissipation, 2);
  assert.deepEqual(byKey(r.system.locations), {
    head: [3, 1], torso: [4, 3], rightArm: [3, 2], leftArm: [3, 2], rightLeg: [4, 2], leftLeg: [4, 2]
  });
  const [ac, sl] = r.groups;
  assert.ok(ac.primary);
  assert.equal(ac.damage, 4);
  assert.equal(ac.heat, 1);
  assert.equal(sl.damage, 1);
  assert.deepEqual(sl.ranges, { pointblank: 0, short: 0, medium: null, long: null });
});

test("Whitworth WTH-1 matches the book example", () => {
  const r = load("whitworth-wth-1.mtf");
  const [lrm, ml] = r.groups;
  assert.ok(lrm.primary);
  assert.equal(lrm.damage, 2);
  assert.equal(lrm.missiles, 2);
  assert.equal(lrm.maxDamage, 8);
  assert.equal(lrm.heat, 2);
  assert.equal(ml.damage, 5);
  assert.equal(ml.heat, 2);
});

test("Warhammer picks the PPC pair as primary weapon", () => {
  const r = load("warhammer-whm-6r.mtf");
  assert.ok(r.groups[0].primary);
  assert.match(r.groups[0].name, /PPC/);
  assert.ok(r.groups.length <= 5);
});

test("TW record keeps armor, structure and weapon ranges", () => {
  const rec = load("whitworth-wth-1.mtf").system.tw;
  assert.ok(rec.sections.find((s) => s.key === "ct").armorMax > 0);
  const lrm = rec.weapons.find((w) => /LRM/.test(w.name));
  assert.equal(lrm.rack, 10);
  assert.ok(lrm.short > 0 && lrm.medium > lrm.short && lrm.long > lrm.medium);
});

test("TW skills from Destiny skill + attribute", () => {
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 13].map(twGunnery), [6, 5, 4, 4, 3, 3, 2, 1, 0, 0]);
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map(twPiloting), [6, 5, 5, 4, 3, 2, 1, 0]);
  assert.equal(startingPlotPoints(7), 5);
  assert.equal(startingPlotPoints(3), 3);
});

test("pilot damage and return to Destiny", () => {
  assert.equal(consciousnessTarget(0), null);
  assert.deepEqual([1, 2, 3, 4, 5].map(consciousnessTarget), [3, 5, 7, 10, 11]);
  assert.equal(consciousnessTarget(6), Infinity);
  assert.equal(pipsFromPilotDamage(2), 6);
  assert.equal(destinyXPFromBattleXP(7), 3);
});

test("to-hit modifiers", () => {
  assert.equal(targetMovementModifier(0), 0);
  assert.equal(targetMovementModifier(5, { jumped: true }), 3);
  assert.equal(targetMovementModifier(25), 6);
  assert.equal(attackerMovementModifier("jumped"), 3);
  assert.equal(attackerMovementModifier("jumped", { jumpingJack: true }), 1);
  assert.equal(rangeModifier("long"), 4);
  assert.equal(rangeModifier("long", { sniper: true }), 2);
  assert.equal(rangeModifier("medium", { rangeMaster: "medium" }), 0);
  assert.equal(rangeModifier("short", { rangeMaster: "medium" }), 2);
  assert.equal(minimumRangeModifier(6, 2), 5);
  assert.equal(minimumRangeModifier(6, 7), 0);
  assert.deepEqual([7, 8, 13, 17, 24].map(heatToHit), [0, 1, 2, 3, 4]);
  assert.equal(shutdownTarget(13), null);
  assert.equal(shutdownTarget(14), 4);
  assert.equal(shutdownTarget(30), Infinity);
  const parts = toHitParts({ attackerMove: "walked", targetHexes: 6, range: "medium", heat: 9 });
  assert.deepEqual(parts, [
    { label: "attackerMove", value: 1 }, { label: "targetMove", value: 2 },
    { label: "range", value: 2 }, { label: "heat", value: 1 }
  ]);
});

test("cluster hits, locations and criticals", () => {
  assert.equal(clusterHits(10, 7), 6);
  assert.equal(clusterHits(20, 12), 20);
  assert.equal(clusterHits(6, 2), 2);
  assert.equal(clusterHits(6, 11, 4), 6);
  assert.deepEqual(mechHitLocation(7, "front"), { location: "ct", rear: false, tac: false });
  assert.deepEqual(mechHitLocation(7, "rear"), { location: "ct", rear: true, tac: false });
  assert.equal(mechHitLocation(2, "front").tac, true);
  assert.equal(mechHitLocation(12, "left").location, "hd");
  assert.equal(mechHitLocation(4, "front", { quad: true }).location, "frl");
  assert.equal(mechHitLocation(6, "front", { table: "punch" }).location, "hd");
  assert.ok(aimedShotHits(7) && !aimedShotHits(9));
  assert.deepEqual(criticalHits(7), { crits: 0, blownOff: false });
  assert.deepEqual(criticalHits(9), { crits: 1, blownOff: false });
  assert.deepEqual(criticalHits(12, { location: "la" }), { crits: 0, blownOff: true });
  assert.deepEqual(criticalHits(11, { modifier: 1, location: "ct" }), { crits: 3, blownOff: false });
  assert.ok(twSuccess(8, 8) && !twSuccess(12, 13));
});

test("SPAs catalog and limits", () => {
  assert.ok(Object.keys(SPAS).length >= 50);
  for (const [k, s] of Object.entries(SPAS)) assert.ok(Number.isInteger(s.cp) && s.cp > 0, k);
  assert.equal(cpSpent([{ cp: 2 }, { cp: "1" }]), 3);
  assert.ok(Array.isArray(spaConflicts(Object.keys(SPAS))));
  assert.equal(medalTier("nonexistent", 3), null);
});
