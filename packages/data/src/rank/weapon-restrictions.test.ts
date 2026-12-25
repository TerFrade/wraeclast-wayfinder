// The field weapon_restrictions of RePoE skills.json is only an automatic check of the Path of Building weapon needs (D-126, decision 13; C58).
// It gives no weapon answer. A new difference between the two sources makes this test fail.

import { describe, expect, it } from "vitest";
import { weaponClassTable } from "../intent/weapon-check.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import { loadToolData } from "./load-tool-data.js";
import { requirementOf } from "./weapons.js";
import { PASSIVE_SHIELD_IDS } from "./weapon-pairs.js";

const { objects, rules } = loadToolData({ allowUnverified: true });
const entries = readSnapshotJson(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }), "repoe-poe2", "data/skills.json") as Record<string, { active_skill?: { weapon_restrictions?: string[] } }>;
const classes = weaponClassTable(objects).byId;
const text = (items: Iterable<string>): string => [...new Set(items)].sort().join(", ");

/** The weapon and off-hand items that a Path of Building text allows, without its pairs. TrapTool is a weapon that the class table does not know. */
function itemsOf(requirement: string): string {
  const need = requirementOf(requirement);
  if (need.kind === "not-weapon") return requirement;
  if (need.kind === "weapons") return text([...need.ids, ...(need.equipment ?? []).flatMap(({ main, offHand }) => [main, ...(offHand ?? [])])]);
  if (need.kind === "shield") return text(need.named ?? PASSIVE_SHIELD_IDS.filter((id) => need.shields === "any" || id !== "Buckler"));
  const isRanged = (id: string): boolean => ["Bow", "Crossbow", "TrapTool"].includes(id);
  const martial = [...classes].filter(([id, kind]) => (kind === "martial" || id === "TrapTool") && !need.excluded.includes(id) && !(need.melee && isRanged(id))).map(([id]) => id);
  return text([...martial, ...(need.unarmed ? ["Unarmed"] : [])]);
}

/** The weapon types of the first granted skill that has the field. Another granted skill can have a wide list. */
const restrictionOf = (grantsSkills: readonly string[]): string[] | undefined =>
  grantsSkills.map((id) => entries[id]?.active_skill?.weapon_restrictions).find((list) => list !== undefined && list.length > 0);

const compared = objects.skills.flatMap(({ id, displayName, grantsSkills }) => {
  const field = restrictionOf(grantsSkills);
  const requirement = rules.weaponRequirements.get(id);
  return field === undefined ? [] : [{ name: displayName, field, requirement }];
});
const both = compared.flatMap(({ requirement, ...rest }) => (requirement === undefined ? [] : [{ ...rest, requirement }]));

/** The items are different, and each source has its own value here. "Thrown Shield" is in the field, and Path of Building does not name it. Soul Crystal names an ascendancy, not a weapon. */
const OTHER_ITEMS: Readonly<Record<string, { field: string; pathOfBuilding: string }>> = {
  "Raise Shield": { field: "CrestShield, Targe, Thrown Shield, TowerShield", pathOfBuilding: "Armoured Shield" },
  "Soaring Midnight": { field: "Buckler, CrestShield, Targe, Thrown Shield, TowerShield", pathOfBuilding: "Any Shield" },
  "Shield Throw": { field: "Buckler, Targe, Thrown Shield", pathOfBuilding: "Buckler, Targe" },
  "Soul Crystal: {0}": { field: "Staff", pathOfBuilding: "The Unborn Lich" },
};
/** The items are the same, but the field cannot say that two of them must be equipped together. So it is wider than Path of Building. */
const LOST_PAIRS: readonly string[] = ["Cyclone", "Duplicity", "Gladiator's Prowess"];

describe("the field weapon_restrictions against the weapon needs of Path of Building", () => {
  it("is on each skill with a weapon need", () => {
    expect(both).toHaveLength(251);
    expect(rules.weaponRequirements.size).toBe(objects.skills.filter(({ id, grantsSkills }) => rules.weaponRequirements.has(id) && restrictionOf(grantsSkills) !== undefined).length);
  });

  it("names the same items, with only the known exceptions", () => {
    const different = both.filter(({ field, requirement }) => text(field) !== itemsOf(requirement));
    expect(Object.fromEntries(different.map(({ name, field, requirement }) => [name, { field: text(field), pathOfBuilding: requirement }]))).toEqual(OTHER_ITEMS);
    expect(different).toHaveLength(Object.keys(OTHER_ITEMS).length);
  });

  it("loses only the known pairs", () => {
    const pairs = both.filter(({ requirement }) => {
      const need = requirementOf(requirement);
      return need.kind === "weapons" && need.equipment !== undefined;
    });
    expect(pairs.map(({ name }) => name).sort()).toEqual(LOST_PAIRS);
  });

  it("names the skills that only the field knows, as a lead for C39", () => {
    // Rending Dash, Savage Fury, Summon Companion, Fragments Of The Past, the Quarterstaff Parry and the unique Heralds have no answer from another source.
    expect([...new Set(compared.filter(({ requirement }) => requirement === undefined).map(({ name }) => name))].sort()).toEqual([
      "Axe Slash", "Claw Stab", "Cluster Trap", "Concussive Trap", "Contingency Plan", "Detonate", "Electrocution Trap", "Elemental Siphon", "Fire Trap", "Flail Strike",
      "Fragments Of The Past", "Freezing Trap", "Herald of Ash", "Herald of Ice", "Herald of Thunder", "Null Trap", "Parry", "Playtest Attack", "Playtest Slam", "Poison Trap",
      "Rending Dash", "Savage Fury", "Shrapnel Trap", "Spinning Inferno", "Summon Companion", "The Stars Answer", "Weaver's Trap",
    ]);
  });
});
