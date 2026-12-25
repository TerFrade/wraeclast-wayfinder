import { describe, expect, it } from "vitest";
import { makeFilters } from "../blueprint/filters.js";
import type { SkillObject } from "../objects/schemas.js";
import { withoutLinkMarks } from "../preview/browser.js";
import { loadToolData } from "./load-tool-data.js";
import { noWeaponRequirementIds, skillNeeds } from "./needs.js";
import { POE2DB_NO_WEAPON_NAMES } from "./poe2db-no-weapon-names.js";
import { checkEquipmentPair, OFF_HAND_ITEM_IDS } from "./weapon-pairs.js";
import { WEAPON_QUOTES } from "./weapon-quotes.js";
import { hasNamedItem, weaponTexts } from "./weapon-texts.js";
import { loadoutWeaponAnswer } from "./weapons.js";

const { objects, rules, offered } = loadToolData({ allowUnverified: true });
const { weaponData, answerOf } = makeFilters(objects, rules);
const needsData = { ...weaponData, links: rules.ascendancyLinks, sources: rules.itemSources };
const textsWith = (skills: readonly SkillObject[], data: Partial<typeof needsData> = {}, quotes = WEAPON_QUOTES) =>
  weaponTexts({ skills: [...skills] }, { ...needsData, ...data }, new Map(), quotes);
const texts = textsWith(objects.skills);
const menu = objects.skills.filter((skill) => offered.refusal(skill) === null);
const noRequirement = noWeaponRequirementIds(objects, weaponData, POE2DB_NO_WEAPON_NAMES);
const oneOf = (name: string, isUnique = false) => {
  const found = objects.skills.filter((skill) => skill.displayName === name && skill.isUnique === isUnique);
  expect(found, name).toHaveLength(1);
  return found[0]!;
};
/** The names of the skills with a text that starts with this. */
const withText = (start: string, skills: readonly SkillObject[] = menu) =>
  skills.filter(({ id }) => texts.get(id)?.startsWith(start)).map(({ displayName }) => displayName).sort();

