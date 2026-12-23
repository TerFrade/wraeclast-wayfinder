import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { scoreAdditionalSkills } from "./additional-skills.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { mechanicInfo, skillInfo } from "./skill-info.js";
import { previewSkillList } from "./skill-list.js";
import { mechanicSearch, skillMenus } from "./suggestions.js";

const data = loadLocalPreviewData();
const menus = skillMenus(data);
const filters = makeFilters(data.objects, data.rules);
const idOf = (label: string) => {
  const option = menus.additional.find((item) => item.label === label);
  if (option === undefined) throw new Error(`No menu entry ${label}`);
  return option.skill.id;
};

const preferences: BuildChoices["preferences"] = ["Chaining", "Lightning", "Repeatable", "Attack Speed", "Cast"].map(
  (mechanic) => ({ mechanic, weight: "high" }),
);
const result = previewSkillList(toBuildIntent({ ...initialChoices, mainSkill: "Arc", preferences }), data);
if (!result.ok) throw new Error("Expected valid input");
const { ranking } = result;
const { rows: scores } = scoreAdditionalSkills(data, preferences);
const boxOf = (id: string) => skillInfo(id, { data, filters, labels: menus.labels, scores, ranking })!;
const box = (label: string) => boxOf(idOf(label));
const mechanic = (name: string, mainSkill: string | null = null) =>
  mechanicInfo(name, mainSkill === null ? null : idOf(mainSkill), { data, filters, labels: menus.labels });

describe("the box of a skill", () => {
  it("shows the main skill with its matches, its gem level and its text without link marks", () => {
    const arc = box("Arc");
    expect(arc).toMatchObject({ label: "Arc", sources: ["Skill gem"], gemLevel: 5, needs: [], note: null });
    expect(arc.descriptions).toHaveLength(1);
    expect(arc.descriptions[0]).toMatch(/^An arc of Lightning stretches .* Chains on to other nearby enemies\./);
    expect(arc.mechanics).toEqual(
      ["Chaining", "Lightning", "Projectile", "Repeatable", "Spell"].map((name) => ({ name, fromText: false })),
    );
    expect(arc.matches.map(({ preference, points, how }) => [preference, points, how])).toEqual(
      ["Chaining", "Lightning", "Repeatable"].map((name) => [name, 4, "matches a skill tag"]),
    );
    // Cast cannot score, so the skill does not miss it.
    expect(arc.misses).toEqual(["Attack Speed"]);
  });

  it("gives the first three game terms in the order of the text, with their definitions", () => {
    const { terms } = box("Arc");
    expect(terms.map(({ term }) => term)).toEqual(["Lightning Damage", "Chain", "Effect Consumption"]);
    expect(terms[1]!.definition).toMatch(/^Effects that Chain are redirected to another target/);
  });

  it("has a complete box for each record", () => {
    let empty = 0;
    for (const { skill } of menus.additional) {
      const info = boxOf(skill.id);
      expect(info.sources.length, skill.id).toBeGreaterThan(0);
      expect(info.terms.length, skill.id).toBeLessThanOrEqual(3);
      expect(new Set(info.terms.map(({ term }) => term)).size, skill.id).toBe(info.terms.length);
      expect(info.terms.every(({ definition }) => definition !== ""), skill.id).toBe(true);
      expect(JSON.stringify([info.terms, info.descriptions, info.matches]), skill.id).not.toMatch(/\[[A-Za-z]+(\|[^\]]*)?\]/);
      expect(info.matches.length + info.misses.length, skill.id).toBe(4);
      expect(info.gemLevel, skill.id).toBe(skill.craftingLevel > 0 ? skill.craftingLevel : null);
      if (info.descriptions.length === 0) empty++;
    }
    expect(empty).toBeGreaterThan(0);
  });

  it("states the needs, the source and the note", () => {
    expect(box("Ice Strike").needs).toEqual(["Quarterstaff"]);
    expect(box("Hollow Form")).toMatchObject({
      sources: ["Granted by Martial Artist"],
      gemLevel: null,
      needs: ["Any Melee Martial Weapon", "meta gem"],
    });
    expect(box("Leylines · Source unknown")).toMatchObject({ sources: ["Source unknown"], gemLevel: null, note: null });
    expect(box("Spark · Triggered by Earthbound").note).toBe("The item or effect uses this skill. You do not press it.");
  });

  it("marks a mechanic that a reviewed decision takes from the text", () => {
    const { mechanics } = box("Ball Lightning");
    expect(mechanics.filter(({ fromText }) => fromText).length).toBeGreaterThan(0);
    expect(mechanics).toContainEqual({ name: "Lightning", fromText: false });
  });

  it("gives the reason of each text match, and the game text of an effect", () => {
    const matches = menus.additional.flatMap(({ skill }) => boxOf(skill.id).matches);
    const text = matches.filter(({ how }) => !/skill tag|gives or changes/.test(how));
    expect(text.length).toBeGreaterThan(0);
    expect(text.every(({ reason }) => (reason ?? "") !== "")).toBe(true);
    expect(matches.filter(({ how }) => how === "matches a skill tag").every(({ reason }) => reason === null)).toBe(true);
    const effects = matches.filter(({ preference }) => preference === "Attack Speed");
    expect(effects.length).toBeGreaterThan(0);
    expect(effects.every(({ lines }) => lines.length > 0 && lines.every((line) => line.startsWith("“")))).toBe(true);
    expect(effects.flatMap(({ lines }) => lines)).toContain("“40% less Attack Speed” (gives no points)");
  });

  it("does not use a reviewed reason for a different snapshot", () => {
    const { id } = menus.additional.find(({ label }) => label === "Acidic Concoction")!.skill;
    const fire = scoreAdditionalSkills(data, [{ mechanic: "Fire", weight: "high" }]);
    const reasonIn = (snapshotId: string) =>
      skillInfo(id, {
        data,
        filters,
        labels: menus.labels,
        scores: fire.rows,
        ranking: { ...fire.ranking!, snapshot: { ...fire.ranking!.snapshot, snapshotId } },
      })!.matches[0]!.reason;
    expect(reasonIn(data.snapshotId)).toMatch(/^A hit on a poisoned enemy can create a gas cloud\./);
    expect(reasonIn("different-source")).toBe("The preview cannot confirm the conditions for this match.");
  });

  it("has no box for an unknown record", () => {
    expect(skillInfo("nope", { data, filters, labels: menus.labels, scores, ranking })).toBeNull();
  });
});

