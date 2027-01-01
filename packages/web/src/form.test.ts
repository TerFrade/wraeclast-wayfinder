import { describe, expect, it } from "vitest";
import { parseBuildIntent } from "../../data/src/intent/schema.js";
import { ascendancyOptions, initialChoices, toBuildIntent } from "./form.js";

describe("the build form", () => {
  it("places the selected class ascendancies first and keeps the others available", () => {
    const choices = [
      { name: "Lich", className: "Witch" },
      { name: "Deadeye", className: "Ranger" },
      { name: "Pathfinder", className: "Ranger" },
    ];
    expect(ascendancyOptions("Ranger", choices)).toEqual({
      options: ["Let the engine decide", "Deadeye", "Pathfinder", "Lich"],
      dividerBefore: "Lich",
    });
    expect(ascendancyOptions("", choices)).toEqual({
      options: ["Let the engine decide", "Lich", "Deadeye", "Pathfinder"],
      dividerBefore: undefined,
    });
  });
  it("accepts both acquisition modes with optional fields blank", () => {
    for (const acquisitionMode of ["ssf", "trade"] as const) {
      const input = toBuildIntent({ ...initialChoices, acquisitionMode });
      expect(parseBuildIntent(input).ok).toBe(true);
      expect(input.acquisitionMode).toBe(acquisitionMode);
      expect(input.target.mainSkill).toEqual({ mode: "engine_select", requestedName: null });
      expect(input.offHand).toBeUndefined();
    }
  });

  it("preserves required choices separately from weighted preferences", () => {
    const input = toBuildIntent({
      ...initialChoices,
      mainSkill: " Spark ",
      weapon: "Dagger",
      offHand: "Sceptre",
      preferences: [{ mechanic: "Attack speed", weight: "high" }],
    });
    expect(input.target.mainSkill).toEqual({ mode: "must_use", requestedName: "Spark" });
    expect(input.weapon).toEqual({ mode: "must_use", requestedName: "Dagger" });
    expect(input.offHand).toEqual({ mode: "must_use", requestedName: "Sceptre" });
    expect(input.preferences).toEqual([{ mechanic: "Attack speed", weight: "high" }]);
  });

  it("sends the selected main skill record, and no selection without a skill name", () => {
    const mainSkillSelection = { recordId: "record", snapshotId: "snapshot" };
    const input = toBuildIntent({ ...initialChoices, mainSkill: "Spark", mainSkillSelection });
    expect(input.target.mainSkill).toEqual({ mode: "must_use", requestedName: "Spark", selection: mainSkillSelection });
    expect(parseBuildIntent(input).ok).toBe(true);
    expect(toBuildIntent({ ...initialChoices, mainSkill: " ", mainSkillSelection }).target.mainSkill).toEqual({
      mode: "engine_select",
      requestedName: null,
    });
  });

  it("lets the existing schema report an added but blank preference", () => {
    const input = toBuildIntent({ ...initialChoices, preferences: [{ mechanic: " ", weight: "medium" }] });
    expect(parseBuildIntent(input)).toMatchObject({ ok: false, errors: [{ path: "preferences[0].mechanic" }] });
  });

  it("sends the defences and the locks, also when the player selected none", () => {
    expect(toBuildIntent(initialChoices)).toMatchObject({ schemaVersion: "4.2b.1", defences: { main: null, second: null }, lockedPassives: [] });
    const input = toBuildIntent({ ...initialChoices, secondDefence: "Block", locks: [{ id: 18684, name: "Avatar of Fire" }] });
    expect(input.defences).toEqual({ main: null, second: "Block" });
    expect(input.lockedPassives).toEqual([18684]);
    expect(parseBuildIntent(input).ok).toBe(true);
  });

  it("preserves character choices and keeps required skills separate from interests", () => {
    const input = toBuildIntent({
      ...initialChoices,
      characterClass: "Monk",
      ascendancy: "Martial Artist",
      additionalSkills: [
        { name: "Spark", mode: "required" },
        { name: "Arc", mode: "interested" },
      ],
    });
    expect(parseBuildIntent(input).ok).toBe(true);
    expect(input.character.class.requestedName).toBe("Monk");
    expect(input.character.ascendancy.requestedName).toBe("Martial Artist");
    expect(input.requiredSkills).toEqual([{ requestedName: "Spark" }]);
    expect(input.inspirationSkills).toEqual([{ requestedName: "Arc" }]);
  });
});
