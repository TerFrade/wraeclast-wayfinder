import { loadInherentOffHandGrants, loadWeaponRequirements } from "./load-ranking-data.js";
import { describe, expect, it } from "vitest";
import { makeFilters } from "../blueprint/filters.js";
import { buildObjects } from "../objects/build.js";
import type { SkillObject } from "../objects/schemas.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { loadToolData } from "./load-tool-data.js";
import { checkEquipmentPair, OFF_HAND_ITEM_IDS } from "./weapon-pairs.js";
import { loadoutWeaponAnswer, loadPoe2dbRequirements, weaponAnswer, type WeaponData } from "./weapons.js";

const skill = (id: string): SkillObject => ({ id, grantsSkills: [id], grantedSkills: [], tags: [], craftingTypes: null }) as unknown as SkillObject;
const data: WeaponData = {
  requirements: new Map([["Magma Barrier", "Any Shield"], ["Shield Charge", "Armoured Shield"], ["Duplicity", "Dagger & Parrying Shield, Dual Daggers"]]),
  lists: new Map([["Dagger Attack", ["Dagger"]]]),
  grants: new Map([["Sceptre Skill", new Set(["Sceptre"])], ["Wand Skill", new Set(["Wand"])]]),
  weaponTypeIds: new Set(["Dagger", "Sceptre", "Wand"]),
  poe2db: new Map(),
  classes: new Map(),
  grantOnly: new Set(["Sceptre Skill", "Wand Skill"]),
};
const answer = (name: string, main: string, offHand: string, weaponData = data) =>
  loadoutWeaponAnswer(skill(name), main, offHand, checkEquipmentPair(main, offHand), weaponData);

const all = ["Bow", "Claw", "Crossbow", "Dagger", "Flail", "One Hand Axe", "One Hand Mace", "One Hand Sword", "Sceptre", "Spear", "Staff", "Talisman", "TrapTool", "Two Hand Axe", "Two Hand Mace", "Two Hand Sword", "Unarmed", "Wand", "Warstaff"];

describe("the seven requirement texts of phase 4.1C", () => {
  // The expected values are from the table A2 of the brief. They are written by hand, not read from REQUIREMENT_TEXTS.
  type Case = { text: string; usable: string[]; unknown?: string[]; pairs: [main: string, offHand: string, state: "usable" | "not-usable" | "unknown"][] };
  const cases: Case[] = [
    { text: "Two Hand Sword", usable: ["Two Hand Sword"], pairs: [["One Hand Sword", "One Hand Sword", "not-usable"], ["One Hand Sword", "Shield", "not-usable"]] },
    { text: "Dagger", usable: ["Dagger"], pairs: [["Dagger", "Dagger", "usable"], ["Dagger", "Buckler", "usable"], ["One Hand Sword", "One Hand Sword", "not-usable"]] },
    { text: "One Hand Sword", usable: ["One Hand Sword"], pairs: [["One Hand Sword", "One Hand Sword", "usable"], ["One Hand Sword", "Shield", "usable"], ["Dagger", "Dagger", "not-usable"]] },
    { text: "One Hand Sword, Two Hand Sword", usable: ["One Hand Sword", "Two Hand Sword"], pairs: [["One Hand Sword", "One Hand Sword", "usable"], ["One Hand Sword", "Shield", "usable"], ["Dagger", "Dagger", "not-usable"]] },
    // A pair with a Two Hand Sword can depend on Giant's Blood. Thus one Two Hand Sword alone is unknown for "Dual Swords".
    { text: "Dual Swords", usable: ["One Hand Sword"], unknown: ["Two Hand Sword"], pairs: [["One Hand Sword", "One Hand Sword", "usable"], ["Two Hand Sword", "Two Hand Sword", "unknown"], ["One Hand Sword", "Two Hand Sword", "unknown"], ["Two Hand Sword", "One Hand Sword", "unknown"], ["One Hand Sword", "Shield", "not-usable"], ["Two Hand Sword", "Shield", "not-usable"], ["Dagger", "Dagger", "not-usable"]] },
    { text: "Dual Swords, Two Hand Sword", usable: ["One Hand Sword", "Two Hand Sword"], pairs: [["One Hand Sword", "One Hand Sword", "usable"], ["One Hand Sword", "Two Hand Sword", "unknown"], ["One Hand Sword", "Shield", "not-usable"], ["Two Hand Sword", "Shield", "usable"], ["Dagger", "Dagger", "not-usable"]] },
    { text: "Dagger & Parrying Shield, Dual Daggers", usable: ["Dagger"], pairs: [["Dagger", "Dagger", "usable"], ["Dagger", "Buckler", "usable"], ["Dagger", "Targe", "usable"], ["Dagger", "Shield", "unknown"], ["Dagger", "TowerShield", "not-usable"], ["Dagger", "Sceptre", "not-usable"], ["One Hand Sword", "One Hand Sword", "not-usable"]] },
  ];
  it.each(cases)("$text", ({ text, usable, unknown = [], pairs }) => {
    const weaponData: WeaponData = { ...data, requirements: new Map([["Made", text]]), weaponTypeIds: new Set(all) };
    const single = Object.fromEntries(all.map((weapon) => [weapon, weaponAnswer(skill("Made"), weapon, weaponData).state]));
    expect(single).toEqual(Object.fromEntries(all.map((weapon) => [weapon, usable.includes(weapon) ? "usable" : unknown.includes(weapon) ? "unknown" : "not-usable"])));
    expect(pairs.map(([main, offHand]) => [main, offHand, answer("Made", main, offHand, weaponData).state])).toEqual(pairs);
  });
});

