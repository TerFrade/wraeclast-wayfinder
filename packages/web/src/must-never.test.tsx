import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { compareNames } from "../../data/src/name-order.js";
import { skillRules } from "../../data/src/blueprint/skill-rules.js";
import { ascendancyFirst, isTextMatch, orderAdditionalSkills, ruleGroups, scoreAdditionalSkills } from "./additional-skills.js";
import { App } from "./app.js";
import { blockingMessages, disabledReasonId, liveBlockers, mainSkillIssue, ruleProblemText } from "./feedback.js";
import { initialChoices, MUST, preferencePath, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import {
  addNeverUse,
  addPreference,
  addSkill,
  CANNOT_BE_NEVER_USE,
  commitMainSkill,
  initialState,
  leaveMainSkill,
  moveToNeverUse,
  moveToPreferences,
  removeNeverUse,
  removeSkill,
  setPreferenceWeight,
  setSkillRole,
  startPreview,
  type Patch,
  type PlannerState,
} from "./planner-actions.js";
import { SkillInfoContent } from "./info-box.js";
import { groupPage, groupSummary, listedSkills, makeSkillList, previewSkillList } from "./skill-list.js";
import {
  canBeRules,
  mapChoices,
  mechanicKey,
  mechanicMatchText,
  mechanicSearch,
  ruleEffects,
  skillMenus,
} from "./suggestions.js";
import { usePlanner } from "./use-planner.js";

const data = loadLocalPreviewData();
const menus = skillMenus(data);
const plannerData = { data, menus };
const search = mechanicSearch(data);
const filters = makeFilters(data.objects, data.rules);

const pick = (mechanic: string, weight: BuildChoices["preferences"][number]["weight"] = "medium") => ({
  mechanic,
  weight,
});
const must = (mechanic: string) => pick(mechanic, MUST);
const choose = (choices: Partial<BuildChoices>): BuildChoices => ({ ...initialChoices, ...choices });
const stateWith = (choices: Partial<BuildChoices>, rest: Partial<PlannerState> = {}): PlannerState => ({
  ...initialState,
  ...rest,
  choices: choose(choices),
});
const after = (state: PlannerState, patch: Patch): PlannerState => ({ ...state, ...patch });
const ball = {
  mainSkill: "Ball Lightning",
  characterClass: "Sorceress",
  ascendancy: "Stormweaver",
  weapon: "Wands",
  offHand: "Foci",
};
const FIRE_REASON = "The skill consumes a Fire Infusion to create Ignited Ground and a Fire explosion.";

function build(choices: Partial<BuildChoices>) {
  const result = previewSkillList(toBuildIntent(choose(choices)), data);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}
function listOf(choices: Partial<BuildChoices>) {
  const result = build(choices);
  return makeSkillList(result, listedSkills(result, data, menus.labels));
}
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
/** The page with the open skill list. */
const listHtml = (choices: Partial<BuildChoices>) => pageHtml(stateWith(choices, { view: "list", list: { ...initialState.list, isOpen: true } }));
/** The information box of each skill that matches a preference. */
const boxesHtml = (choices: Partial<BuildChoices>) => {
  const { info } = planner(stateWith(choices, { view: "list" }));
  return build(choices)
    .ranking.rows.filter(({ matches }) => matches.length > 0)
    .map(({ id }) => renderToStaticMarkup(<SkillInfoContent info={info.skill(id)!} />))
    .join("");
};
const pageHtml = (state: Patch) =>
  renderToStaticMarkup(<App start={{ snapshot: { status: "ready", data }, ...state }} />);
/** The values that the sections of the page get. */
function planner(state: Patch) {
  let values: ReturnType<typeof usePlanner> | undefined;
  function Probe() {
    values = usePlanner({ status: "ready", data }, state);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return values!;
}

describe("an effect in the preferences", () => {
  const MEANING =
    "An effect matches the skills that give or change it. It does not mean that a skill becomes stronger with it.";
  const NO_GRENADE = "The tool found no skill that changes Grenade Damage. It has no effect on the score.";
  const draft = (mechanicDraft: string, choices: Partial<BuildChoices> = {}) =>
    stateWith(choices, { mechanicDraft });

  it("says the meaning one time, near the search", () => {
    const html = text(pageHtml(stateWith({ preferences: [pick("Attack Speed"), pick("Fire Resistance")] })));
    expect(html.split(MEANING)).toHaveLength(2);
  });

  it("keeps a name with no effect, says so and offers its tag", () => {
    const html = pageHtml(draft("Grenade Damage"));
    expect(html).toContain('value="Grenade Damage"');
    expect(text(html)).toContain(NO_GRENADE);
    expect(text(html)).toContain("Add Grenade");
    // The input refers to the message. The open list announces it, so the paragraph is not a live region.
    const describedBy = (page: string) =>
      page.match(/<input[^>]*id="mechanic-draft"[^>]*>/)![0].match(/aria-describedby="([^"]*)"/)?.[1];
    expect(describedBy(html)).toBe("mechanic-help mechanic-problem");
    expect(html).toMatch(/<p id="mechanic-problem" class="[^"]*">The tool found/);
    expect(describedBy(pageHtml(draft("Attack Speed")))).toBe("mechanic-help");
    // The same for a selected preference.
    const selected = text(pageHtml(stateWith({ preferences: [pick("Grenade Damage")] })));
    expect(selected).toContain(`Grenade Damage ${NO_GRENADE} Add Grenade`);
    // The button adds the tag and keeps the selected effect.
    const state = stateWith({ preferences: [pick("Grenade Damage")] });
    const next = addPreference(state, "Grenade", "manual", [mechanicKey("Grenade Damage", data)], data).choices;
    expect(next?.preferences.map(({ mechanic }) => mechanic)).toEqual(["Grenade Damage", "Grenade"]);
  });

  it("offers no tag that the player selected or never uses", () => {
    for (const choices of [{ preferences: [pick("Grenade")] }, { neverUse: ["Grenade"] }]) {
      const { preferences } = planner(draft("Grenade Damage", choices));
      expect([preferences.draftProblem, preferences.draftTags]).toEqual([NO_GRENADE, []]);
    }
  });

  it("offers Attack for Attack Speed with no problem, and says nothing for a tag or an unknown name", () => {
    const { preferences } = planner(draft("Attack Speed"));
    expect([preferences.draftProblem, preferences.draftTags]).toEqual([undefined, ["Attack"]]);
    for (const name of ["Grenade", "Zzzz", "grenade dam", " "]) {
      const other = planner(draft(name)).preferences;
      expect([other.draftProblem, other.draftTags], name).toEqual([undefined, []]);
    }
  });

  it("shows the game text with the gem level as the reason, without link marks", () => {
    const html = text(boxesHtml({ preferences: [pick("Fire Resistance", "high")] }));
    expect(html).toMatch(/Fire Resistance \+4: [^.]*gives or changes it/);
    expect(html).toContain(
      "“Curse inflicts -23% to Fire Resistance” (gem level 1), “Curse inflicts -29% to Fire Resistance” (gem level 20)",
    );
    expect(html).not.toContain("The preview cannot confirm the conditions for this match.");
    expect(html).not.toMatch(/\[[^\]]*\|/);
    // The page keeps the line break of the game.
    const bounty = boxesHtml({ preferences: [pick("Projectile Speed", "high")], weapon: "Bows" });
    expect(bounty).toMatch(
      /<ul aria-label="Game text for Projectile Speed" class="[^"]*whitespace-pre-line[^"]*"><li>“Empowered Skills fire 2 additional Projectiles\nEmpowered Skills have 20% increased Projectile speed”/,
    );
    const shred = text(boxesHtml({ preferences: [pick("Attack Speed", "high")] }));
    expect(shred).toMatch(/less Attack Speed”( \(gem levels? [^)]*\))? \(gives no points\)/);
  });
});

