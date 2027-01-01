import { describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import { areaMeaning, createAdapter } from "./adapter.js";
import type { SkillRecord } from "./expected.js";
import { setupInput, setupResult, type SetupInput } from "./format.js";
import { REVIEWED_LIST } from "./left-out.js";
import { FIXED_SETTINGS } from "./settings.js";
import { trialRuns } from "./setups.js";

const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
const gems = readSnapshotJson(set, "repoe-poe2", "data/skill_gems.json") as Record<string, { grants_skills?: string[] }>;
const input = trialRuns(set).find(({ id }) => id === "spark/2/SkillGemSpark")!.input;

/** The answer of engine.lua for the Spark setup, with only the parts that a test needs. */
const answer = (change: Record<string, unknown> = {}) => ({
  skillId: "SparkPlayer",
  gemLevel: 8,
  statSet: "Base",
  supports: [],
  class: "Sorceress",
  characterLevel: 31,
  treeVersion: "1_0",
  passives: ["SORCERESS"],
  version: "0.28.1",
  values: { hit: { lightning: { min: 2, max: 45 } }, averageHit: 25, resistances: [], maximumHit: [] },
  stats: [{ skillId: "SparkPlayer", stat: "spark_min_time_between_target_clearing_ms", value: 660, map: "none" }],
  texts: [],
  settings: [...Object.entries(FIXED_SETTINGS), ["enemyLevel", 31]].map(([name, value]) => ({ name, value, shown: false })),
  off: ["buffArcaneSurge"],
  ...change,
});
const calculate = (change?: Record<string, unknown>, own: SetupInput = input, list = REVIEWED_LIST) => createAdapter(set, { request: () => Promise.resolve(answer(change)) }, list).calculate(own);

describe("the input format", () => {
  it("refuses a different version, an unknown key and a level that does not exist", () => {
    expect(setupInput.safeParse(input).success).toBe(true);
    for (const change of [{ version: 2 }, { extra: 1 }, { characterLevel: 0 }, { characterLevel: 1.5 }]) expect(setupInput.safeParse({ ...input, ...change }).success).toBe(false);
  });
});

describe("the state", () => {
  it("is complete when the reviewed list has each effect", async () => {
    const result = await calculate();
    expect(result).toMatchObject({ state: "complete", leftOut: [], problem: null });
    expect(result.values).toMatchObject({ averageHit: 25, manaCost: null });
    expect(setupResult.parse(result)).toEqual(result);
  });

  it("becomes partial when one entry of the reviewed list goes away", async () => {
    const { spark_min_time_between_target_clearing_ms: _, ...stats } = REVIEWED_LIST.stats;
    const result = await calculate({}, input, { ...REVIEWED_LIST, stats });
    expect(result).toMatchObject({ state: "partial", leftOut: [{ check: 1, effect: "spark_min_time_between_target_clearing_ms = 660", answer: "missing" }] });
  });

  it("is partial when only the name of a stat tells what it does", async () => {
    const result = await calculate({ stats: [{ skillId: "SparkPlayer", stat: "spark_pathing_width_bounds", value: 20, map: "none" }] });
    expect(result).toMatchObject({ state: "partial", leftOut: [{ effect: "spark_pathing_width_bounds = 20", answer: "not known" }] });
  });

  it("is partial for a stat that nobody reviewed and for a text that PoB does not understand", async () => {
    expect((await calculate({ stats: [{ skillId: "SparkPlayer", stat: "new_stat", value: 1, map: "empty" }] })).leftOut).toMatchObject([{ check: 1, effect: "new_stat = 1" }]);
    expect((await calculate({ texts: [{ source: "extra line", line: "+5 to Maximum Darkness" }] })).leftOut).toMatchObject([{ check: 2, effect: "+5 to Maximum Darkness" }]);
  });

  it("is partial with no skill values when PoB does not calculate the skill", async () => {
    const result = await calculate({ disabled: "no weapon", values: { hit: [], allDps: 0, life: 100, resistances: [], maximumHit: [] } });
    expect(result.state).toBe("partial");
    expect(result.values).toMatchObject({ hit: null, allDps: null, life: 100 });
  });

  it("is partial when PoB does not use a support", async () => {
    const own = { ...input, skill: { ...input.skill, supports: ["Metadata/Items/Gem/SupportGemConsideredCasting"] } };
    expect((await calculate({}, own)).leftOut).toContainEqual(expect.objectContaining({ source: "SupportConsideredCastingPlayer", effect: "all effects of the support" }));
  });

  it("is not_evaluated for an error, for no average hit, and for a setup or a setting that we did not ask for", async () => {
    const failed = await createAdapter(set, { request: () => Promise.reject(new Error("the time limit of 30 seconds is over\nstack traceback:\nx")) }).calculate(input);
    expect(failed).toMatchObject({ state: "not_evaluated", values: null, problem: "the time limit of 30 seconds is over" });
    expect(await calculate({ values: { hit: [], resistances: [], maximumHit: [] } })).toMatchObject({ state: "not_evaluated", values: null });
    expect((await calculate({ skillId: "ArcPlayer" })).problem).toBe("PoB uses the skill ArcPlayer, and not SparkPlayer.");
    expect((await calculate({ gemLevel: 9 })).state).toBe("not_evaluated");
    expect((await calculate({ passives: ["SORCERESS", "Life"] })).state).toBe("not_evaluated");
    expect((await calculate({ settings: [{ name: "newSetting", value: 1, shown: false }] })).problem).toContain("newSetting = 1. It is not in settings.ts.");
    expect((await calculate({ settings: [{ name: "enemyDistance", value: 5, shown: true }] })).problem).toContain("the setting enemyDistance 5, and not 20");
  });
});

describe("the area", () => {
  it("has the name that the pinned text gives to the length", async () => {
    const skills = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, SkillRecord>;
    const [first, second] = ["active_skill_base_area_of_effect_radius", "active_skill_base_secondary_area_of_effect_radius"] as const;
    expect(areaMeaning(skills.OrbOfStormsPlayer!, 8, first)).toBeNull();
    expect(areaMeaning(skills.OrbOfStormsPlayer!, 8, second)).toBe("Orb radius");
    expect(areaMeaning(skills.RendingDashPlayer!, 8, first)).toBe("Dash width");
    const result = await calculate({ values: { hit: [], averageHit: 25, primaryArea: 2, resistances: [], maximumHit: [] } });
    expect(result.values).toMatchObject({ primaryArea: { metres: 2, meaning: null }, secondaryArea: null });
  });
});

describe("an exported PoB file", () => {
  const own: SetupInput = { ...input, weapon: null };
  const spark = { skillId: "SparkPlayer", known: true, enabled: true };
  const run = (items: { slot: string; item: string; state: string }[], level = 8, change: Record<string, unknown> = {}, supports: string[] = []) =>
    createAdapter(set, {
      request: () =>
        Promise.resolve(answer({ import: { ascendancy: "None", items, questRewards: [], selected: { level, supports: [] }, groups: [], skills: [spark], unknownPassives: [], disconnectedPassives: [], wrongAttributes: [], ...change } })),
    }).calculateXml({ ...own, skill: { ...own.skill, supports } }, "<file>");
  it("is partial when PoB loses a passive, and names each one", async () => {
    const { result } = await run([], 8, { unknownPassives: ["99999999"], disconnectedPassives: ["Strength (535)"] });
    expect(result).toMatchObject({ state: "partial", leftOut: [{ source: "file passive", effect: "99999999", answer: "missing" }, { source: "file passive", effect: "Strength (535)", answer: "missing" }] });
  });
  it("names each passive with a choice that PoB does not use", async () => {
    const text = "Attribute (3463): no choice in the file, Attribute in PoB";
    expect((await run([], 8, { wrongAttributes: [text] })).result).toMatchObject({ state: "partial", leftOut: [{ source: "file passive", effect: text, answer: "missing" }] });
  });
  it("uses the group that PoB calculates for the level and the supports", async () => {
    // The first group of the list is a different copy of the skill.
    const groups = [{ skillId: "SparkPlayer", level: 8, quality: 0, supports: 0 }];
    expect((await run([], 8, { groups, selected: { level: 5, supports: [] } })).result).toMatchObject({ state: "not_evaluated", problem: "The file has gem level 5, and the input has 8." });
    const withSupport = (supports: string[]) => run([], 8, { selected: { level: 8, supports } }, ["Metadata/Items/Gem/SupportGemConsideredCasting"]);
    expect((await withSupport(["SupportConsideredCastingPlayer"])).result.state).toBe("partial");
    expect((await withSupport(["SupportHeftPlayer"])).result).toMatchObject({ state: "not_evaluated", problem: "The skill has different supports. In PoB: SupportHeftPlayer. In the input: SupportConsideredCastingPlayer." });
  });
  it("names each other skill that is on, and accepts a skill that is off", async () => {
    const other = (skillId: string, known: boolean, enabled: boolean) => ({ skillId, known, enabled });
    const { result } = await run([], 8, { skills: [other("ArcPlayer", true, true), spark, other("NewPlayer", false, true), other("OrbOfStormsPlayer", true, false)] });
    expect(result.state).toBe("partial");
    expect(result.leftOut).toMatchObject([{ source: "file skill ArcPlayer", answer: "not known" }, { source: "file skill NewPlayer", answer: "missing" }]);
    expect(result.leftOut).toHaveLength(2);
    expect(result.accepted).toContainEqual(expect.objectContaining({ source: "file skill OrbOfStormsPlayer", answer: "off" }));
  });
  it("is partial when PoB does not equip an item, and names the item", async () => {
    expect((await run([{ slot: "Ring 1", item: "Good Ring", state: "used" }])).result.state).toBe("complete");
    const { result } = await run([{ slot: "Coin 1", item: "Good Coin", state: "lost" }, { slot: "Flask 1", item: "Good Flask", state: "not active" }]);
    expect(result).toMatchObject({ state: "partial", leftOut: [{ source: "file item Coin 1", effect: "Good Coin", answer: "missing" }] });
    expect(result.accepted).toContainEqual(expect.objectContaining({ effect: "Good Flask", answer: "off" }));
  });
  it("is not_evaluated when the skill of the file has a different level", async () => {
    expect((await run([], 9)).result).toMatchObject({ state: "not_evaluated", problem: "The file has gem level 9, and the input has 8." });
  });
});

describe("a .build file", () => {
  it("gives one entry for each other skill, and none for the selected skill", async () => {
    const group = (skillId: string) => ({ skillId, level: skillId === "SparkPlayer" ? 8 : 20, quality: 0, supports: 0 });
    const imported = { selected: { level: 8, supports: [] as string[] }, ascendancy: "None", items: [], unknownGems: ["NewSkill", "NewSupport", "NewSupport"], unknownPassives: [], disconnectedPassives: [], wrongAttributes: [], groups: ["SparkPlayer", "ArcPlayer", "OrbOfStormsPlayer"].map(group) };
    const [arc, orb] = ["ArcPlayer", "OrbOfStormsPlayer"].map((skillId) => Object.entries(gems).find(([, { grants_skills }]) => grants_skills?.[0] === skillId)![0]);
    const file = { skills: [{ id: input.skill.id }, { id: arc }, { id: orb, additional_text: "Level 5" }, { id: "NewSkill" }] };
    const { result } = await createAdapter(set, { request: () => Promise.resolve(answer({ import: imported })) }).calculateBuildFile(input, JSON.stringify(file));
    expect(result.leftOut).toMatchObject([
      { source: `file skill ${arc}`, answer: "not known" },
      { source: `file skill ${orb}`, effect: "Level 5", answer: "missing" },
      { source: "file skill NewSkill", effect: "all of the skill", answer: "missing" },
      { source: "file gem NewSupport", effect: "all effects of the gem", answer: "missing" },
    ]);
    expect(result.leftOut).toHaveLength(4);
    // The format permits a plain ID in place of an object.
    const plain = await createAdapter(set, { request: () => Promise.resolve(answer({ import: imported })) }).calculateBuildFile(input, JSON.stringify({ skills: [input.skill.id, arc, "NewSkill"] }));
    expect(plain.result.leftOut.map(({ source }) => source)).toEqual([`file skill ${arc}`, "file skill NewSkill", "file gem NewSupport"]);
    // The file has no text with the level, so PoB uses its own level.
    const other = { ...imported, unknownGems: [], selected: { level: 20, supports: [] }, groups: [{ ...group("SparkPlayer"), level: 20 }] };
    const level = await createAdapter(set, { request: () => Promise.resolve(answer({ import: other })) }).calculateBuildFile(input, JSON.stringify({ skills: [{ id: input.skill.id }] }));
    expect(level.result.leftOut).toMatchObject([{ effect: "Level 8", answer: "missing", reason: expect.stringContaining("It uses level 20") }]);
  });
});

describe("the comparison of passive nodes", () => {
  const compare = (change: Record<string, unknown>) => {
    const asked: unknown[] = [];
    const adapter = createAdapter(set, { request: (method, own) => { asked.push(method, (own as { nodeIds: number[] }).nodeIds); return Promise.resolve(answer(change)); } });
    return adapter.comparePassives(input, [7]).then((result) => ({ result, asked }));
  };
  it("gives the values before and with each node, and the lines that PoB does not read", async () => {
    const nodes = [{ id: 7, name: "One", unread: ["A line"], values: { averageHit: 30, resistances: [], maximumHit: [] } }, { id: 8, name: "Two", unread: {}, values: { averageHit: 25, resistances: [], maximumHit: [] } }];
    const { result, asked } = await compare({ nodes });
    expect(asked).toEqual(["comparePassives", [7]]);
    expect(result).toMatchObject({ before: { averageHit: 25 }, nodes: [{ id: 7, name: "One", unread: ["A line"], values: { averageHit: 30, critChance: null } }, { id: 8, unread: [], values: { averageHit: 25 } }] });
  });

  it("gives an error for a skill that PoB does not calculate, and for a different setup", async () => {
    await expect(compare({ nodes: [], disabled: "no weapon" })).rejects.toThrow("PoB does not calculate the skill: no weapon.");
    await expect(compare({ nodes: [], class: "Monk" })).rejects.toThrow("PoB uses the class Monk");
  });
});

describe("unknown IDs", () => {
  const refuses = async (own: SetupInput, text: string): Promise<void> => {
    let requests = 0;
    const adapter = createAdapter(set, { request: () => { requests += 1; return Promise.resolve(answer()); } });
    await expect(adapter.calculate(own)).rejects.toThrow(text);
    expect(requests).toBe(0);
  };
  it("give an error with the ID and no number", async () => {
    await refuses({ ...input, skill: { ...input.skill, supports: ["Metadata/Items/Gems/SupportGemNothing"] } }, "Metadata/Items/Gems/SupportGemNothing");
    await refuses({ ...input, skill: { ...input.skill, id: "Spark" } }, "Unknown ID: Spark");
    await refuses({ ...input, skill: { ...input.skill, id: "toString" } }, "Unknown ID: toString");
    await refuses({ ...input, weapon: "Arced Blade" }, "Unknown ID: Arced Blade");
    await refuses({ ...input, skill: { ...input.skill, supports: [input.skill.id] } }, "is not a support");
  });
});
