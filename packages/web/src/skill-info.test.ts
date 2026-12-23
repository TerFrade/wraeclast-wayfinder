import { describe, expect, it } from "vitest";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { scoreAdditionalSkills } from "./additional-skills.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { combinationInfo, linkReason, mechanicInfo, skillInfo } from "./skill-info.js";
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

  it("has a different note for a persistent skill with a triggered part", () => {
    const NOTE = "This skill stays active. A part of it starts by itself.";
    expect(box("Serpent Bearer").note).toBe(NOTE);
    for (const label of ["Herald of Ash", "War Banner", "Hollow Form", "Contagion"]) expect(box(label).note, label).toBeNull();
    expect(menus.additional.filter(({ skill }) => boxOf(skill.id).note === NOTE).map(({ label }) => label)).toEqual([
      "Arcane Parry",
      "Arctic Tomb",
      "Chargedflame",
      "Explosive Transmutation",
      "Frostflame",
      "Kalguuran Standard",
      "Karui Standard",
      "Lightless Stalker",
      "Magma Barrier",
      "Maraketh Standard",
      "Scapegoat",
      "Seething Metal",
      "Serpent Bearer",
      "Shadow Illusion",
      "Trail of Caltrops",
      "Vaal Standard",
      "Void Illusion",
      "Wind Dancer",
    ]);
  });

  it("gives the ailments that the skill can cause, with the conditions", () => {
    expect(box("Lightning Arrow").causes).toEqual([{ name: "Shock", conditions: [] }]);
    expect(box("Herald of Thunder").causes).toEqual([]);
    const howl = box("Arctic Howl").causes;
    expect(howl.map(({ name }) => name).sort()).toEqual(["Chill", "Freeze"]);
    expect(howl.find(({ name }) => name === "Freeze")!.conditions.join(" ")).toContain("Primed for Freeze");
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

  it.each([
    ["Shock", "Lightning Arrow", "causes", "Lightning Arrow can cause Shock, by itself."],
    ["Shock", "Herald of Thunder", "uses", "Herald of Thunder uses Shock."],
    ["Bleeding", "Lightning Arrow", "none", "Lightning Arrow cannot cause Bleeding by itself, and does not use it."],
  ])("says how the ailment %s applies to the main skill %s", (name, skill, state, text) => {
    const info = mechanic(name, skill);
    expect(info.mainSkill).toEqual({ state, text });
    expect(info.countText).toBe(`${info.skills} skills can cause it or use it.`);
  });

  it.each([
    ["Freeze", "Arctic Howl", "Condition: Another skill must first bring the enemy to Primed for Freeze."],
    ["Ignite", "Gas Arrow", "Condition: A Detonator Skill must make the gas explode."],
  ])("gives the condition of %s for %s, and does not say that it does this by itself", (name, skill, condition) => {
    expect(mechanic(name, skill).mainSkill).toEqual({ state: "causes", text: `${skill} can cause ${name}. ${condition}` });
  });

  it("says by itself only for the facts without a condition", () => {
    const conditional: string[] = [];
    for (const { skill, label } of menus.additional)
      for (const { name, conditions } of boxOf(skill.id).causes) {
        const { text } = mechanicInfo(name, skill.id, { data, filters, labels: menus.labels }).mainSkill!;
        expect(text.includes("by itself"), label).toBe(conditions.length === 0);
        for (const condition of conditions) expect(text).toContain(`Condition: ${condition}`);
        if (conditions.length > 0) conditional.push(`${skill.displayName}: ${name}`);
      }
    expect(conditional.sort()).toEqual([
      "Arctic Howl: Freeze",
      "Blood Sacrifice: Bleeding",
      "Decompose: Ignite",
      "Decompose: Ignite",
      "Gas Arrow: Ignite",
      "Gas Grenade: Ignite",
      "Poison Trap: Ignite",
      "Release Toxins: Ignite",
    ]);
  });

  it("does not say no when a fact about the ailment is not known", () => {
    const id = idOf("Earthquake");
    const facts = data.combinationSkills!.get(id)!;
    const ailments = { ...facts.facts.ailments, Shock: { ...facts.facts.ailments.Shock, state: "not known" as const } };
    const combinationSkills = new Map(data.combinationSkills).set(id, { ...facts, facts: { ...facts.facts, ailments } });
    const infoWith = (snapshot: typeof data) => mechanicInfo("Shock", id, { data: snapshot, filters, labels: menus.labels }).mainSkill;
    expect(infoWith(data)!.state).toBe("none");
    expect(infoWith({ ...data, combinationSkills })).toEqual({
      state: "unsure",
      text: "The data does not show for certain if Earthquake can cause or use Shock.",
    });
  });

  it("has no line about the main skill when there is none", () => {
    expect(mechanic("Chaining").mainSkill).toBeNull();
  });
});

describe("the part about the main skill", () => {
  const link = { rule: "L2", reason: "It gives A.", fact: "Main can cause A.", conditions: ["The enemy must have A."] } as const;
  const works = (...links: unknown[]) => combinationInfo({ result: "works well", links } as never, "Main", "Other", true);

  it("names the owner of each reason, and keeps each condition with its reason", () => {
    expect(works({ ...link, owner: "other" }, { ...link, owner: "main", fact: null, conditions: [] })).toEqual({
      title: "With Main",
      result: "Works well.",
      reasons: [
        { text: "Other: It gives A. Main can cause A.", conditions: ["Condition: The enemy must have A."] },
        { text: "Main: It gives A.", conditions: [] },
      ],
      note: null,
    });
    expect(linkReason({ owner: "main", reason: link.reason }, "Main")).toBe("Main: It gives A.");
    expect(linkReason({ owner: "other", reason: link.reason }, "Main")).toBe("It gives A.");
  });

  it("says when two skills that work well have no weapon in common", () => {
    const pair = (commonWeapon: boolean) =>
      combinationInfo({ result: "works well", links: [{ ...link, owner: "other" }] } as never, "Main", "Other", commonWeapon);
    expect(pair(false)).toEqual({ ...pair(true), note: "These two skills have no weapon in common." });
  });

  it("does not say that a skill does not work", () => {
    const none = combinationInfo(
      { result: "no direct link", unmet: [{ owner: "other", reason: "It needs a Slam.", fact: "Main is not a Slam." }] } as never,
      "Main",
      "Other",
      false,
    );
    expect(none).toMatchObject({
      result: "No direct link.",
      reasons: [{ text: "Other: It needs a Slam. Main is not a Slam.", conditions: [] }],
      note: "The skill can still be useful, and another skill can meet this need.",
    });
    expect(combinationInfo({ result: "not known" } as never, "Main", "Other", false)).toMatchObject({
      result: "Not known.",
      reasons: [],
      note: "The tool found no link. It does not check each kind of link yet.",
    });
  });
});