describe("the names for a Must and a Never use", () => {
  it("offers each menu name that gives an applied rule, and no other name", () => {
    const names = search.search.filter((item) => item.canBeRule).map(({ name }) => name);
    // The 60 mechanic tags and the 15 build tags.
    expect(names).toHaveLength(75);
    expect(names).toEqual(search.menu.map(({ name }) => name));
    expect(planner(stateWith({})).neverUse.options).toEqual(names);
    expect(canBeRules(names, data).every(Boolean)).toBe(true);
    const { ranking } = build({ neverUse: names });
    expect(ranking.exclusions.every(({ applied }) => applied)).toBe(true);
    const required = build({ preferences: names.map(must) }).ranking;
    expect(required.requirements.every(({ applied }) => applied)).toBe(true);
    expect(canBeRules(["Cast", "Vaal", "Attack speed", "Zzzz"], data)).toEqual([false, false, false, false]);
  });

  it("refuses a name that the engine cannot check, with the reason", () => {
    const state = stateWith({ preferences: [pick("Attack speed")] });
    expect(setPreferenceWeight(state, 0, MUST, data)).toEqual({});
    for (const name of ["Attack speed", "Cast", "Vaal"])
      expect(addNeverUse(stateWith({}), name, data)).toEqual({ neverError: CANNOT_BE_NEVER_USE });
    expect(addNeverUse(stateWith({}), "Zzzz", data).neverError).toContain("couldn’t find the mechanic “Zzzz”");
    expect(addNeverUse(stateWith({}), " ", data).neverError).toBe("Choose a mechanic first.");
    const html = pageHtml(state);
    expect(html).toContain("This can’t be a Must, because the engine can’t check it for each skill.");
    const weightReason = (page: string) =>
      page.match(/<button[^>]*id="preference-0-weight"[^>]*>/)![0].match(/aria-describedby="([^"]*)"/)?.[1];
    expect(weightReason(html)).toBe("preference-0-no-must");
    expect(html).toContain('id="preference-0-no-must"');
    const fire = pageHtml(stateWith({ preferences: [pick("Fire")] }));
    expect(fire).not.toContain("This can’t be a Must");
    expect(weightReason(fire)).toBeUndefined();
  });

  it("puts a Must and a Never use in the lists of the intent, for skills only", () => {
    const preferences = [pick("AoE"), must("Lightning"), pick("Fire", "high"), must("Curse")];
    const intent = toBuildIntent(choose({ preferences, neverUse: ["Minion"] }));
    const rule = (requestedMechanic: string) => ({ requestedMechanic, scope: ["skills"], semanticMatchRequired: false });
    expect(intent.hardRequirements).toEqual([rule("Lightning"), rule("Curse")]);
    expect(intent.exclusions).toEqual([rule("Minion")]);
    expect(intent.preferences).toEqual([pick("AoE"), pick("Fire", "high")]);
    expect(preferences.map((_, index) => preferencePath(preferences, index))).toEqual([
      "preferences[0].mechanic",
      "hardRequirements[0].requestedMechanic",
      "preferences[1].mechanic",
      "hardRequirements[1].requestedMechanic",
    ]);
  });
});

