import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { checkEquipment } from "./equipment.js";
import { initialChoices, type BuildChoices } from "./form.js";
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
      choices: { mainSkill: "Chaos Bolt", weapon: "Spears" },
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

  it("shows the requirement and puts the usable weapons first when there is no weapon", () => {
    const result = check({ mainSkill: "Ice Strike" });
    expect(result).toMatchObject({ field: "weapon", conflict: undefined, notice: undefined });
    expect(result.requirement).toBe(data.rules.weaponRequirements.get("Metadata/Items/Gems/SkillGemIceStrike"));
    expect(result.weapons[0]).toBe("Quarterstaves");
    expect(result.weaponDivider).toBe(result.weapons[1]);
    expect(check({}).weaponDivider).toBeUndefined();
  });
});