describe("a PoB text and a poe2db line for one skill (D-122)", () => {
  const both = (text: string, line: string): WeaponData => ({ ...data, requirements: new Map([["Made", text]]), poe2db: new Map([["Made", line]]), weaponTypeIds: new Set(all) });
  const states = (weaponData: WeaponData, pairs: [main: string, offHand: string][]) => pairs.map(([main, offHand]) => answer("Made", main, offHand, weaponData));

  it("reads the text \"Buckler, Targe\" as the shields that can Parry", () => {
    const parry = { ...data, requirements: new Map([["Made", "Buckler, Targe"]]) };
    expect(["Buckler", "Targe", "Shield", "TowerShield", "Focus", "Dagger"].map((item) => answer("Made", "Dagger", item, parry).state))
      .toEqual(["usable", "usable", "unknown", "not-usable", "not-usable", "not-usable"]);
  });

  it("does not refuse a thrown shield that only poe2db names", () => {
    const shieldThrow = both("Buckler, Targe", "Bucklers, Thrown Shield, Targes");
    expect(["Buckler", "Targe", "Shield", "TowerShield", "Focus"].map((item) => answer("Made", "Dagger", item, shieldThrow).state)).toEqual(["usable", "usable", "unknown", "unknown", "not-usable"]);
  });

  it("gives unknown for an item that only one source allows, in each direction and in each hand", () => {
    const unknown = { state: "unknown", source: null };
    expect(states(both("Dagger", "Claws"), [["Dagger", "Buckler"], ["Claw", "Buckler"], ["Spear", "Buckler"]]))
      .toEqual([unknown, unknown, { state: "not-usable", source: "gem-text" }]);
    expect(states(both("Buckler, Targe", "Claws"), [["Claw", "Focus"], ["Dagger", "Buckler"], ["Claw", "Buckler"]]))
      .toEqual([unknown, unknown, { state: "usable", source: "gem-text" }]);
  });

  it("lets a PoB text decide only the item types that it names, with the real Parry and Raise Shield", () => {
    const { objects, rules } = loadToolData({ allowUnverified: true });
    const { answerOf } = makeFilters(objects, rules);
    const real = (id: string, main: string, offHand: string) => {
      const found = objects.skills.find((entry) => entry.id === id)!;
      return answerOf(found, main, offHand, checkEquipmentPair(main, offHand));
    };
    const parry = "Metadata/Items/Gem/SkillGemParry";
    const items = ["Buckler", "Targe", "TowerShield", "Shield", "CrestShield", "Focus"];
    expect(items.map((item) => real(parry, "Dagger", item))).toEqual([
      { state: "usable", source: "inherent-off-hand" }, { state: "usable", source: "gem-text" },
      { state: "unknown", source: "inherent-off-hand" }, { state: "unknown", source: "inherent-off-hand" },
      { state: "not-usable", source: "inherent-off-hand" }, { state: "not-usable", source: "inherent-off-hand" },
    ]);
    // "Armoured Shield" is a group text. It does not tell which Targes, Tower Shields or "Shield" items grant Raise Shield.
    expect(items.map((item) => real("Metadata/Items/Gem/SkillGemShieldBlock", "Dagger", item))).toEqual(
      ["not-usable", "unknown", "unknown", "unknown", "usable", "not-usable"].map((state) => ({ state, source: "inherent-off-hand" })),
    );
    // A pair with a warning stays unknown. A pair in conflict has no off-hand item.
    expect(["Buckler", "Targe"].map((item) => real(parry, "Two Hand Sword", item)?.state)).toEqual(["unknown", "unknown"]);
    expect(["Buckler", "Targe"].map((item) => real(parry, "Bow", item)?.state)).toEqual(["not-usable", "not-usable"]);
  });

  it("uses a PoB text only for an unknown item that it names, and only when the texts together allow it", () => {
    const states = new Map([["Buckler", "not-usable"], ["Targe", "unknown"], ["TowerShield", "usable"]] as const);
    const withItems = (weaponData: WeaponData): WeaponData => ({ ...weaponData, inherentOffHandGrants: new Map([["Made", states]]) });
    const of = (weaponData: WeaponData) => ["Buckler", "Targe", "TowerShield"].map((item) => answer("Made", "Dagger", item, withItems(weaponData)).state);
    const text = (value: string): WeaponData => ({ ...data, requirements: new Map([["Made", value]]) });
    expect(of(data)).toEqual(["not-usable", "unknown", "usable"]);
    expect(of(text("Buckler, Targe"))).toEqual(["not-usable", "usable", "usable"]);
    for (const other of ["Bow", "Armoured Shield", "Any Shield", "Dagger & Parrying Shield, Dual Daggers"]) expect(of(text(other)), other).toEqual(["not-usable", "unknown", "usable"]);
    expect(of(both("Buckler, Targe", "Bucklers, Targes"))).toEqual(["not-usable", "usable", "usable"]);
    // The two texts do not agree about a Targe.
    expect(of(both("Buckler, Targe", "Claws"))).toEqual(["not-usable", "unknown", "usable"]);
    // poe2db alone does not decide the item, and it does not make a group text of PoB more exact.
    expect(of({ ...data, poe2db: new Map([["Made", "Bucklers, Targes"]]) })).toEqual(["not-usable", "unknown", "usable"]);
    expect(of(both("Armoured Shield", "Bucklers, Targes"))).toEqual(["not-usable", "unknown", "usable"]);
  });

  it("keeps the answer when the two sources agree", () => {
    const text = "Any Martial Weapon, Unarmed";
    const martial = { ...both(text, text), classes: new Map([["Dagger", "martial"], ["Wand", "caster"]]) as WeaponData["classes"] };
    expect(states(martial, [["Dagger", "Buckler"], ["Wand", "Focus"]])).toEqual([{ state: "usable", source: "gem-text" }, { state: "not-usable", source: "gem-text" }]);
  });
});