describe("one mechanic in one list", () => {
  it("says where a mechanic is, also for another name of it, and moves it only on request", () => {
    const inNever = stateWith({ neverUse: ["Projectile"] }, { mechanicDraft: "Projectiles" });
    const refused = addPreference(inNever, "Projectiles", "manual", [], data);
    expect(refused).toEqual({ draftError: "Projectile is in “Never use”." });
    expect(planner(after(inNever, refused)).preferences.canMove).toBe(true);
    expect(text(pageHtml(after(inNever, refused)))).toContain("Move Projectiles to your preferences");
    expect(moveToPreferences(inNever, "Projectiles", data)).toMatchObject({
      mechanicDraft: "",
      choices: { neverUse: [], preferences: [{ mechanic: "Projectile", weight: "medium", source: "manual" }] },
    });

    const inPreferences = stateWith({ preferences: [pick("Projectiles", "high")] }, { neverDraft: "Projectile" });
    const refusedNever = addNeverUse(inPreferences, "Projectile", data);
    expect(refusedNever).toEqual({ neverError: "Projectile is in your preferences." });
    expect(planner(after(inPreferences, refusedNever)).neverUse.canMove).toBe(true);
    expect(text(pageHtml(after(inPreferences, refusedNever)))).toContain("Move Projectile to “Never use”");
    expect(moveToNeverUse(inPreferences, "Projectile", data)).toMatchObject({
      neverDraft: "",
      choices: { neverUse: ["Projectile"], preferences: [] },
    });
  });

  it("offers to move a mechanic to Never use only when the move is possible", () => {
    const typed = (name: string) => {
      const state = stateWith({ preferences: [pick(name)] }, { neverDraft: name });
      return after(state, addNeverUse(state, name, data));
    };
    for (const name of ["Attack speed", "Cast", "Evasion"]) {
      const state = typed(name);
      expect(state.neverError).toBe(CANNOT_BE_NEVER_USE);
      expect(planner(state).neverUse.canMove).toBe(false);
      expect(moveToNeverUse(state, name, data)).toEqual({});
    }
    expect(text(pageHtml(typed("Attack speed")))).not.toContain("Move Attack speed");
    expect(planner(typed("Fire")).neverUse.canMove).toBe(true);
    expect(text(pageHtml(typed("Fire")))).toContain("Move Fire to “Never use”");
  });

  it("adds a mechanic to Never use one time, with the name of its tag", () => {
    const added = after(initialState, addNeverUse(stateWith({}), "projectiles", data));
    expect(added.choices.neverUse).toEqual(["Projectile"]);
    expect(addNeverUse(added, "Projectile", data)).toEqual({ neverError: "Projectile is already in “Never use”." });
    expect(removeNeverUse(added, "Projectile").choices?.neverUse).toEqual([]);
  });

  it("leaves the mechanics of each list out of both menus", () => {
    const state = stateWith({ preferences: [pick("Fire"), must("Lightning")], neverUse: ["Projectile"] });
    const { preferences, neverUse } = planner(state);
    for (const name of ["Fire", "Lightning", "Projectile"]) {
      expect(preferences.options).not.toContain(name);
      expect(neverUse.options).not.toContain(name);
    }
    expect(neverUse.options).toHaveLength(72);
  });

  it("disables the skill suggestion for a mechanic in Never use", () => {
    const html = pageHtml(stateWith({ mainSkill: "Ball Lightning", neverUse: ["AoE"] }));
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*AoE · Never use/);
  });
});

