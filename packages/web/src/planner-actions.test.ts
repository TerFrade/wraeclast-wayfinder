import { describe, expect, it } from "vitest";
import { initialChoices, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import {
  addPreference,
  addSkill,
  chooseAscendancy,
  chooseClass,
  commitMainSkill,
  initialState,
  mainSkillChoice,
  removePreference,
  removeSkill,
  setPreferenceWeight,
  setSkillRole,
  startPreview,
  switchCharacter,
  type PlannerState,
} from "./planner-actions.js";
import { blockedMainSkillNames, mechanicKey, skillMenus, uniqueVariantNames } from "./suggestions.js";

const data = loadLocalPreviewData();
const menus = skillMenus(data);
const plannerData = { data, menus };
const stateWith = (choices: Partial<BuildChoices>, rest: Partial<PlannerState> = {}): PlannerState => ({
  ...initialState,
  ...rest,
  choices: { ...initialChoices, ...choices },
});
const required = (name: string) => ({ name, mode: "required" as const });

describe("main skill", () => {
  it.each([
    {
      name: "one record",
      value: " ice strike ",
      mainSkill: "Ice Strike",
      recordId: "Metadata/Items/Gems/SkillGemIceStrike",
    },
    { name: "two records", value: "Lightning Bolt", mainSkill: "Lightning Bolt", recordId: undefined },
  ])("selects a record only for a name with $name", ({ value, mainSkill, recordId }) => {
    const chosen = mainSkillChoice(value, menus.main, data.snapshotId);
    expect(chosen.mainSkill).toBe(mainSkill);
    expect(chosen.mainSkillSelection?.recordId).toBe(recordId);
  });

  it("refuses a name that is an additional skill", () => {
    const state = stateWith({ additionalSkills: [required("Ice Strike")] });
    const patch = commitMainSkill(state, "Ice Strike", plannerData);
    expect(patch.mainSkillError).toBe("Ice Strike is already an additional skill. Remove it there first.");
    expect([...blockedMainSkillNames(state.choices.additionalSkills, menus, data)]).toEqual(["ice strike"]);
  });
});

describe("additional skill", () => {
  it.each([
    {
      name: "two sources",
      value: "Lightning Bolt",
      patch: { skillError: "Choose a specific skill source from the list." },
    },
    { name: "a weapon that cannot use it", value: "Ice Strike", patch: { skillError: "Requires weapon change" } },
    { name: "a duplicate", value: "Spark", patch: { skillError: "Spark is already selected.", skillDraft: "" } },
  ])("refuses a skill with $name", ({ value, patch }) => {
    const checks = new Map([["Ice Strike", { unavailable: true, reason: "Requires weapon change" }]]);
    expect(addSkill(stateWith({ mainSkill: "Spark" }), value, plannerData, checks)).toEqual(patch);
  });
});

describe("mechanic", () => {
  it.each([
    { from: "manual" as const, patch: { draftError: "Already selected. Change its weight in the list below." } },
    {
      from: "skill" as const,
      patch: {
        mechanicDraft: "",
        draftError: "",
        choices: { preferences: [{ mechanic: "Fire", weight: "high", source: "manual" }] },
      },
    },
  ])("handles a second Fire by hand when the first came from: $from", ({ from, patch }) => {
    const state = stateWith({ preferences: [{ mechanic: "Fire", weight: "high", source: from }] });
    const result = addPreference(state, "fire", "manual", [mechanicKey("Fire", data)], data);
    expect(result).toMatchObject(patch);
    if (from === "manual") expect(result.choices).toBeUndefined();
  });
});

describe("start of the preview", () => {
  it.each([
    {
      name: "text in the skill field",
      state: stateWith({}, { skillDraft: "Spark", mechanicDraft: "Fire", mainSkillDraft: "Ice Strike" }),
      patch: { skillError: "Add this skill or clear the field before previewing." },
      focus: "additional-skill",
    },
    {
      name: "a duplicate skill in the open main skill field",
      state: stateWith(
        { additionalSkills: [required("Ice Strike")] },
        { mainSkillDraft: "Ice Strike", mechanicDraft: "Fire" },
      ),
      patch: {
        skillError: "Ice Strike is selected more than once. Remove or change the duplicate.",
        mainSkillDraft: null,
      },
      focus: "additional-skill",
    },
    {
      name: "text in the mechanic field",
      state: stateWith({}, { mechanicDraft: "Fire" }),
      patch: { draftError: "Add this mechanic or clear the field before previewing." },
      focus: "mechanic-draft",
    },
  ])("stops at $name and moves the focus there", ({ state, patch, focus }) => {
    const result = startPreview(state, data, menus);
    expect(result.patch).toMatchObject(patch);
    expect(result.patch.submission?.status).not.toBe("ready");
    expect(result.focus).toBe(focus);
  });
});

describe("class and ascendancy", () => {
  it("change together when the ascendancy belongs to another class", () => {
    const state = stateWith({ characterClass: "Witch", ascendancy: "Infernalist" });
    expect(chooseClass(state, "Ranger", data)).toMatchObject({
      choices: { characterClass: "Ranger", ascendancy: "" },
      classNotice: "Ascendancy cleared because the class choice changed.",
    });
    expect(chooseAscendancy(state, "Deadeye", data)).toMatchObject({
      choices: { characterClass: "Ranger", ascendancy: "Deadeye" },
      classNotice: "",
    });
  });
});

it("names only the skills with a hidden unique record", () => {
  const { skills } = data.objects;
  const names = uniqueVariantNames(data);
  expect(names.size).toBeGreaterThan(0);
  for (const name of names)
    expect(skills.some((skill) => skill.displayName === name && data.hiddenSkillVariants.has(skill.id))).toBe(true);
  expect(names.has("Ice Strike")).toBe(false);
});

describe("actions on selected choices", () => {
  const fire = { mechanic: "Fire", weight: "low" as const };
  const cold = { mechanic: "Cold", weight: "low" as const };
  const preferences = stateWith({ preferences: [fire, cold] });
  const strike = required("Ice Strike");
  const fireball = required("Fireball");
  const interested = (skill: { name: string }) => ({ ...skill, mode: "interested" as const });
  const skills = stateWith({ additionalSkills: [strike, fireball] }, { skillDraft: "spark" });
  const interests = stateWith({ additionalSkills: [interested(strike), interested(fireball)] });

  it.each([
    {
      name: "a weight changes",
      patch: setPreferenceWeight(preferences, 1, "high"),
      expected: { preferences: [fire, { ...cold, weight: "high" }] },
    },
    { name: "a preference goes away", patch: removePreference(preferences, 0), expected: { preferences: [cold] } },
    {
      name: "a skill becomes an interest",
      patch: setSkillRole(skills, 1, "interested", plannerData),
      expected: { additionalSkills: [strike, interested(fireball)] },
    },
    {
      name: "a skill becomes required",
      patch: setSkillRole(interests, 0, "required", plannerData),
      expected: { additionalSkills: [strike, interested(fireball)] },
    },
    {
      name: "a skill goes away",
      patch: removeSkill(skills, 0, plannerData),
      expected: { additionalSkills: [fireball] },
    },
  ])("change only the selected row when $name", ({ patch, expected }) => {
    expect(patch.choices).toMatchObject(expected);
  });

  it("add a skill and empty its field", () => {
    const patch = addSkill(skills, "Demon Form", plannerData, new Map());
    expect(patch.choices?.additionalSkills).toMatchObject([strike, fireball, required("Demon Form")]);
    expect(patch.skillDraft).toBe("");
  });

  it("switch to the character of a skill", () => {
    const state = stateWith({
      characterClass: "Duelist",
      ascendancy: "Knight",
      inferredCharacter: { characterClass: true, ascendancy: true },
    });
    expect(switchCharacter(state, { characterClass: "Witch", ascendancy: "Infernalist" })).toMatchObject({
      choices: {
        characterClass: "Witch",
        ascendancy: "Infernalist",
        inferredCharacter: { characterClass: false, ascendancy: false },
      },
      classNotice: "Switched to Witch / Infernalist",
    });
  });

  it("do not switch the character for a refused main skill", () => {
    const character = { characterClass: "Duelist", ascendancy: "Knight" };
    const state = stateWith({ ...character, additionalSkills: [required("Demon Form")] });
    expect(commitMainSkill(state, "Demon Form", plannerData).choices).toMatchObject(character);
  });

  it("move the focus to a duplicate preference and start no preview", () => {
    const { patch, focus } = startPreview(stateWith({ preferences: [cold, fire, fire] }), data, menus);
    expect(patch.submission).toBeUndefined();
    expect(focus).toBe("preference-2-weight");
  });

  it.each([
    { submission: { status: "initial" as const }, expected: "initial" },
    { submission: { status: "invalid" as const, errors: [] }, expected: "edited" },
  ])("change the status $submission.status to $expected", ({ submission, expected }) => {
    expect(removePreference({ ...preferences, submission }, 0).submission?.status).toBe(expected);
  });
});
