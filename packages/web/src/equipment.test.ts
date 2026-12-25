import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { previewSkills } from "../../data/src/preview/browser.js";
import { checkEquipment } from "./equipment.js";
import { mainSkillIssue } from "./feedback.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { mapChoices, skillMenus } from "./suggestions.js";

describe("equipment of the main skill", () => {
  const data = loadLocalPreviewData();
  const filters = makeFilters(data.objects, data.rules);
  const { mainSkillIds, main, labels } = skillMenus(data);
  const check = (choices: Partial<BuildChoices>) => {
    const all = { ...initialChoices, ...choices };
    return checkEquipment(all.offHand, mapChoices(all, data, mainSkillIds), data, filters, labels);
  };

  it.each([
    {
      name: "a conflict",
      choices: { mainSkill: "Ice Strike", weapon: "Daggers" },
      expected: { field: "weapon", conflict: /^Equipment conflict\. Ice Strike cannot use .* Requires / },
    },
    {
      name: "a warning",
      choices: { mainSkill: "Spark", weapon: "Bows", offHand: "Wands" },
      expected: { field: "offHand", notice: /can depend on/ },
    },
    {
      name: "an unknown answer",
      choices: { mainSkill: "Elemental Expression", weapon: "Spears" },
      expected: { field: "weapon", notice: /^Skill compatibility is uncertain/ },
    },
    {
      name: "Hollow Palm",
      choices: { mainSkill: "Ice Strike", weapon: "Unarmed" },
      expected: { field: "weapon", notice: /Hollow Palm Technique/ },
    },
  ])("shows $name at the correct field", ({ choices, expected }) => {
    const result = check(choices);
    expect(result.field).toBe(expected.field);
    for (const key of ["conflict", "notice"] as const) {
      const text = (expected as Partial<Record<typeof key, RegExp>>)[key];
      if (text === undefined) expect(result[key]).toBeUndefined();
      else expect(result[key]).toMatch(text);
    }
    expect(result.requirement).toBeUndefined();
  });

  it("says what the data knows about an unknown answer of the main skill, and nothing for no listed requirement", () => {
    const noticeOf = (mainSkill: string, choices: Partial<BuildChoices> = {}) => check({ mainSkill, weapon: "Quarterstaves", ...choices }).notice;
    const GENERAL = /^Skill compatibility is uncertain with this equipment\./;
    for (const name of ["Infernal Cry", "Bursting Fen Toad"]) expect(noticeOf(name), name).toBeUndefined();
    expect(noticeOf("Shield Wall")).toBe("Requires: Armoured Shield");
    expect(noticeOf("Shield Throw")).toBe("Requires: Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)");
    expect(noticeOf("Purity of Fire")).toBe("Comes from: Sceptre, item modifier");
    expect(noticeOf("Rhoa Mount")).toBe('The skill text says: "while you\'re wielding a Bow or Spear"');
    expect(noticeOf("Elemental Expression")).toMatch(GENERAL);
    // With a usable answer there is no notice.
    expect(noticeOf("Purity of Fire", { weapon: "Sceptres" })).toBeUndefined();
    expect(noticeOf("Shield Wall", { weapon: "One Hand Maces", offHand: "Shield" })).toBeUndefined();
    // Equipment in conflict keeps the general notice. A warning about the pair has priority.
    for (const name of ["Infernal Cry", "Rhoa Mount"]) expect(noticeOf(name, { offHand: "Shield" }), name).toMatch(GENERAL);
    expect(noticeOf("Rhoa Mount", { weapon: "Bows", offHand: "Wands" })).toMatch(/can depend on/);
  });

  it("keeps the general notice when the off-hand item meets the shield need or grants the skill", () => {
    const noticeOf = (mainSkill: string, weapon: string, offHand: string) => check({ mainSkill, weapon, offHand }).notice;
    expect(noticeOf("Raise Shield", "One Hand Maces", "Shield")).toMatch(/^Skill compatibility is uncertain with this equipment\./);
    expect(noticeOf("Shield Throw", "One Hand Maces", "Shield")).toBe("Requires: Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)");
    // The warning about the pair has priority. Each pair with a granting weapon and an unknown answer has one.
    expect(check({ mainSkill: "Purity of Fire", weapon: "Two Hand Maces", offHand: "Sceptres" }).notice).toMatch(/Giant's Blood/);
    for (const offHand of ["Shield", "Buckler"]) expect(noticeOf("Shield Wall", "Two Hand Maces", offHand), offHand).toMatch(/Giant's Blood/);
  });

  it("does not say the shield need two times", () => {
    expect(check({ mainSkill: "Shield Wall", weapon: "Quarterstaves" }).requirement).toBeUndefined();
    expect(check({ mainSkill: "Shield Wall" })).toMatchObject({ notice: undefined, requirement: "Armoured Shield" });
  });

  it("names the source of a second record of a name, and only the name of a normal gem", () => {
    const second = main.find(({ label }) => label === "Parry · Dagger");
    if (!second) throw new Error("Expected the second record of Parry");
    const mainSkillSelection = { recordId: second.skill.id, snapshotId: data.snapshotId };
    expect(check({ mainSkill: "Parry", mainSkillSelection, weapon: "Bows" }).conflict).toMatch(
      /^Equipment conflict\. Parry · Dagger cannot use /,
    );
    expect(check({ mainSkill: "Ice Strike", weapon: "Daggers" }).conflict).toMatch(
      /^Equipment conflict\. Ice Strike cannot use /,
    );
  });

  it("names both sources in a conflict when Path of Building and poe2db state a different need", () => {
    const both = "Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)";
    const choices = { mainSkill: "Shield Throw", weapon: "Daggers", offHand: "Focus" };
    expect(check(choices).conflict).toContain(` Requires ${both}.`);
    const result = previewSkills(toBuildIntent({ ...initialChoices, ...choices }), data);
    if (!result.ok) throw new Error("Expected a preview result");
    expect(mainSkillIssue(result, data.rules)).toContain(`Its weapon requirement is ${both}.`);
  });

  it("shows the requirement and puts the usable weapons first when there is no weapon", () => {
    const result = check({ mainSkill: "Ice Strike" });
    expect(result).toMatchObject({ field: "weapon", conflict: undefined, notice: undefined });
    expect(result.requirement).toBe(data.rules.weaponRequirements.get("Metadata/Items/Gems/SkillGemIceStrike"));
    expect(result.weapons[0]).toBe("Quarterstaves");
    expect(result.weaponDivider).toBe(result.weapons[1]);
    expect(check({}).weaponDivider).toBeUndefined();
  });
});