describe("Must", () => {
  it("shows only skills with the mechanic and the preference, and counts the rest", () => {
    const choices = { ...ball, preferences: [must("Lightning"), pick("AoE")] };
    const { ranking } = build(choices);
    const [full, none] = listOf(choices).groups;
    const lightning = skillRules(mapChoices(choose(choices), data, menus.mainSkillIds), data.objects)[0]!;
    const byId = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
    expect(ranking.rows).toHaveLength(50);
    expect(ranking.rows.every((row) => filters.meets(byId.get(row.id)!, lightning.target))).toBe(true);
    // The ascendancy rule hides some of the 50 skills.
    expect([full!.id, none!.id]).toEqual(["full", "none"]);
    expect(full!.skills.every(({ row }) => row.score! > 0 && row.matches[0]?.preference === "AoE")).toBe(true);
    expect(none!.skills.every(({ row }) => row.score === 0)).toBe(true);
    expect(text(listHtml(choices))).toContain(
      `Has Lightning, but nothing else that you like ${groupSummary(none!)}`,
    );
  });

  it("keeps the list when the main skill does not have the mechanic, and says so", () => {
    const choices = { ...ball, preferences: [must("Curse"), pick("AoE")] };
    const live = liveBlockers(choose(choices), data, false);
    expect(live.blocked).toBe(false);
    expect(blockingMessages(build(choices))).toEqual([]);
    expect(listOf(choices).groups[0]).toMatchObject({ id: "full", title: "Has AoE" });
    const notice = "Ball Lightning does not have Curse. “Must” applies to the suggested skills, so your main skill stays.";
    expect(text(listHtml(choices))).toContain(notice);
    const page = text(pageHtml(stateWith(choices)));
    expect(page).toContain(notice);
    expect(planner(stateWith(choices)).disabledReason).toBeUndefined();
  });

  it.each([
    ["Raging Spirits", "Attack", "The data does not show for certain if Raging Spirits has Attack."],
    ["Archmage", "Spell", "Archmage uses Spell, but does not have it as its own mechanic."],
  ])("does not say that %s has no %s when the data does not say so", (mainSkill, mechanic, found) => {
    const choices = { mainSkill, preferences: [must(mechanic)] };
    const result = build(choices);
    expect(result.ruleProblems.map(ruleProblemText)).toEqual([
      `${found} “Must” applies to the suggested skills, so your main skill stays.`,
    ]);
    expect(blockingMessages(result)).toEqual([]);
    expect(listOf(choices).total).toBeGreaterThan(0);
    expect(text(listHtml(choices))).toContain(found);
  });

  it("applies two Musts together", () => {
    const choices = { ...ball, preferences: [must("Lightning"), must("Curse")] };
    const list = listOf(choices);
    expect(list).toMatchObject({ total: 2, groups: [{ id: "must", title: "Has Lightning and Curse", scores: null }] });
    expect(text(listHtml(choices))).toContain("2 skills have your Must mechanics");
  });

  it("shows an alphabetical list without scores when there is no preference, 15 skills first", () => {
    const choices = { ...ball, ascendancy: "", preferences: [must("Lightning")] };
    const { groups, total } = listOf(choices);
    const [group] = groups;
    const names = group!.skills.map(({ row }) => row.name);
    expect([total, groups.length, names.length]).toEqual([50, 1, 50]);
    expect(names).toEqual([...names].sort(compareNames));
    expect(group!.scores).toBeNull();
    expect(groupPage(group!).left).toEqual({ count: 35, text: "35 more skills in this group." });
    const html = listHtml(choices);
    expect(text(html)).toContain("50 skills have your Must mechanics");
    expect(text(html)).toContain("They are in alphabetical order and have no score.");
    expect(text(html)).not.toMatch(/Score \d/);
    expect(html).toContain("Show 15 more");
  });

  it("stays when its skill goes away", () => {
    const skill = { name: "Flame Wall", mode: "required" as const };
    const from = (weight: string) => {
      const state = stateWith({
        additionalSkills: [skill],
        preferences: [{ mechanic: "Fire", weight: "medium", source: "skill" }],
      });
      const set = after(state, setPreferenceWeight(state, 0, weight, data));
      return removeSkill(set, 0, plannerData).choices?.preferences;
    };
    expect(from(MUST)).toEqual([{ mechanic: "Fire", weight: MUST, source: "manual" }]);
    expect(from("high")).toEqual([]);
  });
});