describe("the box of a mechanic", () => {
  const names = mechanicSearch(data).search.map(({ name }) => name);
  // One run of the ranking for all names. It gives the matches of each name.
  const { rows } = scoreAdditionalSkills(data, names.map((name) => ({ mechanic: name, weight: "low" })));
  const matching = (name: string) =>
    menus.additional.filter(({ skill }) => rows.get(skill.id)!.matches.some(({ preference }) => preference === name)).length;

  it("gives the definition, the number of skills and the main skill", () => {
    const { definition, ...rest } = mechanic("Chaining", "Arc");
    expect(definition).toMatch(/^Effects that Chain are redirected to another target/);
    const skills = matching("Chaining");
    expect(skills).toBeGreaterThan(1);
    expect(rest).toEqual({
      name: "Chaining",
      skills,
      countText: `${skills} skills have it.`,
      mainSkill: { state: "has", text: "Arc has Chaining." },
    });
  });

  it("counts the skills that the ranking matches, for each name of the search", () => {
    expect(names.length).toBeGreaterThan(100);
    for (const name of names) expect(mechanic(name).skills ?? 0, name).toBe(matching(name));
  });

  it("says when the snapshot has no definition or when the tool cannot check the name", () => {
    for (const name of ["Cast", "Vaal"])
      expect(mechanic(name, "Arc")).toEqual({
        name,
        definition: null,
        skills: null,
        countText: "The preview cannot check which skills have this mechanic.",
        mainSkill: null,
      });
    expect(mechanic("Link")).toMatchObject({ definition: null, skills: 1, countText: "1 skill has it." });
    expect(mechanic("Attack Speed")).toMatchObject({ definition: null, countText: "7 skills give or change it." });
  });

  it.each([
    ["Fire", "Arc", "none", "Arc does not have Fire."],
    ["Cold", "Spark", "from-text", "Spark has Cold, from its text."],
    ["Melee", "Infernal Cry", "uses", "Infernal Cry uses Melee, but does not have it as its own mechanic."],
    ["Chaos", "Fire Trap", "unsure", "The data does not show for certain if Fire Trap has Chaos."],
    ["Ignite Magnitude", "Fire Trap", "has", "Fire Trap gives or changes Ignite Magnitude."],
    ["Attack Speed", "Arc", "none", "The tool did not find that Arc gives or increases Attack Speed."],
  ])("says how %s applies to the main skill %s", (name, skill, state, text) => {
    expect(mechanic(name, skill).mainSkill).toEqual({ state, text });
  });

  it("does not say no for a mention in the text that has no decision", () => {
    const open = { ...filters, matchOf: () => null, decision: () => null, textEvidence: () => true } as unknown as typeof filters;
    const info = mechanicInfo("Fire", idOf("Arc"), { data, filters: open, labels: menus.labels });
    expect(info.mainSkill!.state).toBe("unsure");
  });

  it("has no line about the main skill when there is none", () => {
    expect(mechanic("Chaining").mainSkill).toBeNull();
  });
});