describe("the weapon texts (C38)", () => {
  it("has one text for each skill of the four groups, and none for a skill with no listed requirement", () => {
    expect(withText("Requires: ")).toEqual(["Fortifying Cry", "Magma Barrier", "Parry", "Raise Shield", "Resonating Shield", "Shield Charge", "Shield Throw", "Shield Wall", "Soaring Midnight"]);
    expect(withText("Comes from: ")).toEqual(menu.filter(({ id }) => rules.itemGrants.has(id)).map(({ displayName }) => displayName).sort());
    // 41 skills: 11 with the answer "unknown" for a Quarterstaff, and 30 with "not usable".
    expect(withText("Comes from: ")).toHaveLength(41);
    expect(withText("The normal version requires: ")).toEqual(["Herald of Ash", "Herald of Ice", "Herald of Thunder", "Rending Dash"]);
    expect(withText("The skill text says: ")).toEqual(["Arcane Parry", "Keeper of the Flame", "Punch", "Rhoa Mount", "Scrap Collector"]);
    expect(texts.size).toBe(59);
    expect([...texts.keys()].filter((id) => noRequirement.has(id))).toEqual([]);
  });

  it("leaves these skills with an unknown answer for a Quarterstaff without a text", () => {
    const unknown = menu.filter((skill) => answerOf(skill, "Warstaff", null, null)!.state === "unknown" && !noRequirement.has(skill.id));
    expect(unknown).toHaveLength(53);
    expect(unknown.filter(({ id }) => !texts.has(id)).map(({ displayName }) => displayName).sort()).toEqual([
      "Chaotic Surge", "Companion: {0}", "Crater", "Dart Traps", "Detonate Minion", "Elemental Expression", "Elemental Surge", "Flesh Chunks",
      "Fragments Of The Past", "Gemini Surge", "Ice Fragments", "Ice Fragments", "Impaling Blade", "Liberator's Chariot", "Molten Shower",
      "Moonbeams", "Parry", "Queen's Procession", "Sand of the Dunes", "Savage Fury", "Soul Crystal: {0}", "Spectre: {0}", "Summon Companion", "Toxic Pustules",
    ]);
  });

  it.each([
    ["Shield Wall", false, "Requires: Armoured Shield"],
    ["Magma Barrier", false, "Requires: Any Shield"],
    ["Shield Throw", false, "Requires: Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)"],
    ["Purity of Fire", false, "Comes from: Sceptre, item modifier"],
    ["Heart of Ice", false, "Comes from: Sceptre, Staff, unique item, item modifier"],
    ["Exsanguinate", false, "Comes from: Wand, Blood Mage"],
    ["Conduit", false, "Comes from: Trap"],
    ["Herald of Ash", true, "The normal version requires: Any Martial Weapon. Not confirmed for this version."],
    ["Rending Dash", true, "The normal version requires: One Hand Sword, Two Hand Sword. Not confirmed for this version."],
    ["Rhoa Mount", false, "The skill text says: \"while you're wielding a Bow or Spear\""],
  ])("%s (unique: %s): %s", (name, isUnique, text) => {
    expect(texts.get(oneOf(name, isUnique).id)).toBe(text);
  });

  it.each([
    ["Shield Wall", "Shield", true],
    ["Shield Wall", "TowerShield", true],
    ["Shield Wall", "Targe", true],
    ["Shield Wall", "Buckler", false],
    ["Shield Wall", null, false],
    ["Magma Barrier", "Buckler", true],
    ["Shield Throw", "Buckler", true],
    ["Shield Throw", "Targe", true],
    // It is not known if a "Shield" is a Thrown Shield.
    ["Shield Throw", "Shield", false],
    ["Ice Strike", "Shield", false],
    ["Purity of Fire", "Shield", false],
    ["Purity of Fire", "Sceptre", true],
    ["Bone Blast", "Wand", true],
    ["Firebolt", "Wand", false],
    ["Rhoa Mount", "Bow", false],
  ])("%s with %s in the off-hand has the item that the text names: %s", (name, offHandId, has) => {
    expect(hasNamedItem(oneOf(name).id, { weaponId: "Two Hand Mace", offHandId }, weaponData)).toBe(has);
  });

  it("shows both texts only when they have a different meaning, in the text and in the need", () => {
    const thrown = oneOf("Shield Throw");
    const shown = (text: string, line: string) => {
      const both = { requirements: new Map([[thrown.id, text]]), poe2db: new Map([[thrown.id, line]]) };
      return [textsWith([thrown], both).get(thrown.id), skillNeeds(thrown, { ...needsData, ...both })[0]];
    };
    const two = "Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)";
    expect(shown("Buckler, Targe", "Bucklers, Thrown Shield, Targes")).toEqual([`Requires: ${two}`, two]);
    expect(shown("Buckler, Targe", "Bucklers, Targes")).toEqual(["Requires: Buckler, Targe", "Buckler, Targe"]);
    // The same weapon in different words. A need that is not a shield has no text.
    expect(shown("Spear", "Spears")).toEqual([undefined, "Spear"]);
    const weapons = "Dagger (Path of Building); Claws (poe2db, unconfirmed datamine)";
    expect(shown("Dagger", "Claws")).toEqual([`Requires: ${weapons}`, weapons]);
  });

  it("has the named item only when the weapon answer agrees, for each skill with one or two shield texts", () => {
    const thrown = oneOf("Shield Throw");
    const sources = [weaponData, { ...weaponData, poe2db: new Map([[thrown.id, "Bucklers, Targes"]]) }, { ...weaponData, requirements: new Map([[thrown.id, "Any Shield"]]) }];
    for (const [index, data] of sources.entries()) for (const offHandId of OFF_HAND_ITEM_IDS) {
      const { state } = loadoutWeaponAnswer(thrown, "Dagger", offHandId, checkEquipmentPair("Dagger", offHandId), data);
      expect(hasNamedItem(thrown.id, { weaponId: "Dagger", offHandId }, data), `${index} ${offHandId}`).toBe(state === "usable" && offHandId !== "Quiver");
    }
    // The PoB text allows a Tower Shield, and poe2db does not name it. The text shows, because the answer is unknown.
    expect(hasNamedItem(thrown.id, { weaponId: "Dagger", offHandId: "TowerShield" }, sources[2]!)).toBe(false);
  });

  it("reads the granting weapon in each hand, and a shield only in the off-hand", () => {
    const has = (name: string, weaponId: string | null, offHandId: string | null) => hasNamedItem(oneOf(name).id, { weaponId, offHandId }, weaponData);
    expect(has("Bone Blast", "Wand", null)).toBe(true);
    expect(has("Bone Blast", null, null)).toBe(false);
    expect(has("Shield Wall", "Shield", null)).toBe(false);
    // The text names the stated need, so a granting weapon does not count.
    const bone = oneOf("Bone Blast").id;
    const requirements = new Map([[bone, "Any Shield"]]);
    expect(hasNamedItem(bone, { weaponId: "One Hand Mace", offHandId: "Wand" }, { ...weaponData, requirements })).toBe(false);
  });

  it("uses the first group that applies: the stated need, the source, the normal version, the quote", () => {
    const unique = oneOf("Herald of Ash", true);
    const normal = oneOf("Herald of Ash");
    const quotes = [{ skillId: unique.id, name: unique.displayName, quote: "a quote", reason: "Test" }];
    const grants = new Map([[unique.id, new Set(["Sceptre"])]]);
    const requirements = (text: string) => new Map([...weaponData.requirements, [unique.id, text] as const]);
    const textOf = (skills: SkillObject[], data: Partial<typeof needsData> = {}) => textsWith(skills, data, quotes).get(unique.id);
    expect(textOf([unique, normal], { grants, requirements: requirements("Any Shield") })).toBe("Requires: Any Shield");
    expect(textOf([unique, normal], { grants })).toMatch(/^Comes from: Sceptre/);
    expect(textOf([unique, normal])).toMatch(/^The normal version requires: /);
    expect(textOf([unique])).toBe('The skill text says: "a quote"');
    // Another stated need stops the later groups.
    expect(textOf([unique, normal], { grants, requirements: requirements("Bow") })).toBeUndefined();
    expect(textOf([unique, normal], { grants, lists: new Map([[unique.grantsSkills[0]!, ["Bow"]]]) })).toBeUndefined();
  });

  it("names the need of the normal version only for the same skill with one need", () => {
    const unique = oneOf("Herald of Ash", true);
    const normal = oneOf("Herald of Ash");
    const textOf = (record: SkillObject, others: SkillObject[], data: Partial<typeof needsData> = {}) => textsWith([record, ...others], data).get(record.id);
    const changed = (change: object) => ({ ...normal, grantedSkills: normal.grantedSkills.map((part) => ({ ...part, ...change })) });
    expect(textOf(unique, [changed({ description: "Other" })])).toBeUndefined();
    expect(textOf(unique, [changed({ activeSkillTypes: ["Attack"] })])).toBeUndefined();
    expect(textOf(unique, [{ ...normal, displayName: "Other" }])).toBeUndefined();
    expect(textOf(unique, [{ ...normal, isUnique: true }])).toBeUndefined();
    expect(textOf({ ...unique, isUnique: false }, [normal])).toBeUndefined();
    const second = { ...normal, id: "second" };
    const withSecond = (text: string) => ({ requirements: new Map([...weaponData.requirements, ["second", text] as const]) });
    expect(textOf(unique, [normal, second], withSecond("Any Martial Weapon"))).toMatch(/^The normal version requires: Any Martial Weapon\./);
    expect(textOf(unique, [normal, second], withSecond("Bow"))).toBeUndefined();
    expect(textOf(unique, [normal, second])).toBeUndefined();
    expect(textOf(unique, [second], withSecond("The Unborn Lich"))).toBeUndefined();
  });
});