describe("Never use", () => {
  it("shows no list alone and asks for a choice", () => {
    const choices = { neverUse: ["Minion"] };
    const list = listOf(choices);
    expect(list).toMatchObject({ groups: [], total: 0 });
    expect(list.message).toBe("Add a preference or a Must to see skills. “Never use” alone gives no list.");
    expect(text(listHtml(choices))).toContain("Never use Minion : removed 62 skills.");
  });

  it("names the rules that left no skill, without a rule that changes nothing", () => {
    const choices = { preferences: [must("Curse"), must("Warcry")], neverUse: ["Fire"] };
    const message = "No skill is left. These choices removed the skills: Must Curse, Must Warcry. Change one of them.";
    expect(listOf(choices)).toMatchObject({ total: 0, message });
    expect(text(listHtml(choices))).toContain(message);
    const withWeapon = { ...ball, preferences: [must("Curse"), must("Bow")] };
    expect(listOf(withWeapon).message).toContain("Must Curse, Must Bow");
  });

  it("says that no preference matches when a Must leaves only other skills", () => {
    const list = listOf({ preferences: [must("Curse"), pick("Warcry")] });
    expect(list).toMatchObject({ message: undefined, noFullMatch: "No skill has Warcry." });
    expect(list.groups).toMatchObject([{ id: "none", title: "Has Curse, but nothing else that you like", openAtStart: false }]);
  });

  it("says how many skills a rule removed without a tag, and why a second rule changes nothing", () => {
    const result = build({ ...ball, mainSkill: "", preferences: [pick("AoE")], neverUse: ["Fire"] });
    const [fire] = ruleEffects(result);
    const exclusion = result.ranking.exclusions[0]!;
    expect(fire).toMatchObject({ rule: "Never use Fire", active: true, text: `removed ${exclusion.removed} skills.` });
    expect(fire!.withoutTag).toEqual(exclusion.removedNames);
    expect(fire!.withoutTag.length).toBeGreaterThan(0);

    const second = ruleEffects(build({ preferences: [must("Curse"), must("Warcry")], neverUse: ["Fire"] })).at(-1);
    expect(second).toMatchObject({ rule: "Never use Fire", active: false, withoutTag: [] });
    expect(second!.text).toBe('Other choices already do this: "Curse", "Warcry". So this entry changes nothing now.');
  });

  it("warns in the closed row for a skill that only uses the mechanic, without the engine text", () => {
    const choices = { preferences: [must("Grenade")], neverUse: ["Detonator"] };
    const result = build(choices);
    const uses = [...result.rowProblems.values()].flat().filter(({ evidence }) => evidence === "uses");
    expect(uses.length).toBeGreaterThan(0);
    const html = listHtml(choices);
    expect(html).toMatch(/<\/svg><span[^>]*>Uses Detonator<\/span><\/p>/);
    expect(html).not.toMatch(/WARNING:|CONFLICT:|unsure: Detonator/);
  });

  it("writes its own text for an unsure skill, not the engine text", () => {
    const choices = { preferences: [pick("Minion")], neverUse: ["Attack"] };
    const engine = build(choices).ranking.rows.filter(({ warnings }) => warnings.includes("unsure: Attack"));
    expect(engine.length).toBeGreaterThan(0);
    const html = listHtml(choices);
    expect(html).toMatch(/<\/svg><span[^>]*>May have Attack<\/span><\/p>/);
    expect(html).not.toContain("unsure: Attack");
  });
});

