import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { compareNames } from "../../data/src/name-order.js";
import { previewSkills } from "../../data/src/preview/browser.js";
import type { Ranking, RankRow } from "../../data/src/rank/rank.js";
import { scoreAdditionalSkills } from "./additional-skills.js";
import type { PreviewResult } from "./feedback.js";
import { initialChoices, MUST, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import {
  ascendancySkills,
  currentFilters,
  focusAfterRow,
  groupPage,
  groupSummary,
  initialListFilters,
  leftOut,
  listedSkills,
  makeSkillList,
  previewSkillList,
  searchMenu,
  skillGroups,
  sourceKind,
  type ListedSkill,
  type ListFilters,
} from "./skill-list.js";
import { skillMenus } from "./suggestions.js";

const data = loadLocalPreviewData();
const menus = skillMenus(data);
const filters = makeFilters(data.objects, data.rules);

const pick = (mechanic: string, weight: BuildChoices["preferences"][number]["weight"] = "medium") => ({
  mechanic,
  weight,
});
const must = (mechanic: string) => pick(mechanic, MUST);
const three = [pick("Chaining", "high"), pick("Lightning"), pick("Repeatable", "high")];
const seven = [...three, pick("AoE", "high"), pick("Projectile"), pick("Duration", "low"), pick("Trigger", "low")];
const arc: Partial<BuildChoices> = {
  mainSkill: "Arc",
  characterClass: "Monk",
  ascendancy: "Martial Artist",
  weapon: "Quarterstaves",
};
const optionOf = (label: string) => {
  const option = menus.additional.find((item) => item.label === label);
  if (option === undefined) throw new Error(`No menu entry ${label}`);
  return option;
};
const add = (label: string, mode: "required" | "interested" = "required") => ({
  name: optionOf(label).skill.displayName,
  mode,
  selection: { recordId: optionOf(label).skill.id, snapshotId: data.snapshotId },
});

function build(choices: Partial<BuildChoices>) {
  const full = { ...initialChoices, ...choices };
  const result = previewSkillList(toBuildIntent(full), data);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  const skills = listedSkills(result, data, menus.labels);
  const { rows: scores } = scoreAdditionalSkills(data, full.preferences);
  return {
    result,
    skills,
    scores,
    list: (chosen: Partial<ListFilters> = {}) => makeSkillList(result, skills, { ...initialListFilters, ...chosen }),
    menu: () => searchMenu(result, skills, { data, options: menus.additional, filters, scores }),
    ascendancy: () =>
      ascendancySkills(
        result,
        searchMenu(result, skills, { data, options: menus.additional, filters, scores }),
        menus.additional,
        scores,
      ),
  };
}

const sizes = ({ groups }: ReturnType<typeof makeSkillList>) =>
  Object.fromEntries(groups.map(({ id, skills }) => [id, skills.length]));
const idsOf = ({ groups }: ReturnType<typeof makeSkillList>) => groups.flatMap(({ skills }) => skills.map(({ id }) => id));

describe("groups by match strength", () => {
  const preference = (requestedName: string, points: number, used = true) =>
    ({ requestedName, points, used }) as Ranking["preferences"][number];
  /** A skill that matches these preferences. */
  const skill = (id: string, ...matched: Ranking["preferences"]): ListedSkill => ({
    id,
    label: id,
    row: {
      id,
      name: id,
      score: matched.reduce((sum, { points }) => sum + points, 0),
      matches: matched.map(({ requestedName, points }) => ({ preference: requestedName, points, evidence: "tag" })),
    } as unknown as RankRow,
    source: "gem",
    added: false,
    needs: [],
  });
  const [a, b, c] = [preference("A", 4), preference("B", 2), preference("C", 2)];
  const shape = (skills: ListedSkill[], preferences: Ranking["preferences"], musts: string[] = []) =>
    skillGroups(skills, { preferences }, musts).map(({ id, title, skills: members, openAtStart }) => [
      id,
      title,
      members.map((member) => member.id).join(),
      openAtStart,
    ]);

  it("counts exactly half of the maximum as a strong match", () => {
    const skills = [skill("all", a!, b!, c!), skill("half", a!), skill("half too", b!, c!), skill("less", b!), skill("zero")];
    expect(shape(skills, [a!, b!, c!])).toEqual([
      ["full", "Matches all 3", "all", true],
      ["strong", "Strong match", "half,half too", true],
      ["partial", "Partial match", "less", false],
      ["none", "No match, but you can add them", "zero", false],
    ]);
    // One point below half: 4 of 9.
    expect(shape([skill("four", a!)], [a!, b!, preference("D", 3)])).toEqual([["partial", "Partial match", "four", true]]);
  });

  it("leaves a preference that cannot score out of the maximum and out of the number", () => {
    const nope = preference("Nope", 4, false);
    expect(shape([skill("all", a!, b!), skill("b", b!)], [a!, nope, b!])).toEqual([
      ["full", "Matches all 2", "all", true],
      ["partial", "Partial match", "b", true],
    ]);
    expect(shape([skill("zero")], [nope])).toEqual([]);
  });

  it("has two groups for one preference", () => {
    expect(shape([skill("yes", a!), skill("no")], [a!])).toEqual([
      ["full", "Has A", "yes", true],
      ["none", "No match, but you can add them", "no", false],
    ]);
  });

  it("opens the first two groups that have a skill, but never the group without a match", () => {
    expect(shape([skill("less", b!), skill("zero")], [a!, b!, c!]).map(([id, , , open]) => [id, open])).toEqual([
      ["partial", true],
      ["none", false],
    ]);
    expect(shape([skill("zero")], [a!])).toEqual([["none", "No match, but you can add them", "zero", false]]);
    expect(shape([], [a!])).toEqual([]);
  });

  it("names the Must mechanics, and has one group without scores when only a Must makes the list", () => {
    const skills = [skill("x"), skill("y")];
    expect(shape(skills, [], ["Lightning", "Curse"])).toEqual([["must", "Has Lightning and Curse", "x,y", true]]);
    expect(groupSummary(skillGroups(skills, { preferences: [] }, ["Curse"])[0]!)).toBe("2 skills");
    expect(shape([skill("yes", a!), ...skills], [a!], ["Curse"])).toEqual([
      ["full", "Has A", "yes", true],
      ["none", "Has Curse, but nothing else that you like", "x,y", false],
    ]);
  });

  it("gives the lowest and the highest score, or one number for equal scores", () => {
    const [strong, partial] = skillGroups([skill("1", a!, b!), skill("2", a!), skill("3", b!)], { preferences: [a!, b!, c!] }, []);
    expect(strong!.scores).toEqual({ lowest: 4, highest: 6 });
    expect(groupSummary(strong!)).toBe("2 skills · score 4 to 6");
    expect(groupSummary(partial!)).toBe("1 skill · score 2");
  });

  it.each([
    // skills, limit, shown, left
    [15, undefined, 15, undefined],
    [16, undefined, 15, "1 more skill in this group."],
    [32, 30, 30, "2 more skills in this group."],
    [32, 45, 32, undefined],
    [0, undefined, 0, undefined],
  ])("shows a page of %i skills with the limit %s", (count, limit, shown, text) => {
    const skills = Array.from({ length: count }, (_, index) => skill(String(index)));
    const page = groupPage({ skills }, limit);
    expect(page.skills).toEqual(skills.slice(0, shown));
    expect(page.left?.text).toBe(text);
    expect(page.left?.count).toBe(text === undefined ? undefined : count - shown);
  });
});

describe("the Arc example with the local snapshot", () => {
  const cases = { three: build({ ...arc, preferences: three }), seven: build({ ...arc, preferences: seven }) };

  it("gives the counts that the lead measured", () => {
    expect(sizes(cases.three.list())).toEqual({ full: 5, strong: 14, partial: 68, none: 239 });
    expect(sizes(cases.three.list({ otherAscendancies: true }))).toEqual({ full: 5, strong: 17, partial: 79, none: 305 });
    expect(sizes(cases.seven.list())).toEqual({ full: 1, strong: 39, partial: 221, none: 65 });
    expect(sizes(cases.seven.list({ otherAscendancies: true }))).toEqual({ full: 1, strong: 45, partial: 274, none: 86 });
    for (const { list } of Object.values(cases)) {
      expect(list()).toMatchObject({ total: 326, otherAscendancies: 80, noFullMatch: undefined, message: undefined, unscored: [] });
      expect(list({ otherAscendancies: true })).toMatchObject({ total: 406, otherAscendancies: 80 });
    }
    expect(cases.three.list().groups.map(groupSummary)[0]).toBe("5 skills · score 10");
  });

  it("puts each skill in one group, with the score and the order of the engine", () => {
    for (const { result, list } of Object.values(cases)) {
      const groups = list({ otherAscendancies: true }).groups;
      const rows = groups.flatMap(({ skills }) => skills.map(({ row }) => row));
      expect(rows).toEqual(result.ranking.rows);
      for (const { scores, skills } of groups)
        expect([scores?.highest, scores?.lowest]).toEqual([skills[0]!.row.score, skills.at(-1)!.row.score]);
    }
  });

  it("keeps the unique record of the four names, and the gem when the weapon can use it", () => {
    const names = ["Herald of Ash", "Herald of Ice", "Herald of Thunder", "Rending Dash"];
    const unique = names.map((name) => `${name} · Unique item, name unknown`);
    const labelsOf = ({ skills }: ReturnType<typeof build>) =>
      skills.map(({ label }) => label).filter((label) => names.includes(label) || unique.includes(label));
    // The gem of Rending Dash needs a sword.
    expect(new Set(labelsOf(cases.three))).toEqual(new Set([...names.slice(0, 3), ...unique]));
  });

  it("hides only skills that need a different ascendancy, and names it", () => {
    const { skills, list } = cases.three;
    const shown = new Set(idsOf(list()));
    const hidden = skills.filter(({ id }) => !shown.has(id));
    expect(hidden).toHaveLength(80);
    expect(hidden.every(({ needs }) => needs.length > 0 && !needs.includes("Martial Artist"))).toBe(true);
    expect(skills.find(({ label }) => label === "Hollow Form")).toMatchObject({ needs: [], source: "ascendancy" });
    expect(skills.find(({ label }) => label === "Blood Boil")).toMatchObject({ needs: ["Ritualist"] });
  });

  it("shows each skill when no ascendancy is selected", () => {
    const open = build({ ...arc, ascendancy: "", preferences: three });
    expect(open.skills.every(({ needs }) => needs.length === 0)).toBe(true);
    expect(open.list()).toMatchObject({ total: 406, otherAscendancies: 0 });
  });

  it("does not list the main skill, and gives the same list as the ranking without the option", () => {
    const { result, skills } = cases.three;
    const plain = previewSkills(toBuildIntent({ ...initialChoices, ...arc, preferences: three }), data, data.objects.skills.length);
    if (!plain.ok) throw new Error("Expected valid input");
    expect(result.ranking).toEqual(plain.ranking);
    expect(skills.some(({ id }) => id === result.ranking.locked!.id)).toBe(false);
  });
});

describe("filters", () => {
  const { list, skills } = build({ ...arc, preferences: three });

  it("applies two mechanics together, and does not change the other numbers", () => {
    const all = list();
    const chaining = list({ mechanics: ["Chaining"] });
    const both = list({ mechanics: ["Chaining", "Lightning"] });
    const has = (name: string) => (skill: ListedSkill) => skill.row.matches.some(({ preference }) => preference === name);
    const shown = skills.filter(({ needs }) => needs.length === 0);
    expect(idsOf(chaining)).toEqual(shown.filter(has("Chaining")).map(({ id }) => id));
    expect(idsOf(both)).toEqual(shown.filter(has("Chaining")).filter(has("Lightning")).map(({ id }) => id));
    expect(both.total).toBeGreaterThan(0);
    expect(both.total).toBeLessThan(chaining.total);
    expect(all.mechanics.map(({ name, count, selected }) => [name, count, selected])).toEqual(
      ["Chaining", "Lightning", "Repeatable"].map((name) => [name, shown.filter(has(name)).length, false]),
    );
    expect(both.mechanics.map(({ count }) => count)).toEqual(all.mechanics.map(({ count }) => count));
    expect(both.mechanics.map(({ selected }) => selected)).toEqual([true, true, false]);
    // The number says what the button "other ascendancies" adds with these filters.
    expect(list({ mechanics: ["Chaining"], otherAscendancies: true }).total).toBe(chaining.total + chaining.otherAscendancies);
    expect(chaining.otherAscendancies).toBeLessThan(80);
  });

  it("splits the list into the four kinds of source", () => {
    const { sources, total } = list();
    const counts = Object.fromEntries(sources.map(({ source, count }) => [source, count]));
    expect(counts.all).toBe(total);
    const kinds = ["gem", "ascendancy", "item", "unknown"] as const;
    const parts = kinds.map((source) => {
      const part = list({ source });
      expect(part.total, source).toBeGreaterThan(0);
      expect(part.total, source).toBe(counts[source]);
      expect(part.groups.every((group) => group.skills.every((skill) => skill.source === source))).toBe(true);
      return part.total;
    });
    expect(parts.reduce((sum, count) => sum + count, 0)).toBe(total);
    const gemAndChain = list({ source: "gem", mechanics: ["Chaining"] });
    expect(gemAndChain.total).toBeLessThan(list({ mechanics: ["Chaining"] }).total);
    expect(gemAndChain.sources.find(({ source }) => source === "gem")).toMatchObject({ count: counts.gem, selected: true });
  });

  it("agrees with the source in the label of each record", () => {
    const seen = new Set<string>();
    for (const { skill, label } of menus.additional) {
      const source = label.split(" · ")[1];
      if (source === undefined) continue;
      const kind = sourceKind(skill.id, data);
      seen.add(kind);
      if (/ skill$/.test(source) && source !== "Ascendancy skill") expect(data.skillSources.get(skill.id)?.names).not.toEqual([]);
      if (/^(Triggered by|Granted by|Unique item|Item modifier)/.test(source)) expect(kind, label).toBe("item");
      else if (/ skill$/.test(source)) expect(kind, label).toBe("ascendancy");
      else if (/^Source unknown/.test(source)) expect(kind, label).toBe("unknown");
    }
    expect(seen).toEqual(new Set(["ascendancy", "item", "unknown"]));
    expect(sourceKind(optionOf("Unleash · Ascendancy skill").skill.id, data)).toBe("ascendancy");
    expect(sourceKind(optionOf("Unleash · Roaring Staff").skill.id, data)).toBe("item");
    expect(sourceKind("no such record", data)).toBe("unknown");
  });

  it("drops the filter of a preference that is gone or that cannot score", () => {
    const chosen = { ...initialListFilters, mechanics: ["Chaining", "Lightning"], source: "gem" as const };
    const { result, list: other } = build({ ...arc, preferences: [pick("Lightning"), pick("Nope")] });
    expect(currentFilters(chosen, result.ranking)).toEqual({ ...chosen, mechanics: ["Lightning"] });
    expect(idsOf(other({ mechanics: ["Chaining", "Nope"] }))).toEqual(idsOf(other()));
  });

  it("says so when the filters leave no skill", () => {
    // No skill of the group "Source unknown" matches all three preferences.
    const none = list({ source: "unknown", mechanics: ["Chaining", "Lightning", "Repeatable"] });
    expect(none).toMatchObject({ groups: [], total: 0, message: "No skill matches these filters. Change a filter." });
    // The text about a full match does not depend on the filters.
    expect(none.noFullMatch).toBeUndefined();
  });
});

describe("texts of the list", () => {
  it("says that no skill matches all preferences", () => {
    const list = build({ ...arc, preferences: [...seven, pick("Minion"), pick("Curse")] }).list();
    expect(list.noFullMatch).toBe("No skill matches all 9 preferences.");
    expect(list.groups.some(({ id }) => id === "full")).toBe(false);
    expect(list.message).toBeUndefined();
  });

  it("closes the only group when no skill matches at all", () => {
    const { result, skills } = build({ preferences: [pick("Lightning")] });
    const noMatch = skills.map((skill) => ({ ...skill, row: { ...skill.row, score: 0, matches: [] } }));
    const list = makeSkillList(result, noMatch);
    expect(list.groups.map(({ id, openAtStart }) => [id, openAtStart])).toEqual([["none", false]]);
    expect(list.noFullMatch).toBe("No skill has Lightning.");
    expect(list.message).toBeUndefined();
  });

  it("asks for a preference and has no group when there is none", () => {
    const { list, menu } = build({ mainSkill: "Arc" });
    expect(list()).toMatchObject({ groups: [], total: 0, message: "Add a preference to see matching skills.", noFullMatch: undefined });
    expect(menu().filter(({ reason }) => reason === null)).toHaveLength(622);
    expect(menu().every(({ score }) => score === null)).toBe(true);
  });

  it("names a preference that cannot score, with the reason", () => {
    const list = build({ preferences: [pick("Lightning"), pick("Cast")] }).list();
    expect(list.unscored).toEqual([{ name: "Cast", reason: "The data has a skill tag with this name, but the tool cannot use it." }]);
    expect(list.mechanics.map(({ name }) => name)).toEqual(["Lightning"]);
    expect(list.groups.map(({ title }) => title)).toEqual(["Has Lightning", "No match, but you can add them"]);
  });

  it("has one alphabetical group for a Must without a preference", () => {
    const list = build({ ...arc, preferences: [must("Lightning")] }).list();
    expect(list.groups.map(({ id, title, scores }) => [id, title, scores])).toEqual([["must", "Has Lightning", null]]);
    const names = list.groups[0]!.skills.map(({ row }) => row.name);
    expect(names.length).toBeGreaterThan(15);
    expect(names).toEqual([...names].sort(compareNames));
    expect(list.mechanics).toEqual([]);
  });

  it("names the choices that removed each skill", () => {
    const list = build({ preferences: [must("Slam"), pick("Fire")], neverUse: ["Attack"] }).list();
    expect(list.groups).toEqual([]);
    expect(list.message).toBe(
      "No skill is left. These choices removed the skills: Must Slam, Never use Attack. Change one of them.",
    );
  });

  it("says so when only skills of other ascendancies are left", () => {
    const { result, skills } = build({ ...arc, preferences: three });
    const others = skills.filter(({ needs }) => needs.length > 0);
    expect(makeSkillList(result, others)).toMatchObject({
      message: "Each skill that is left needs a different ascendancy.",
      otherAscendancies: 80,
      noFullMatch: undefined,
    });
  });
});

describe("a selected skill", () => {
  it("stays at its place with a mark, also with score zero", () => {
    const before = build({ ...arc, preferences: three });
    const zero = before.list().groups.at(-1)!.skills.find(({ source }) => source === "gem")!;
    expect(zero.row.score).toBe(0);
    for (const mode of ["required", "interested"] as const) {
      const after = build({ ...arc, preferences: three, additionalSkills: [add(zero.label, mode)] });
      expect(idsOf(after.list())).toEqual(idsOf(before.list()));
      expect(after.skills.filter(({ added }) => added).map(({ id }) => id)).toEqual([zero.id]);
    }
  });

  it("shows also when it needs a different ascendancy", () => {
    const { list, skills } = build({ ...arc, preferences: three, additionalSkills: [add("Blood Boil", "interested")] });
    const boil = skills.find(({ label }) => label === "Blood Boil")!;
    expect(boil).toMatchObject({ added: true, needs: ["Ritualist"] });
    expect(idsOf(list())).toContain(boil.id);
    expect(list()).toMatchObject({ total: 327, otherAscendancies: 79 });
  });
});

describe("the focus after a row goes away", () => {
  const interested = { ...arc, preferences: three, additionalSkills: [add("Blood Boil", "interested")] };
  const none = { open: {}, limits: {} };

  it("moves to the row that is now in the same place", () => {
    // Blood Boil needs a different ascendancy, so its row is there only while it is in the build.
    const before = build(interested).list().groups;
    const group = before.find(({ skills }) => skills.some(({ label }) => label === "Blood Boil"))!;
    const index = group.skills.findIndex(({ label }) => label === "Blood Boil");
    const { groups } = build({ ...arc, preferences: three }).list();
    const now = groups.find(({ id }) => id === group.id)!;
    expect(now.skills[index]!.id).toBe(group.skills[index + 1]!.id);
    const state = { open: { [group.id]: true }, limits: { [group.id]: 600 } };
    expect(focusAfterRow(groups, state, { group: group.id, index })).toEqual({ kind: "row", group: group.id, index });
  });

  it("moves to the heading of the group, or of the list, when no row is in that place", () => {
    const { groups } = build({ ...arc, preferences: three }).list();
    const full = groups.find(({ id }) => id === "full")!;
    const last = full.skills.length - 1;
    const at = (index: number, state = none) => focusAfterRow(groups, state, { group: "full", index });
    expect(at(last)).toMatchObject({ kind: "row", index: last });
    expect(at(last + 1)).toEqual({ kind: "group", group: "full" });
    expect(at(0, { open: { full: false }, limits: {} })).toEqual({ kind: "group", group: "full" });
    // The page shows 15 rows of this group.
    expect(focusAfterRow(groups, { open: { none: true }, limits: {} }, { group: "none", index: 14 }).kind).toBe("row");
    expect(focusAfterRow(groups, { open: { none: true }, limits: {} }, { group: "none", index: 15 }).kind).toBe("group");
    expect(focusAfterRow(groups, none, { group: "must", index: 0 })).toEqual({ kind: "heading" });
    expect(focusAfterRow([], none, { group: "full", index: 0 })).toEqual({ kind: "heading" });
  });
});

describe("the search menu", () => {
  const example = build({
    ...arc,
    preferences: three,
    neverUse: ["Minion"],
    additionalSkills: [add("Spark"), add("Blood Boil", "interested"), add("Lightning Arrow", "interested")],
  });
  const reasonsOf = (menu: ReturnType<typeof example.menu>) => new Map(menu.map(({ label, reason }) => [label, reason]));

  it("gives each reason, and the first one when more than one applies", () => {
    const reasons = reasonsOf(example.menu());
    expect(reasons.get("Arc")).toBe("Your main skill");
    expect(reasons.get("Spark")).toBe("Added");
    // Added comes before the ascendancy and before the weapon.
    expect(reasons.get("Blood Boil")).toBe("Added");
    expect(reasons.get("Lightning Arrow")).toBe("Added");
    expect(example.skills.some(({ label }) => label === "Lightning Arrow")).toBe(false);
    expect([...reasons.values()].filter((reason) => reason?.startsWith("Needs ")).length).toBeGreaterThan(50);
    expect(reasons.get("Ice-Tipped Arrows")).toBe("Not usable with Quarterstaves");
    expect(reasons.get("Raise Zombie")).toBe("Removed by “Never use Minion”");
    expect(reasons.get("Ice Strike")).toBeNull();
  });

  it("names the Must mechanics that a skill does not have, after a Never use", () => {
    const { menu } = build({ preferences: [must("Lightning"), must("Curse")], neverUse: ["Minion"] });
    const reasons = reasonsOf(menu());
    expect(reasons.get("Spark")).toBe("Removed by “Must Curse”");
    expect(reasons.get("Fireball")).toBe("Removed by “Must Lightning” and “Must Curse”");
    expect(reasons.get("Raise Zombie")).toBe("Removed by “Never use Minion”");
  });

  it("names both items when the engine checks the off-hand", () => {
    const { menu, result } = build({ weapon: "One Hand Mace", offHand: "Shield", preferences: three });
    expect(result.ranking.weapon.equipmentPair?.state).toBe("allowed");
    expect(reasonsOf(menu()).get("Lightning Arrow")).toMatch(/^Not usable with One Hand Maces? and Shields?$/);
  });

  it("can select exactly the skills that the list can add, for each kind of choice", () => {
    const inputs: Partial<BuildChoices>[] = [
      {},
      { ...arc, preferences: seven },
      { mainSkill: "Herald of Ice", weapon: "Bow", preferences: three, neverUse: ["Fire", "Minion"] },
      { weapon: "Unarmed", preferences: [must("Attack"), pick("Cold")] },
      { characterClass: "Witch", ascendancy: "Infernalist", weapon: "Wand", preferences: [must("Fire")], neverUse: ["Totem"] },
      { weapon: "One Hand Mace", offHand: "Shield", preferences: three },
      { weapon: "One Hand Sword", offHand: "One Hand Mace", preferences: three },
    ];
    for (const input of inputs) {
      const { menu, skills, result } = build(input);
      const entries = menu();
      // A skill of the ascendancy that the engine removed has a warning, and the player can still add it.
      const warned = new Set(entries.filter(({ warnings }) => warnings.length > 0).map(({ id }) => id));
      expect(entries.every(({ id, ofAscendancy }) => !warned.has(id) || ofAscendancy)).toBe(true);
      expect(skills.some(({ id }) => warned.has(id))).toBe(false);
      const free = entries.filter(({ id, reason }) => reason === null && !warned.has(id)).map(({ id }) => id);
      expect(new Set(free)).toEqual(new Set(skills.filter(({ needs, added }) => needs.length === 0 && !added).map(({ id }) => id)));
      expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
      // Only a hidden duplicate is not in the menu.
      const inMenu = new Set(entries.map(({ id }) => id));
      const missing = menus.additional.filter(({ skill }) => !inMenu.has(skill.id));
      expect(missing.every(({ skill }) => data.hiddenSkillVariants.has(skill.id))).toBe(true);
      // The engine without the "Must" and "Never use" entries shows which skills the weapon removes, and which the rules remove.
      const open = build({ ...input, neverUse: [], preferences: input.preferences?.filter(({ weight }) => weight !== MUST) ?? [] });
      const idsWith = (start: string) => entries.filter(({ reason }) => reason?.startsWith(start)).map(({ id }) => id).sort();
      const left = new Set(skills.map(({ id }) => id));
      const kept = new Set(open.skills.map(({ id }) => id));
      const byRules = open.skills.filter(
        ({ id, needs, added }) => !left.has(id) && needs.length === 0 && !added && !warned.has(id),
      );
      expect(idsWith("Removed by ")).toEqual(byRules.map(({ id }) => id).sort());
      const other = new Set(entries.filter(({ reason }) => /^(Your main skill|Added|Needs )/.test(reason ?? "")).map(({ id }) => id));
      expect(idsWith("Not usable with ")).toEqual([...inMenu].filter((id) => !kept.has(id) && !other.has(id) && !warned.has(id)).sort());
      expect(idsWith("Removed by ").length > 0).toBe(result.ranking.requirements.length + result.ranking.exclusions.length > 0);
    }
  });

  it("has the skills of the ascendancy first, then the other skills, then the disabled results, each by score", () => {
    const entries = example.menu();
    const links = data.rules.ascendancyLinks;
    const isLinked = ({ id }: { id: string }) => (links.get(id) ?? []).includes("Martial Artist");
    const starts = entries.flatMap(({ startsPart }, index) => (startsPart ? [index] : []));
    expect(starts).toHaveLength(2);
    const [others, off] = starts as [number, number];
    const parts = [entries.slice(0, others), entries.slice(others, off), entries.slice(off)] as const;
    expect(parts[0].length).toBeGreaterThan(0);
    expect(parts[0].every((entry) => isLinked(entry) && entry.reason === null)).toBe(true);
    expect(parts[1].every((entry) => !isLinked(entry) && entry.reason === null)).toBe(true);
    expect(parts[2].every(({ reason }) => reason !== null)).toBe(true);
    for (const part of parts) {
      const scores = part.map(({ score }) => score!);
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
    }
    expect(parts[1][0]!.score).toBe(10);
    // The score is that of the engine, and a removed skill has one too.
    const byId = new Map(entries.map((entry) => [entry.id, entry.score]));
    for (const { id, row } of example.skills) expect(byId.get(id)).toBe(row.score);
    expect(entries.find(({ label }) => label === "Arc")!.score).toBe(10);
  });

  it("has no part for the ascendancy when the build has none", () => {
    const entries = build({ ...arc, characterClass: "", ascendancy: "", preferences: three }).menu();
    const starts = entries.filter(({ startsPart }) => startsPart);
    expect(starts).toHaveLength(1);
    expect(starts[0]!.reason).not.toBeNull();
  });
});

describe("the skills of the selected ascendancy", () => {
  const rowsOf = (choices: Partial<BuildChoices>) =>
    build(choices)
      .ascendancy()!
      .skills.map(({ label, added, reason, warnings }) => [label, added, reason, warnings]);
  const monk = { characterClass: "Monk", ascendancy: "Martial Artist" };
  const owner: Partial<BuildChoices> = {
    ...monk,
    mainSkill: "Ice Strike",
    weapon: "Unarmed",
    preferences: [pick("AoE"), pick("Attack", "high"), pick("Cold")],
    additionalSkills: [add("Hollow Form")],
  };
  const notChecked = ["Weapon compatibility not checked"];

  it("are all there with Unarmed, which removes them from the list", () => {
    const { list, ascendancy } = build(owner);
    const inList = idsOf(list({ source: "ascendancy" }));
    const { title, skills } = ascendancy()!;
    expect(title).toBe("Martial Artist skills");
    expect(skills.map(({ label }) => label).sort()).toEqual(["Hollow Focus", "Hollow Form", "Hollow Resonance"]);
    expect(skills.some(({ id }) => inList.includes(id))).toBe(false);
    for (const { label, added, reason, warnings } of skills)
      expect([label, added, reason, warnings]).toEqual([label, label === "Hollow Form", null, notChecked]);
  });

  it("are there without a match and without a preference, and keep their place when the player adds one", () => {
    const labels = (choices: Partial<BuildChoices>) => rowsOf(choices).map(([label]) => label);
    expect(labels(monk)).toEqual(["Hollow Focus", "Hollow Form", "Hollow Resonance"]);
    expect(labels({ ...monk, preferences: [pick("Minion")] })).toEqual(labels(monk));
    expect(labels({ ...monk, additionalSkills: [add("Hollow Focus")] })).toEqual(labels(monk));
    expect(labels({ ...owner, additionalSkills: [add("Hollow Resonance")] })).toEqual(labels(owner));
  });

  it("give a warning for a missing Must, and stay out of reach for a Never use and for a weapon that cannot use them", () => {
    const missing = ["Does not have your Must: Curse"];
    expect(rowsOf({ ...monk, preferences: [must("Curse")] }).map((row) => row.slice(2))).toEqual([
      [null, missing],
      [null, missing],
      [null, missing],
    ]);
    const bow = build({ ...monk, weapon: "Bow", preferences: three }).ascendancy()!.skills;
    expect(bow.map(({ label, reason }) => [label, reason])).toContainEqual(["Hollow Focus", "Not usable with Bows"]);
    const infernalist = { characterClass: "Witch", ascendancy: "Infernalist", neverUse: ["Minion"] };
    const never = build(infernalist).ascendancy()!.skills;
    expect(never.find(({ label }) => label === "Summon Infernal Hound")!.reason).toBe("Removed by “Never use Minion”");
  });

  it("keep the problem as a warning when the skill is in the build", () => {
    const rowOf = (choices: Partial<BuildChoices>, name: string) => rowsOf(choices).find(([label]) => label === name);
    expect(rowOf({ ...monk, weapon: "Bow", additionalSkills: [add("Hollow Focus")] }, "Hollow Focus")).toEqual([
      "Hollow Focus",
      true,
      null,
      ["Not usable with Bows"],
    ]);
    const hound = "Summon Infernal Hound";
    const infernalist = { characterClass: "Witch", ascendancy: "Infernalist", neverUse: ["Minion"] };
    expect(rowOf({ ...infernalist, additionalSkills: [add(hound, "interested")] }, hound)).toEqual([
      hound,
      true,
      null,
      ["Has your Never use: Minion"],
    ]);
  });

  it("agree with the search menu, and leave out the main skill", () => {
    const { menu } = build(owner);
    const focus = menu().find(({ label }) => label === "Hollow Focus")!;
    expect(focus).toMatchObject({ reason: null, warnings: notChecked, ofAscendancy: true });
    const demon = { characterClass: "Witch", ascendancy: "Infernalist", mainSkill: "Demon Form", preferences: three };
    expect(rowsOf(demon).map(([label]) => label)).not.toContain("Demon Form");
  });

  it("have no part without an ascendancy, or when the data links no skill to it", () => {
    expect(build({ preferences: three }).ascendancy()).toBeUndefined();
    expect(build({ characterClass: "Warrior", ascendancy: "Titan", preferences: three }).ascendancy()).toBeUndefined();
  });
});

describe("the lines below the list", () => {
  it("counts the skills that the equipment removes, and names it", () => {
    const { result } = build({ ...arc, preferences: three, neverUse: ["Minion"] });
    const { equipment, rules } = leftOut(result);
    expect(equipment!.removed).toBe(result.ranking.weapon.notUsable);
    expect(equipment!.text).toBe(
      `${equipment!.removed} skills are not in the list, because you cannot use them with Quarterstaves.`,
    );
    expect(rules.map(({ rule, text }) => [rule, text])).toEqual([
      ["Never use Minion", `removed ${result.ranking.exclusions[0]!.removed} skills.`],
    ]);
  });

  it("does not say that skills are removed when no weapon is selected or when none is removed", () => {
    expect(leftOut(build({ preferences: three }).result)).toEqual({ equipment: undefined, rules: [] });
    const { result } = build({ ...arc, preferences: three });
    const weapon = (notUsable: number): PreviewResult => ({
      ...result,
      ranking: { ...result.ranking, weapon: { ...result.ranking.weapon, notUsable } },
    });
    expect(leftOut(weapon(0)).equipment).toBeUndefined();
    expect(leftOut(weapon(1)).equipment!.text).toBe(
      "1 skill is not in the list, because you cannot use it with Quarterstaves.",
    );
  });
});