describe("the reviewed quotes", () => {
  it("are in the snapshot, with the correct name, a reason and no second entry", () => {
    const byId = new Map(objects.skills.map((skill) => [skill.id, skill]));
    for (const { skillId, name, quote, reason } of WEAPON_QUOTES) {
      const skill = byId.get(skillId);
      expect(skill?.displayName).toBe(name);
      expect(skill!.grantedSkills.some(({ description }) => withoutLinkMarks(description ?? "").includes(quote)), name).toBe(true);
      expect(quote.trim()).toBe(quote);
      expect(quote).not.toBe("");
      expect(reason.trim()).not.toBe("");
    }
    const ids = WEAPON_QUOTES.map(({ skillId }) => skillId);
    expect(ids).toEqual([...new Set(ids)].sort());
  });

  it("have an entry for each skill that only the words of its description remove from the rule", () => {
    const withoutText = objects.skills.map((skill) => ({ ...skill, grantedSkills: skill.grantedSkills.map((part) => ({ ...part, description: null })) }));
    const more = noWeaponRequirementIds({ ...objects, skills: withoutText }, weaponData, POE2DB_NO_WEAPON_NAMES);
    const onlyByText = objects.skills.filter(({ id }) => more.has(id) && !noRequirement.has(id));
    expect(onlyByText.map(({ displayName }) => displayName).sort()).toEqual(["Keeper of the Flame", "Rhoa Mount", "Scrap Collector"]);
    const quoted = new Set(WEAPON_QUOTES.map(({ skillId }) => skillId));
    expect(onlyByText.filter(({ id }) => !quoted.has(id))).toEqual([]);
  });
});