describe("a conflict with Never use", () => {
  const conflictOf = (state: PlannerState) => planner(state).neverUse.conflicts;

  it("gives the reviewed reason for Fire, and Allow removes the rule and the conflict", () => {
    const state = stateWith({ ...ball, neverUse: ["Fire"] });
    const message = `Ball Lightning can use Fire, but you said “Never use”. ${FIRE_REASON}`;
    expect(conflictOf(state)).toEqual([{ mechanic: "Fire", texts: [message], mainSkill: true, required: [] }]);
    expect(blockingMessages(build(state.choices))).toEqual([message]);
    expect(planner(state).disabledReason).toBe("never-use-conflict");
    const page = pageHtml(state);
    const words = text(page);
    expect(words.split(message)).toHaveLength(2);
    expect(words).toContain("Allow Fire");
    expect(words).toContain("Change main skill");
    expect(page).not.toContain('id="live-conflict"');
    expect(page).toMatch(/id="mainSkill-message"[^>]*>This skill is in conflict with “Never use”/);
    expect(text(listHtml(state.choices))).toContain(message);

    const allowed = after(state, removeNeverUse(state, "Fire"));
    expect(conflictOf(allowed)).toEqual([]);
    expect(planner(allowed).disabledReason).toBeUndefined();
  });

  it("uses the tag text for Lightning, and no text starts with CONFLICT", () => {
    const state = stateWith({ ...ball, neverUse: ["Lightning"] });
    const message = "Ball Lightning has the mechanic Lightning, but you said “Never use”.";
    expect(text(pageHtml(state))).toContain(message);
    const weapon = { mainSkill: "Ice Strike", weapon: "Bow", preferences: [pick("Cold")] };
    for (const html of [pageHtml(state), listHtml(state.choices), pageHtml(stateWith(weapon)), listHtml(weapon)])
      expect(html).not.toMatch(/CONFLICT:|WARNING:/);
    expect(blockingMessages(build(weapon))).toEqual([expect.stringMatching(/^Ice Strike can’t be used with/)]);
  });

  it("writes a decision without a reviewed reason as a text match", () => {
    const other = { ...data, snapshotId: "other" };
    const live = liveBlockers(choose({ ...ball, neverUse: ["Fire"] }), other, false);
    expect(live.blocked).toBe(true);
    expect(live.ruleProblems).toMatchObject([{ evidence: "decision", reason: null }]);
    expect(live.ruleProblems!.map(ruleProblemText)).toEqual([
      "The text of Ball Lightning shows Fire, but you said “Never use”.",
    ]);
  });

  it("blocks for a Must use skill, and Change to Interested keeps the skill, the rule and a warning", () => {
    const flameWall = { name: "Flame Wall", mode: "required" as const };
    const state = stateWith({
      mainSkill: "Arc",
      additionalSkills: [{ name: "Spark", mode: "interested" }, flameWall],
      neverUse: ["Fire"],
    });
    const message = "Flame Wall has the mechanic Fire, but you said “Never use”.";
    expect(conflictOf(state)).toEqual([
      { mechanic: "Fire", texts: [message], mainSkill: false, required: [{ skill: "Flame Wall", index: 1 }] },
    ]);
    expect(planner(state).disabledReason).toBe("never-use-conflict");
    expect(text(pageHtml(state))).toContain("Change Flame Wall to Interested");

    const changed = after(state, setSkillRole(state, 1, "interested", plannerData));
    expect(changed.choices).toMatchObject({ additionalSkills: [{}, { ...flameWall, mode: "interested" }], neverUse: ["Fire"] });
    const values = planner(changed);
    expect(values.neverUse.conflicts).toEqual([]);
    expect(values.neverUse.warnings).toEqual([message]);
    expect(values.disabledReason).toBeUndefined();
    expect(text(listHtml(changed.choices))).toContain(`Warning: ${message}`);
  });

  it("keeps another blocker above the form", () => {
    const live = liveBlockers(choose({ mainSkill: "Ice Strike", weapon: "Bow", neverUse: ["Cold"] }), data, false);
    expect(live.notice).toMatch(/^Ice Strike can’t be used/);
    const state = { ready: true, characterConflict: false, equipmentConflictField: undefined, live };
    expect(disabledReasonId(state)).toBe("live-conflict");
    expect(disabledReasonId({ ...state, live: { ...live, notice: undefined } })).toBe("never-use-conflict");
  });
});

describe("the additional-skill menu", () => {
  const order = (choices: Partial<BuildChoices>) => {
    const rules = skillRules(mapChoices(choose(choices), data, menus.mainSkillIds), data.objects);
    const groups = ruleGroups(menus.additional, rules, filters);
    const { rows } = scoreAdditionalSkills(data, choices.preferences ?? []);
    return { groups, rows, ids: orderAdditionalSkills(menus.additional, new Set(), rows, groups).map(({ skill }) => skill.id) };
  };

  it("keeps Lightning skills at the top when Lightning changes from High to Must", () => {
    const { groups, rows, ids } = order({ preferences: [must("Lightning"), pick("AoE")], neverUse: ["Fire"] });
    const numbers = ids.map((id) => groups.get(id)!.group);
    expect(numbers).toEqual([...numbers].sort());
    expect(new Set(numbers)).toEqual(new Set([1, 2, 3]));
    expect(groups.get(ids[0]!)!.labels).toEqual([{ kind: "must", text: "Must · Lightning" }]);
    expect(groups.get(ids.at(-1)!)!.labels).toEqual([{ kind: "never", text: "Never use · Fire" }]);
    // The order in a group is the order without the rules, and a Must gives no points and removes no score.
    const before = order({ preferences: [pick("AoE")] }).ids;
    for (const group of [1, 2, 3])
      expect(ids.filter((id) => groups.get(id)!.group === group)).toEqual(before.filter((id) => groups.get(id)!.group === group));
    expect(rows).toEqual(scoreAdditionalSkills(data, [pick("AoE")]).rows);
    expect(planner(stateWith({ preferences: [must("Lightning")] })).additional.unscored).toEqual([]);
  });

  it("shows the groups and the rule labels in the menu of the page", () => {
    const labelsOf = (choices: Partial<BuildChoices>) => {
      const { options, details } = planner(stateWith(choices)).additional;
      return options.map((option) => details.get(option)!.rules.map((rule) => rule.text).join());
    };
    const plain = planner(stateWith({})).additional.options;
    const labels = labelsOf({ preferences: [must("Lightning")], neverUse: ["Fire"] });
    const count = labels.filter((label) => label === "Must · Lightning").length;
    expect(count).toBeGreaterThan(10);
    expect(new Set(labels.slice(0, count))).toEqual(new Set(["Must · Lightning"]));
    expect(labels.at(-1)).toBe("Never use · Fire");
    const { options } = planner(stateWith({ preferences: [must("Lightning")] })).additional;
    expect(options.slice(0, 5)).not.toEqual(plain.slice(0, 5));
    expect(options).toHaveLength(plain.length);
  });

  it("puts the skills of the ascendancy first, and keeps the order in each part", () => {
    const links = data.rules.ascendancyLinks;
    const labels = new Map(menus.additional.map(({ skill, label }) => [label, skill]));
    const isLinked = (label: string) => (links.get(labels.get(label)!.id) ?? []).includes("Martial Artist");
    const choices = { preferences: [must("Lightning"), pick("AoE")], neverUse: ["Cold"] };
    const open = planner(stateWith({ ...choices, characterClass: "", ascendancy: "" })).additional;
    const monk = planner(stateWith({ ...choices, characterClass: "Monk", ascendancy: "Martial Artist" })).additional;
    expect(open.dividerBefore).toBeUndefined();

    const place = monk.options.indexOf(monk.dividerBefore!);
    expect(place).toBeGreaterThan(0);
    const isNever = (label: string) => monk.details.get(label)!.rules.some(({ kind }) => kind === "never");
    const isFirst = (label: string) => isLinked(label) && !isNever(label);
    expect(monk.options.slice(0, place)).toEqual(open.options.filter(isFirst));
    expect(monk.options.slice(place)).toEqual(open.options.filter((label) => !isFirst(label)));
    expect(monk.details.get("Hollow Form")!.source).toBe("Martial Artist skill");

    // A "Never use" mechanic of an ascendancy skill moves it to the last group.
    const option = menus.additional.find(({ label }) => isLinked(label))!;
    const last = ascendancyFirst(menus.additional, links, "Martial Artist", new Map([[option.skill.id, { group: 3 }]]));
    expect(last.options.indexOf(option)).toBeGreaterThanOrEqual(last.options.findIndex(({ label }) => label === last.dividerBefore));
  });

  it("does not change without a rule", () => {
    expect(ruleGroups(menus.additional, [], filters).size).toBe(0);
  });
});

