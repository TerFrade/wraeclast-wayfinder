import { Combobox } from "@base-ui/react/combobox";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { App } from "./app.js";
import { initialChoices, MUST, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { menuGroups } from "./picker-state.js";
import { OptionGroup, pickerMatches } from "./picker.js";
import { addNeverUse, addPreference, initialState, type PlannerState } from "./planner-actions.js";
import { mechanicInfo } from "./skill-info.js";
import { previewSkillList } from "./skill-list.js";
import { BUILD_AROUND_GROUP, BUILD_AROUND_TEXT, GROUP_TEXTS, mechanicKey, mechanicMenuInfo, mechanicSearch, skillMenus } from "./suggestions.js";
import { usePlanner } from "./use-planner.js";

const data = loadLocalPreviewData();
const { labels, additional } = skillMenus(data);
const idOf = (label: string) => additional.find((option) => option.label === label)!.skill.id;
const pick = (mechanic: string, weight: BuildChoices["preferences"][number]["weight"] = "high") => ({ mechanic, weight });
const stateWith = (choices: Partial<BuildChoices>): PlannerState => ({ ...initialState, choices: { ...initialChoices, ...choices } });
function planner(choices: Partial<BuildChoices>) {
  let values: ReturnType<typeof usePlanner> | undefined;
  function Probe() {
    values = usePlanner({ status: "ready", data }, stateWith(choices));
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return values!;
}
const pageText = (choices: Partial<BuildChoices>) =>
  renderToStaticMarkup(<App start={{ snapshot: { status: "ready", data }, ...stateWith(choices) }} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
const lacks = (skill: string) => `The game data does not show this for ${skill}. The list shows other skills that have it.`;

describe("a selected name that the main skill does not have", () => {
  it("says so for each kind of name that can score, and the list still has the other skills", () => {
    const choices = { mainSkill: "Shadow Assault", preferences: [pick("Poison"), pick("Shade"), pick("Dash"), pick("Teleport"), pick("Fire"), pick("Totem"), pick("Cast Speed"), pick("Rage")] };
    expect(planner(choices).preferences.rows.map(({ mechanic, notes }) => [mechanic, notes])).toEqual(
      choices.preferences.map(({ mechanic }) => [mechanic, ["Shade", "Dash"].includes(mechanic) ? [] : [lacks("Shadow Assault")]]),
    );
    expect(pageText({ ...choices, preferences: [pick("Poison")] })).toContain(`Poison ${lacks("Shadow Assault")}`);
    const result = previewSkillList(toBuildIntent({ ...initialChoices, mainSkill: "Shadow Assault", preferences: [pick("Poison")] }), data);
    if (!result.ok) throw new Error("Expected valid input");
    expect(result.ranking.rows.filter(({ score }) => score === 4).length).toBeGreaterThan(5);
  });

  it("says nothing without a main skill, for a Must, and for a name that cannot score", () => {
    const notes = (choices: Partial<BuildChoices>) => planner(choices).preferences.rows.flatMap((row) => row.notes);
    expect(notes({ preferences: [pick("Poison")] })).toEqual([]);
    expect(notes({ mainSkill: "Shadow Assault", preferences: [pick("Teleport", MUST), pick("Cast"), pick("Zzzz")] })).toEqual([]);
    const [must] = planner({ mainSkill: "Shadow Assault", preferences: [pick("Teleport", MUST)] }).preferences.rows;
    expect(must!.notice).toBe("Shadow Assault does not have Teleport. “Must” applies to the suggested skills, so your main skill stays.");
  });
});

describe("the list, in the text of a name that the main skill does not have", () => {
  const first = "The game data does not show this for Shadow Assault.";
  const none = `${first} No skill in the list has it with your present choices.`;
  const notes = (choices: Partial<BuildChoices>, change: Partial<PlannerState> = {}) => {
    let rows: ReturnType<typeof usePlanner>["preferences"]["rows"] = [];
    function Probe() {
      rows = usePlanner({ status: "ready", data }, { ...stateWith({ mainSkill: "Shadow Assault", ...choices }), ...change }).preferences.rows;
      return null;
    }
    renderToStaticMarkup(<Probe />);
    return rows.map((row) => row.notes);
  };
  /** The result of the ranking itself, so that the text is checked against the list. */
  const matching = (choices: Partial<BuildChoices>, name: string) => {
    const result = previewSkillList(toBuildIntent({ ...initialChoices, mainSkill: "Shadow Assault", ...choices }), data);
    if (!result.ok) throw new Error("Expected valid input");
    return result.ranking.rows.filter(({ matches }) => matches.some(({ preference }) => preference === name)).length;
  };

  it.each([
    ["Combo", "Dagger", false],
    ["Poison", "Dagger", true],
    ["Poison", "", true],
    ["Teleport", "", true],
    ["Slower than your weapon", "Dagger", true],
  ])("is right for %s with the weapon %j", (name, weapon, inList) => {
    const choices = { weapon, preferences: [pick(name)] };
    expect(matching(choices, name) > 0).toBe(inList);
    for (const view of ["form", "list"] as const) expect(notes(choices, { view }), view).toEqual([[inList ? lacks("Shadow Assault") : none]]);
  });

  it("does not count a skill of a different ascendancy, which the list hides", () => {
    const choices = { characterClass: "Ranger", ascendancy: "Deadeye", preferences: [pick("Cast Speed")] };
    expect(matching(choices, "Cast Speed")).toBeGreaterThan(0);
    expect(notes(choices)).toEqual([[none]]);
    const { list } = initialState;
    expect(notes(choices, { list: { ...list, filters: { ...list.filters, otherAscendancies: true } } })).toEqual([[lacks("Shadow Assault")]]);
  });

  it("uses the present choices, not the last result", () => {
    const old = previewSkillList(toBuildIntent({ ...initialChoices, mainSkill: "Shadow Assault", preferences: [pick("Combo")] }), data);
    if (!old.ok) throw new Error("Expected valid input");
    expect(notes({ weapon: "Dagger", preferences: [pick("Combo")] }, { submission: { status: "ready", result: old } })).toEqual([[none]]);
  });

  it("says nothing about the list for an effect alone that makes no list, and speaks of the list that another choice makes", () => {
    const alone = { weapon: "Dagger", preferences: [pick("Ignite Magnitude")] };
    const both = { weapon: "Dagger", preferences: [pick("Ignite Magnitude"), pick("Poison")] };
    for (const view of ["form", "list"] as const) {
      expect(notes(alone, { view }), view).toEqual([[first]]);
      expect(notes(both, { view }), view).toEqual([[none], [lacks("Shadow Assault")]]);
    }
  });

  it("says nothing about the list when the choices make no list", () => {
    for (const view of ["form", "list"] as const) {
      expect(notes({ weapon: "Zzzz", preferences: [pick("Poison")] }, { view }), "unknown weapon").toEqual([[first]]);
      expect(notes({ neverUse: ["Shade"], preferences: [pick("Poison")] }, { view }), "conflict").toEqual([[first]]);
    }
  });
});

describe("the group What you build around", () => {
  it("has its text in the menu, and one time at the first selected name", () => {
    expect([...GROUP_TEXTS]).toEqual([["What you build around", "Few skills grow with these. The passive tree and gear are not checked yet."]]);
    const { rows } = planner({ preferences: [pick("Fire"), pick("Grows with Life"), pick("Grows with Mana")] }).preferences;
    expect(rows.map(({ notes }) => notes)).toEqual([[], [BUILD_AROUND_TEXT], []]);
    expect(pageText({ preferences: [pick("Grows with Life")] })).toContain(`Grows with Life ${BUILD_AROUND_TEXT}`);
  });
});

describe("the open menu", () => {
  const { search } = mechanicSearch(data);
  const groups = menuGroups(search.map(({ name }) => name), mechanicMenuInfo(search).groups);
  const html = renderToStaticMarkup(
    <Combobox.Root<string> items={groups} filteredItems={groups} open inline>
      <Combobox.List>
        {(group: (typeof groups)[number]) => (
          <OptionGroup key={group.name} group={group} text={GROUP_TEXTS.get(group.name)}>
            {(option) => (
              <Combobox.Item key={option} value={option}>
                {option}
              </Combobox.Item>
            )}
          </OptionGroup>
        )}
      </Combobox.List>
    </Combobox.Root>,
  );

  it("has nine groups with all names as options, and the group text as the description of its group", () => {
    expect(html.match(/role="group"/g)).toHaveLength(9);
    expect(html.match(/role="option"/g)).toHaveLength(search.length);
    const described = [...html.matchAll(/<div role="group"[^>]*aria-describedby="([^"]+)"[^>]*>/g)];
    expect(described).toHaveLength(1);
    expect(html).toContain(`<p id="${described[0]![1]}"`);
    expect(html.split(BUILD_AROUND_TEXT)).toHaveLength(2);
    expect(html.indexOf(BUILD_AROUND_GROUP)).toBeLessThan(html.indexOf(BUILD_AROUND_TEXT));
  });

  it("gives both fields of the page the groups and the other words", () => {
    const { preferences, neverUse } = planner({});
    for (const field of [preferences, neverUse]) {
      expect(field.groups.size).toBe(search.length);
      expect(field.searchWords.get("Teleport")).toEqual(["blink", "movement", "mobility"]);
    }
  });
});

describe("a different word for a known name", () => {
  const keys = (choices: BuildChoices) => choices.preferences.map(({ mechanic }) => mechanicKey(mechanic, data));
  it.each([
    ["crit", ["Critical Hits"]],
    ["bleed", ["Bleeding"]],
    ["channel", ["Channelling"]],
    ["ice", ["Cold"]],
    ["ambush", ["Ambushing"]],
    ["blink", ["Teleport"]],
    ["jump", ["Leap"]],
    ["movement", ["Dash", "Teleport", "Leap", "Travel", "Movement Speed"]],
    ["mobility", ["Dash", "Teleport", "Leap", "Travel", "Movement Speed"]],
  ])("finds the known names for %s", (word, names) => {
    const { preferences } = planner({});
    expect(pickerMatches(preferences.options, preferences.searchOptions, word, false, undefined, preferences.searchWords)).toEqual(expect.arrayContaining(names));
  });

  it("saves the known name one time", () => {
    const first = { ...initialState, ...addPreference(initialState, "blink", "manual", [], data) };
    expect(first.choices.preferences.map(({ mechanic }) => mechanic)).toEqual(["Teleport"]);
    for (const again of ["Blink", "teleport"])
      expect(addPreference(first, again, "manual", keys(first.choices), data)).toEqual({ draftError: "Already selected. Change its weight in the list below." });
    expect(addNeverUse(first, "blink", data)).toEqual({ neverError: "Teleport is in your preferences." });
    expect(addNeverUse(initialState, "jump", data).choices?.neverUse).toEqual(["Leap"]);
    expect(addPreference(stateWith({ neverUse: ["Leap"] }), "Jump", "manual", [], data)).toEqual({ draftError: "Leap is in “Never use”." });
  });
});

describe("the source of a build tag", () => {
  const filters = makeFilters(data.objects, data.rules);
  const info = (name: string, skill: string) => mechanicInfo(name, idOf(skill), { data, filters, labels });

  it("is in the conflict with Never use", () => {
    const texts = (mainSkill: string, name: string) => planner({ mainSkill, neverUse: [name] }).neverUse.conflicts.flatMap((conflict) => conflict.texts);
    expect(texts("Ice Strike", "Dash")).toEqual(["Ice Strike has Dash, from a value in the game data, but you said “Never use”."]);
    expect(texts("Shroud", "Dash")).toEqual(["The text of Shroud shows Dash, but you said “Never use”."]);
  });

  it("is in the box of the mechanic and of the skill", () => {
    expect(info("Dash", "Ice Strike").mainSkill).toEqual({ state: "has", text: "Ice Strike has Dash." });
    expect(info("Dash", "Shroud").mainSkill).toEqual({ state: "from-text", text: "Shroud has Dash, from its text." });
    expect(info("Teleport", "Ice Strike").mainSkill).toEqual({ state: "none", text: "Ice Strike does not have Teleport." });
    expect(info("Dash", "Ice Strike")).toMatchObject({ definition: null, skills: mechanicSearch(data).search.find(({ name }) => name === "Dash")!.skills });
    const unknown = data.objects.skills.find(({ id }) => data.rules.buildTags?.get(id)?.get("build:explode")?.answer === "not known" && labels.has(id))!;
    expect(mechanicInfo("Explode", unknown.id, { data, filters, labels }).mainSkill?.state).toBe("unsure");
    const box = planner({ mainSkill: "Shroud", preferences: [pick("Dash")] }).info.skill(idOf("Shroud"))!;
    expect(box.mechanics).toContainEqual({ name: "Dash", fromText: true });
    expect(box.matches.map(({ how }) => how)).toEqual(["matches, from the skill text *"]);
  });
});
