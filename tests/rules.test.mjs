/**
 * Rules tests (no Foundry needed): node --test tests/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedBoxes, rowSizes, trackState, meleeDamageBonus, personalDamage, kiaDifficulty } from "../module/rules/condition.mjs";
import {
  mechRangeFromSpaces, personalRangeFromSpaces, rangeModifier, rangeLabel, coolDown, maxMovement,
  missileDamage, applyHardwareDamage, resolveCritical, physicalDamage, clusters, locationForRoll, heatAttackModifier
} from "../module/rules/hardware.mjs";
import { MWD } from "../module/config.mjs";

test("Condition Monitor boxes crossed out by STR/WIL", () => {
  assert.deepEqual(blockedBoxes(5), [0, 0]);
  assert.deepEqual(blockedBoxes(4), [1, 0]);
  assert.deepEqual(blockedBoxes(3), [1, 1]);
  assert.deepEqual(blockedBoxes(2), [2, 1]);
  assert.deepEqual(blockedBoxes(1), [2, 2]);
  assert.deepEqual(rowSizes(1), [1, 1, 3, 3]);
});

test("Wound modifier follows the last full row", () => {
  // STR 2: rows of 1, 2, 3, 3 boxes.
  assert.equal(trackState(0, 2).modifier, 0);
  assert.equal(trackState(1, 2).modifier, -1);
  assert.equal(trackState(3, 2).modifier, -2);
  assert.equal(trackState(5, 2).modifier, -2);
  assert.equal(trackState(6, 2).modifier, -3);
  const full = trackState(9, 2);
  assert.equal(full.modifier, -4);
  assert.equal(full.staggered, false);
  const staggered = trackState(10, 2);
  assert.equal(staggered.staggered, true);
  assert.equal(staggered.capacity, 10);
  assert.equal(staggered.conTarget, 11);
  assert.equal(trackState(6, 2).conTarget, 7);
  assert.equal(trackState(0, 2).conTarget, null);
  assert.equal(trackState(1, 2, { ignoreFirst: true }).modifier, 0);
});

test("Lucy's example: 11 Physical damage with STR 5 fills three rows (CON 7)", () => {
  const s = trackState(11, 5);
  assert.equal(s.completedRows, 3);
  assert.equal(s.conTarget, 7);
});

test("Melee damage bonus from STR", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(meleeDamageBonus), [0, 0, 1, 1, 2, 2]);
});

test("Personal damage: armor type reduction, then armor, then the monitor", () => {
  const armor = { value: 2, reduction: { type: "E", amount: 1 } };
  assert.deepEqual(personalDamage({ amount: 4, type: "E" }, armor), { armor: 2, condition: 1, track: "physical" });
  assert.deepEqual(personalDamage({ amount: 4, type: "B" }, armor), { armor: 2, condition: 2, track: "physical" });
  assert.deepEqual(personalDamage({ amount: 2, fatigue: true }, armor), { armor: 0, condition: 2, track: "fatigue" });
  assert.deepEqual(personalDamage({ amount: 3 }, null, -1), { armor: 0, condition: 2, track: "physical" });
  assert.equal(kiaDifficulty(1), "easy");
  assert.equal(kiaDifficulty(5), "hard");
});

test("Ranges from grid spaces", () => {
  assert.equal(mechRangeFromSpaces(0), "pointblank");
  assert.equal(mechRangeFromSpaces(2), "medium");
  assert.equal(mechRangeFromSpaces(9), "long");
  assert.equal(personalRangeFromSpaces(1), "near");
  assert.equal(rangeModifier({ medium: -2 }, "medium"), -2);
  assert.equal(rangeModifier({ long: null }, "long"), null);
  assert.equal(rangeLabel(0), "OK");
  assert.equal(rangeLabel(-2), "–2");
  assert.equal(rangeLabel(null), "—");
});

test("Missile dice: 1–3 score, 4–6 don't, capped by Max Damage", () => {
  // Archer: 8+MM (Max 14), dice 1 and 3.
  assert.deepEqual(missileDamage(8, [1, 3], 14), [1, 3]);
  // Thunderbolt: 6+M (Max 7), die 3 → 1.
  assert.deepEqual(missileDamage(6, [3], 7), [1]);
  assert.deepEqual(missileDamage(1, [4], 3), []);
});

test("Heat: cool down, shutdown and ammo rolls", () => {
  let r = coolDown({ heat: 4, dissipation: 2, engineHits: 0, shutdown: false, ammoWeapons: true });
  assert.equal(r.heat, 2);
  assert.equal(r.shutdownRoll, false);
  r = coolDown({ heat: 6, dissipation: 2, engineHits: 1, shutdown: false, ammoWeapons: true });
  assert.equal(r.heat, 5);
  assert.equal(r.autoShutdown, true);
  assert.equal(r.ammoRoll, true);
  r = coolDown({ heat: 5, dissipation: 2, shutdown: false, ammoWeapons: false });
  assert.equal(r.shutdownRoll, true);
  assert.equal(r.ammoRoll, false);
  r = coolDown({ heat: 5, dissipation: 2, shutdown: true });
  assert.equal(r.restart, "roll");
  r = coolDown({ heat: 3, dissipation: 2, shutdown: true });
  assert.equal(r.restart, "auto");
  assert.equal(heatAttackModifier(2), -1);
  assert.equal(heatAttackModifier(1), 0);
});

test("Maximum Movement", () => {
  assert.equal(maxMovement({ type: "mech", movement: 3, heat: 1 }), 2);
  assert.equal(maxMovement({ type: "vehicle", movement: 5, heat: 3, motiveHits: 1 }), 3);
  assert.equal(maxMovement({ type: "mech", movement: 4, legDestroyed: true }), 1);
  assert.equal(maxMovement({ type: "mech", movement: 4, gyroHits: 2 }), 0);
  assert.equal(maxMovement({ type: "mech", movement: 4, shutdown: true }), 0);
});

function wasp() {
  const locs = MWD.locationTemplates.mech.map((t) => ({
    key: t.key, hits: t.hits, critOn: t.critOn, transfer: t.transfer ?? "",
    armor: { value: 2, max: 2 }, structure: { value: 1, max: 1 }, destroyed: false
  }));
  locs.find((l) => l.key === "rightArm").armor.value = 0;
  return { type: "mech", locations: locs, structure: { value: 0, max: 0 } };
}

test("Wasp example: arm destroyed, damage moves to the torso, critical check", () => {
  const { unit, events } = applyHardwareDamage(wasp(), [{ location: "rightArm", amount: 4, roll: 3 }]);
  const arm = unit.locations.find((l) => l.key === "rightArm");
  const torso = unit.locations.find((l) => l.key === "torso");
  assert.equal(arm.destroyed, true);
  assert.equal(torso.armor.value, 0);
  assert.equal(torso.structure.value, 0);
  assert.equal(torso.destroyed, true);
  assert.ok(events.some((e) => e.type === "transfer" && e.to === "torso"));
  assert.ok(events.some((e) => e.type === "unitDestroyed"));
});

test("A roll of 2 on the torso checks for a critical hit even without Structure damage", () => {
  const { events } = applyHardwareDamage(wasp(), [{ location: "torso", amount: 1, roll: 2 }]);
  assert.ok(events.some((e) => e.type === "critCheck" && e.location === "torso"));
});

test("Aerospace fighters share Structure and check criticals on 2+ damage", () => {
  const unit = {
    type: "aerospace",
    locations: MWD.locationTemplates.aerospace.map((t) => ({ key: t.key, hits: t.hits, critOn: [], transfer: "", armor: { value: 1, max: 1 }, structure: { value: 0, max: 0 }, destroyed: false })),
    structure: { value: 3, max: 3 }
  };
  const { unit: after, events } = applyHardwareDamage(unit, [{ location: "nose", amount: 2 }, { location: "aft", amount: 3 }]);
  assert.equal(after.structure.value, 0);
  assert.equal(after.destroyed, true);
  assert.equal(events.filter((e) => e.type === "critCheck").length, 2);
});

test("Vehicles: motive check on every hit, destroyed when a location loses its Structure", () => {
  const unit = {
    type: "vehicle",
    locations: MWD.locationTemplates.vehicle.map((t) => ({ key: t.key, hits: t.hits, critOn: t.critOn, transfer: "", armor: { value: 1, max: 1 }, structure: { value: 1, max: 1 }, destroyed: false })),
    structure: { value: 0, max: 0 }
  };
  const { unit: after, events } = applyHardwareDamage(unit, [{ location: "rear", amount: 2, roll: 3 }]);
  assert.ok(events.some((e) => e.type === "motiveCheck"));
  assert.equal(after.destroyed, true);
  assert.equal(locationForRoll(unit.locations, 7).key, "front");
});

test("Critical hits reroll effects that can't apply and pass arm hits to the torso", () => {
  const rolls = [2, 3]; // arm 2 = weapon (none there) → torso 3 = gyro
  const res = resolveCritical({ type: "mech", location: "leftArm" }, () => rolls.shift(), { weapon: () => false, ammo: () => false });
  assert.equal(res.location, "torso");
  assert.equal(res.effect, "gyro");
  const ammo = resolveCritical({ type: "mech", location: "torso" }, () => 1, { ammo: (l) => l === "torso" });
  assert.equal(ammo.effect, "ammo");
  const leg = resolveCritical({ type: "mech", location: "rightLeg" }, () => 4, {});
  assert.equal(leg.effect, "legMove");
});

test("Physical attack damage", () => {
  assert.equal(physicalDamage("kick", { tonnage: 60 }).damage, 4);
  assert.equal(physicalDamage("punch", { tonnage: 60 }).damage, 2);
  assert.equal(physicalDamage("punch", { tonnage: 45 }).damage, 2);
  const charge = physicalDamage("charge", { tonnage: 60, movement: 3, targetTonnage: 45 });
  assert.deepEqual([charge.damage, charge.self], [6, 2]);
  assert.deepEqual(clusters(5), [2, 2, 1]);
});