describe("a skill that the menus do not offer", () => {
  it.each([
    ["Flail Strike", "Flail Strike is not available in the game. Choose a different skill."],
    ["Mace Strike", "Mace Strike is a basic weapon attack. Choose a skill from the list."],
    ["Playtest Slam", "Playtest Slam is a test skill of the developers. Choose a different skill."],
  ])("refuses %s in both skill fields, with the reason", (name, reason) => {
    expect(menus.additional.some(({ skill }) => skill.displayName === name)).toBe(false);
    expect(addSkill(stateWith({}), name, plannerData, new Map())).toEqual({ skillError: reason });
    const state = after(initialState, commitMainSkill(initialState, name, plannerData));
    const { skills, disabledReason, notices } = planner(state);
    expect(skills.mainSkill.feedback.message).toBe(reason);
    expect(disabledReason).toBe("mainSkill-message");
    expect(notices.live).toBeUndefined();
    const result = build(state.choices);
    expect(blockingMessages(result)).toEqual([reason]);
    expect(mainSkillIssue(result)).toBe(reason);
  });

  it("accepts the unique Herald of Ice only as an additional skill", () => {
    const option = menus.additional.find(({ skill }) => skill.id.endsWith("/UniqueSkillGemHeraldOfIce"))!;
    expect(menus.main).not.toContain(option);
    const added = addSkill(stateWith({}), option.label, plannerData, new Map());
    expect(added.choices?.additionalSkills[0]?.selection?.recordId).toBe(option.skill.id);
  });

  it("says why the unique Herald of Ice cannot be the main skill, for its label and for its record", () => {
    const option = menus.additional.find(({ skill }) => skill.id.endsWith("/UniqueSkillGemHeraldOfIce"))!;
    expect(option.label).toBe("Herald of Ice · Unique item, name unknown");
    const reason =
      "Herald of Ice from this source can only be an additional skill. Choose the Herald of Ice from the main skill list.";
    const state = after(initialState, commitMainSkill(initialState, option.label, plannerData));
    expect(state.choices).toMatchObject({
      mainSkill: "Herald of Ice",
      mainSkillSelection: { recordId: option.skill.id, snapshotId: data.snapshotId },
    });
    const values = planner(state);
    expect(values.skills.mainSkill).toMatchObject({ value: option.label, feedback: { message: reason } });
    expect(values.disabledReason).toBe("mainSkill-message");
    expect(values.notices.live).toBeUndefined();
    const result = build(state.choices);
    expect(result.ranking.locked).toBeNull();
    expect(blockingMessages(result)).toEqual([reason]);
    expect(mainSkillIssue(result)).toBe(reason);

    // The record can be an additional skill at the same time, and the plain name still means the gem.
    const added = after(state, addSkill(state, option.label, plannerData, new Map()));
    expect(added.skillError).toBe("");
    expect(planner(added).skills.mainSkill.feedback.message).toBe(reason);
    const first = after(initialState, addSkill(initialState, option.label, plannerData, new Map()));
    expect(commitMainSkill(first, option.label, plannerData).mainSkillError).toBe("");
    const gem = commitMainSkill(initialState, "Herald of Ice", plannerData).choices!;
    expect(gem.mainSkillSelection?.recordId).toBe("Metadata/Items/Gems/SkillGemHeraldOfIce");
    expect(blockingMessages(build(gem))).toEqual([]);
  });
});

