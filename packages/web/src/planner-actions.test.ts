import { describe, expect, it } from "vitest";
import { initialChoices, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import {
  addFromList,
  addPreference,
  addSkill,
  changeChoice,
  chooseAscendancy,
  chooseClass,
  chooseSource,
  commitMainSkill,
  initialState,
  mainSkillChoice,
  refuseListSearch,
  removeFromList,
  removePreference,
  removeSkill,
  setGroupOpen,
  setPreferenceWeight,
  setSkillRole,
  showForm,
  showMore,
  startPreview,
  submissionOf,
  switchCharacter,
  toggleMechanicFilter,
  toggleOtherAscendancies,
  typeListSearch,
  withPatch,
  type Patch,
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
/** The state after an action, as the page makes it. */
const after = (state: PlannerState, action: (now: PlannerState) => Patch): PlannerState => withPatch(state, action(state));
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
    const chosen = mainSkillChoice(value, menus, data.snapshotId);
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

describe("the two views", () => {
  const fire = [{ mechanic: "Fire", weight: "high" as const }];

  it("opens the list when the checks pass, also for an empty form", () => {
    for (const choices of [{}, { mainSkill: "Arc", preferences: fire }]) {
      const { patch, focus } = startPreview(stateWith(choices), data, menus);
      expect(patch).toMatchObject({ view: "list", submission: { status: "ready" } });
      expect(focus).toBeUndefined();
    }
  });

  it.each([
    { name: "a conflict", choices: { mainSkill: "Ice Strike", weapon: "Bow" } },
    { name: "a Never use of the main skill", choices: { mainSkill: "Arc", neverUse: ["Lightning"] } },
    { name: "a main skill without a source", choices: { mainSkill: "Lightning Bolt" } },
  ])("keeps the form for $name", ({ choices }) => {
    expect(startPreview(stateWith(choices), data, menus).patch.view).toBeUndefined();
  });

  it("keeps all choices and the list state on the way back, and asks for no update", () => {
    const state = after(stateWith({ mainSkill: "Arc", preferences: fire }, { view: "list" }), (now) =>
      setPreferenceWeight(now, 0, "low", data),
    );
    const form = after(after(state, (now) => showMore(now, "full")), (now) => showForm(submissionOf(now.choices, data)));
    expect(form).toMatchObject({
      view: "form",
      choices: { mainSkill: "Arc", preferences: [{ mechanic: "Fire", weight: "low" }] },
      submission: { status: "ready" },
      list: { limits: { full: 30 } },
    });
  });
});

describe("the state of the list", () => {
  const spark = menus.additional.find(({ label }) => label === "Spark · Triggered by Earthbound")!;
  const record = { id: spark.skill.id, label: spark.label };
  const start = stateWith({ mainSkill: "Arc" }, { view: "list" });

  it("adds the exact record as Must use, and Undo removes it", () => {
    const added = after(after(start, (now) => typeListSearch(now, "spark")), (now) =>
      addFromList(now, record, "menu", plannerData, new Map()),
    );
    expect(added.choices.additionalSkills).toEqual([
      { name: "Spark", mode: "required", selection: { recordId: record.id, snapshotId: data.snapshotId } },
    ]);
    expect(added.list).toMatchObject({ draft: "", error: "", added: { ...record, from: "menu" } });
    expect(added.skillError).toBe("");
    const undone = after(added, (now) => removeFromList(now, record.id, plannerData));
    expect(undone.choices).toEqual(start.choices);
    expect(undone.list.added).toBeNull();
  });

  it("adds a skill with score 0", () => {
    const preferences = [{ mechanic: "Curse", weight: "high" as const }];
    const state = after(start, (now) => changeChoice(now, "preferences", preferences));
    const next = after(state, (now) => addFromList(now, record, "row", plannerData, new Map()));
    const submission = submissionOf(next.choices, data);
    if (submission.status !== "ready") throw new Error("Expected valid input");
    // The skill stays in the ranking, so its row stays at its place.
    expect(submission.result.ranking.rows.find(({ id }) => id === record.id)).toMatchObject({ score: 0 });
  });

  it("removes only the skill with this record", () => {
    const two = after(after(start, (now) => addFromList(now, record, "row", plannerData, new Map())), (now) =>
      addSkill(now, "Ice Strike", plannerData, new Map()),
    );
    const next = after(two, (now) => removeFromList(now, record.id, plannerData));
    expect(next.choices.additionalSkills.map(({ name }) => name)).toEqual(["Ice Strike"]);
    expect(removeFromList(next, "nope", plannerData)).toEqual({});
  });

  it("says why it cannot add a skill, near the search and not in the form", () => {
    const checks = new Map([[record.label, { unavailable: true, reason: "Requires weapon change" }]]);
    const refused = after(start, (now) => addFromList(now, record, "row", plannerData, checks));
    expect(refused.choices).toBe(start.choices);
    expect([refused.list.error, refused.skillError]).toEqual(["Requires weapon change", ""]);
    const typed = after(after(start, (now) => refuseListSearch(now, "Choose a skill from the list.")), (now) =>
      typeListSearch(now, "a"),
    );
    expect(typed.list).toMatchObject({ draft: "a", error: "" });
  });

  it("does not change the build or the submission with a filter, a group or Show more", () => {
    let state = start;
    for (const action of [
      (now: PlannerState) => toggleMechanicFilter(now, "Chaining"),
      (now: PlannerState) => toggleMechanicFilter(now, "Lightning"),
      (now: PlannerState) => chooseSource(now, "item"),
      toggleOtherAscendancies,
      (now: PlannerState) => setGroupOpen(now, "none", true),
      (now: PlannerState) => showMore(now, "none"),
    ]) {
      const patch = action(state);
      expect(Object.keys(patch)).toEqual(["list"]);
      state = { ...state, ...patch };
    }
    expect(state.list).toMatchObject({
      filters: { mechanics: ["Chaining", "Lightning"], source: "item", otherAscendancies: true },
      open: { none: true },
      limits: { none: 30 },
    });
    expect(toggleMechanicFilter(state, "Chaining").list?.filters.mechanics).toEqual(["Lightning"]);
    // "Add" does not reset the amounts, the groups or the filters.
    const { list } = addFromList(state, record, "row", plannerData, new Map());
    expect(list).toMatchObject({ filters: state.list.filters, open: state.list.open, limits: state.list.limits });
  });

  it("takes a preference that goes away or becomes a Must out of the filter", () => {
    const preferences = ["Chaining", "Lightning"].map((mechanic) => ({ mechanic, weight: "high" as const }));
    const state = after(
      after(stateWith({ preferences }), (now) => toggleMechanicFilter(now, "Chaining")),
      (now) => toggleMechanicFilter(now, "Lightning"),
    );
    const mechanics = (action: (now: PlannerState) => Patch) => after(state, action).list.filters.mechanics;
    expect(mechanics((now) => removePreference(now, 0))).toEqual(["Lightning"]);
    expect(mechanics((now) => setPreferenceWeight(now, 1, "must", data))).toEqual(["Chaining"]);
    expect(mechanics((now) => setPreferenceWeight(now, 1, "low", data))).toEqual(["Chaining", "Lightning"]);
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
    const state = { ...preferences, submission };
    // C22: the class, the ascendancy and "Switch to" follow the same rule.
    for (const patch of [
      removePreference(state, 0),
      chooseClass(state, "Witch", data),
      chooseAscendancy(state, "Infernalist", data),
      switchCharacter(state, { characterClass: "Witch", ascendancy: "Infernalist" }),
    ])
      expect(patch.submission?.status).toBe(expected);
  });
});