describe("explicit equipment pairs", () => {
  it("shows the player name of a weapon in each message, and uses the ID for the answer", () => {
    expect(checkEquipmentPair("Warstaff", "Dagger")).toMatchObject({ state: "conflict", message: "You cannot equip Quarterstaff with Dagger in the off-hand." });
    expect(checkEquipmentPair("Dagger", "Warstaff")).toMatchObject({ state: "conflict", message: "You cannot equip Dagger with Quarterstaff in the off-hand." });
    expect(checkEquipmentPair("TrapTool", "Dagger")).toMatchObject({ state: "conflict", message: "You cannot equip Trap with Dagger in the off-hand." });
    expect(checkEquipmentPair("Dagger", "TrapTool")).toMatchObject({ state: "conflict", message: "You cannot equip Dagger with Trap in the off-hand." });
    expect(all).toEqual(expect.arrayContaining(["Warstaff", "TrapTool"]));
    for (const main of all) for (const offHand of [...all, ...OFF_HAND_ITEM_IDS]) {
      expect(checkEquipmentPair(main, offHand).message ?? "", `${main} ${offHand}`).not.toMatch(/Warstaff|TrapTool/);
    }
  });

  it("uses the Dagger observations and respects hand order", () => {
    expect(checkEquipmentPair("Dagger", "Sceptre").state).toBe("allowed");
    expect(checkEquipmentPair("Dagger", "Buckler").state).toBe("allowed");
    expect(checkEquipmentPair("Dagger", "Dagger").state).toBe("allowed");
    expect(checkEquipmentPair("Dagger", "Wand").state).toBe("conflict");
    expect(checkEquipmentPair("Sceptre", "Dagger").state).toBe("warning");
  });

  it("warns about unconfirmed pairs and keeps passive requirements", () => {
    expect(checkEquipmentPair("Spear", "Wand").state).toBe("warning");
    expect(checkEquipmentPair("Bow", "Wand").message).toContain("Arcane Archery");
    expect(checkEquipmentPair("Talisman", "Sceptre").message).toContain("non-unique Sceptre");
    expect(checkEquipmentPair("Two Hand Sword", "Shield").message).toContain("Giant's Blood");
    expect(checkEquipmentPair("Bow", "Quiver").state).toBe("allowed");
    expect(checkEquipmentPair("Staff", "Shield").state).toBe("conflict");
    expect(checkEquipmentPair("Staff", "Focus")).toMatchObject({ state: "warning", message: expect.stringContaining("Instruments of Power") });
  });

  it.each(["Shield", "Buckler", "Focus"])("permits general Unarmed with %s", (item) => {
    expect(checkEquipmentPair("Unarmed", item)).toMatchObject({ state: "allowed", source: expect.stringContaining("https://www.poe2wiki.net/wiki/Unarmed") });
    expect(checkEquipmentPair("Unarmed", "Dagger").state).toBe("conflict");
  });
});