describe("source labels in messages", () => {
  const gem = menus.main.find(({ label }) => label === "Spark")!;
  const second = menus.main.find(({ skill, label }) => skill.displayName === "Spark" && label !== "Spark")!;
  const chosen = ({ skill }: typeof gem) => ({ recordId: skill.id, snapshotId: data.snapshotId });

  it.each([
    { name: "the second record", option: second },
    { name: "the normal gem", option: gem },
  ])("uses the menu label for $name", ({ option }) => {
    const state = stateWith({ mainSkill: "Spark", mainSkillSelection: chosen(option) });
    expect(addSkill(state, option.label, plannerData, new Map()).skillError).toBe(`${option.label} is already selected.`);
    const additional = stateWith({ additionalSkills: [{ name: "Spark", mode: "required", selection: chosen(option) }] });
    expect(commitMainSkill(additional, option.label, plannerData).mainSkillError).toBe(
      `${option.label} is already an additional skill. Remove it there first.`,
    );
    const twice = after(additional, { mainSkillDraft: option.label });
    expect(startPreview(twice, data, menus).patch.skillError).toBe(
      `${option.label} is selected more than once. Remove or change the duplicate.`,
    );
  });

  it("shows the source in the weapon and character messages of a second record", () => {
    const parry = menus.main.find(({ label }) => label === "Parry · Dagger")!;
    const weapon = build({ mainSkill: "Parry", mainSkillSelection: chosen(parry), weapon: "Bow" });
    expect(mainSkillIssue(weapon)).toMatch(/^Parry · Dagger can’t be used/);
    const leylines = menus.main.find(({ label }) => label === "Leylines · Infiltrator skill")!;
    const character = build({ mainSkill: "Leylines", mainSkillSelection: chosen(leylines) });
    expect(character.characterSources.main?.message).toMatch(/^Leylines · Infiltrator skill requires/);
  });
});

describe("the match text of the mechanic search", () => {
  it("has a * only for a mechanic that some skills match by text, from the match result", () => {
    const byName = new Map(search.menu.map((item) => [item.name, item]));
    expect(mechanicMatchText(byName.get("Fire")!)).toBe("Skill tag, some by text *");
    const marked = new Set(search.menu.filter((item) => mechanicMatchText(item).includes("*")).map(({ name }) => name));
    for (const { name } of search.menu) {
      const matches = scoreAdditionalSkills(data, [pick(name)]).rows;
      const found = [...matches.values()].flatMap((row) => row.matches);
      expect(found.length, name).toBeGreaterThan(0);
      expect([name, marked.has(name)]).toEqual([name, found.some(isTextMatch)]);
    }
    expect(marked.size).toBeLessThan(search.menu.length);
  });
});

describe("the page", () => {
  it("says that the rules apply to skills only, and names both lists for a screen reader", () => {
    const html = pageHtml(stateWith({ preferences: [must("Lightning")], neverUse: ["Fire"] }));
    expect(text(html)).toContain("This applies to skills. It does not check supports, passives or equipment yet.");
    expect(html).toContain('role="group" aria-label="Selected preferences"');
    expect(html).toContain('<ul aria-label="Never use"');
    expect(html).toContain('aria-label="Remove Fire from “Never use”"');
  });

  it("commits the main skill one time, and keeps the message of the skill field (C23, C27)", () => {
    const state = stateWith({}, { skillDraft: "Spark", mainSkillDraft: "Arc" });
    const { patch, focus } = startPreview(state, data, menus);
    const stopped = after(state, patch);
    expect(focus).toBe("additional-skill");
    expect(stopped).toMatchObject({ mainSkillDraft: null, choices: { mainSkill: "Arc" } });
    // The focus leaves the main skill field after the patch. The commit is done, so the message stays.
    expect(leaveMainSkill(stopped, plannerData)).toEqual({});
    expect(after(stopped, leaveMainSkill(stopped, plannerData)).skillError).toBe(
      "Add this skill or clear the field before previewing.",
    );
  });

  it("stops the preview at an open text in the Never use field", () => {
    const { patch, focus } = startPreview(stateWith({}, { neverDraft: "Fire" }), data, menus);
    expect(patch.neverError).toBe("Add this mechanic or clear the field before previewing.");
    expect(focus).toBe("never-use-draft");
  });
});