describe("skill requirements for explicit equipment", () => {
  it("keeps the supplied grant and removes a grant that would need another item", () => {
    expect(weaponAnswer(skill("Sceptre Skill"), "Dagger", data).pair?.granting).toBe("Sceptre");
    expect(answer("Sceptre Skill", "Dagger", "Sceptre")).toEqual({ state: "usable", source: "base-item" });
    expect(answer("Sceptre Skill", "Dagger", "Buckler").state).toBe("not-usable");
    expect(answer("Wand Skill", "Dagger", "Sceptre").state).toBe("not-usable");
    expect(answer("Wand Skill", "Dagger", "Wand").state).toBe("not-usable");
  });

  it("keeps a main-hand result and leaves a grant from an unconfirmed pair unknown", () => {
    expect(answer("Dagger Attack", "Dagger", "Focus").state).toBe("usable");
    expect(answer("Wand Skill", "Spear", "Wand").state).toBe("unknown");
  });

  it("keeps Any Shield, Armoured Shield and compound Dagger requirements distinct", () => {
    expect(answer("Magma Barrier", "Dagger", "Buckler").state).toBe("usable");
    expect(answer("Shield Charge", "Dagger", "Buckler").state).toBe("not-usable");
    expect(answer("Shield Charge", "Dagger", "Targe").state).toBe("usable");
    expect(answer("Duplicity", "Dagger", "Buckler").state).toBe("usable");
    expect(answer("Duplicity", "Dagger", "Dagger").state).toBe("usable");
    expect(answer("Duplicity", "Dagger", "Shield").state).toBe("unknown");
    expect(answer("Duplicity", "Dagger", "Sceptre").state).toBe("not-usable");
  });

  it("uses the pinned base items to distinguish inherent skills and keeps mixed categories unknown", () => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const weaponData = { ...data, inherentOffHandGrants: loadInherentOffHandGrants(set) };
    expect(answer("ParryPlayer", "Dagger", "Buckler", weaponData).state).toBe("usable");
    expect(answer("ShieldBlockPlayer", "Dagger", "Buckler", weaponData).state).toBe("not-usable");
    expect(answer("ShieldBlockPlayer", "Dagger", "CrestShield", weaponData).state).toBe("usable");
    expect(answer("ShieldBlockPlayer", "Dagger", "Shield", weaponData).state).toBe("unknown");
  });

  it("uses pinned hand requirements for Mace Strike and Cyclone", () => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const objects = buildObjects(set);
    const { skills } = objects;
    const weaponData = { ...data, requirements: loadWeaponRequirements(set), poe2db: loadPoe2dbRequirements(objects) };
    const dual = skills.find((entry) => entry.grantsSkills.includes("MeleeMaceMacePlayer"))!;
    const single = skills.find((entry) => entry.grantsSkills.includes("Melee1HMacePlayer"))!;
    expect(dual.grantedSkills[0]?.activeSkillTypes).toContain("DualWieldOnly");
    const check = (entry: SkillObject, offHand: string) =>
      loadoutWeaponAnswer(entry, "One Hand Mace", offHand, checkEquipmentPair("One Hand Mace", offHand), weaponData);
    expect(check(dual, "Shield")).toEqual({ state: "not-usable", source: "hand-requirement" });
    expect(check(dual, "One Hand Mace").state).toBe("usable");
    expect(check(single, "Shield").state).toBe("usable");
    expect(weaponAnswer(dual, "One Hand Mace", weaponData).state).toBe("usable");
    expect(loadoutWeaponAnswer(dual, "Dagger", "One Hand Sword", checkEquipmentPair("Dagger", "One Hand Sword"), weaponData).state).toBe("not-usable");
    expect(loadoutWeaponAnswer(dual, "One Hand Mace", "One Hand Sword", checkEquipmentPair("One Hand Mace", "One Hand Sword"), weaponData).state).toBe("unknown");

    const cyclone = skills.find((entry) => entry.displayName === "Cyclone")!;
    expect(cyclone.grantedSkills.some((part) => part.activeSkillTypes?.includes("RequiresBothHands"))).toBe(true);
    expect(loadoutWeaponAnswer(cyclone, "Two Hand Sword", "Shield", checkEquipmentPair("Two Hand Sword", "Shield"), weaponData).state).toBe("unknown");
    const prowess = skills.find((entry) => entry.displayName === "Gladiator's Prowess")!;
    expect(loadoutWeaponAnswer(prowess, "Two Hand Sword", "Two Hand Sword", checkEquipmentPair("Two Hand Sword", "Two Hand Sword"), weaponData).state).toBe("unknown");
  });

  it("only uses unanimous hand evidence to change the skill answer", () => {
    const withParts = (id: string, ...types: string[][]): SkillObject => ({
      ...skill(id),
      grantedSkills: types.map((activeSkillTypes, index) => ({ id: `Part${index}`, found: true, displayName: null, description: null, isSupport: false, activeSkillTypes })),
    });
    const dataWithTwoHand = { ...data, requirements: new Map([["Mixed", "One Hand Mace"], ["Both Hands", "Two Hand Mace"]]) };
    const mixed = loadoutWeaponAnswer(withParts("Mixed", ["DualWieldOnly"], ["Attack"]), "One Hand Mace", "Buckler", checkEquipmentPair("One Hand Mace", "Buckler"), dataWithTwoHand);
    expect(mixed.state).toBe("usable");
    const bothHands = loadoutWeaponAnswer(withParts("Both Hands", ["RequiresBothHands"]), "Two Hand Mace", "Buckler", checkEquipmentPair("Two Hand Mace", "Buckler"), dataWithTwoHand);
    expect(bothHands.state).toBe("unknown");
  });
});
