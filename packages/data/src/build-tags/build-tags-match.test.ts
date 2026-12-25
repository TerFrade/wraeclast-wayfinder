import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { makeBlueprint, serializeBlueprint, type Blueprint } from "../blueprint/blueprint.js";
import { makeFilters } from "../blueprint/filters.js";
import { canBeRule } from "../blueprint/rules.js";
import { ruleProblems, skillRules } from "../blueprint/skill-rules.js";
import { mapIntent } from "../intent/map.js";
import { parseBuildIntent } from "../intent/schema.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { formatRanking, rankSkills, type Ranking } from "../rank/rank.js";
import { searchWordsOf, TOPIC_WORDS } from "./search-words.js";
import { formatRecord, formatTag, loadBuildTagData, main, type BuildTagData } from "./build-tags-cli.js";

type ToolData = ReturnType<typeof loadToolData>;
let data: ToolData;
beforeAll(() => {
  data = loadToolData({ allowUnverified: true });
}, 60_000);

const free = { mode: "engine_select", requestedName: null };
const mustUse = (requestedName: string) => ({ mode: "must_use", requestedName });
const rule = (requestedMechanic: string) => ({ requestedMechanic, scope: ["skills"], semanticMatchRequired: true });
const base = { ...JSON.parse(readFileSync(new URL("../rank/fixtures/bleeding.json", import.meta.url), "utf8")), schemaVersion: "3b.1", weapon: free, target: { mainSkill: free }, inspirationSkills: [], hardRequirements: [], exclusions: [], preferences: [] };
const prefer = (weight: string, ...names: string[]) => names.map((mechanic) => ({ mechanic, weight }));

/** late changes the intent after the check of the format. The check refuses one name in two places, but two words can name one thing. */
function run(change: object, late: object = {}): { bp: Blueprint; ranking: Ranking; mapped: ReturnType<typeof mapIntent> } {
  const parsed = parseBuildIntent({ ...base, ...change });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const intent = { ...parsed.intent, ...late };
  const mapped = mapIntent(intent, data.objects, undefined, data.modifiers);
  const bp = makeBlueprint(intent, mapped, data.objects, data.rules);
  return { bp, mapped, ranking: rankSkills(bp, data.objects, { ...data.rules, top: 10_000 }) };
}
const answer = (id: string, tag: string) => (data.rules.buildTags.get(id) as ReadonlyMap<string, { answer: string }> | undefined)?.get(tag)?.answer;
/** The place of each name in the list. A shared place counts as its last place. */
const places = ({ rows }: Ranking, names: string[]): number[] => names.map((name) => Math.min(...rows.filter((row) => row.name === name).map((row) => rows.filter(({ score }) => score! >= row.score!).length)));
const input = (weapon: string, main: string | null, preferences: object[]) => ({ weapon: mustUse(weapon), target: { mainSkill: main === null ? free : mustUse(main) }, preferences });

describe("a build tag in a Build Intent", () => {
  it("resolves by its own rule and can be a rule", () => {
    const { mapped } = run({ preferences: prefer("high", "dash") });
    expect(mapped.preferences.mechanics[0]).toMatchObject({ status: "resolved", resolvedId: "build:dash", resolvedName: "Dash", rule: "build-tag" });
    expect(mapped.report.find(({ path }) => path === "preferences[0].mechanic")).toMatchObject({ resolvedType: "buildTag" });
    expect(canBeRule(mapped.preferences.mechanics[0]!, data.objects)).toBe(true);
  });

  it("gives 4, 2 or 1 points to exactly the skills that have it, with the source", () => {
    for (const [weight, points] of [["high", 4], ["medium", 2], ["low", 1]] as const) {
      const { rows, preferences } = run({ preferences: prefer(weight, "Dash") }).ranking;
      expect(preferences[0]).toMatchObject({ used: true, evidence: "build", points });
      for (const row of rows) expect(row.score, row.name).toBe(answer(row.id, "build:dash") === "yes" ? points : 0);
      expect(rows.find(({ name }) => name === "Ice Strike")!.matches[0]).toMatchObject({ evidence: "build", source: "data" });
      expect(rows.find(({ name }) => name === "Shroud")!.matches[0]).toMatchObject({ evidence: "build", source: "text" });
    }
    const text = formatRanking(run({ preferences: prefer("high", "Dash") }).ranking);
    expect(text).toContain("Dash +4 [from a value in the game data]");
    expect(text).toContain("Dash +4 [from the skill text *]");
  });

  it("counts one time when the player gives it two times", () => {
    const { ranking } = run({}, { preferences: [...prefer("low", "Dash"), ...prefer("high", "dash")] });
    expect(ranking.preferences.map(({ used }) => used)).toEqual([false, true]);
    expect(ranking.preferences[0]!.reason).toContain("names the same mechanic");
    expect(ranking.rows[0]!.score).toBe(4);
  });

  it("a search word names the known build tag, and counts one time with it", () => {
    const { mapped, ranking } = run({}, { preferences: [...prefer("low", "Blink"), ...prefer("high", "Teleport"), ...prefer("medium", "jump")] });
    expect(mapped.preferences.mechanics.map(({ resolvedId, resolvedName, rule: used }) => [resolvedId, resolvedName, used])).toEqual([
      ["build:teleport", "Teleport", "synonym"],
      ["build:teleport", "Teleport", "build-tag"],
      ["build:leap", "Leap", "synonym"],
    ]);
    expect(ranking.preferences.map(({ used }) => used)).toEqual([false, true, true]);
    // Blink is also a skill. A field for a skill gives the skill.
    expect(run(input("Quarterstaff", "Blink", [])).mapped.hard.mainSkill).not.toMatchObject({ resolvedId: "build:teleport" });
  });

  it("the words for the search name known names only, and a word with more than one name does not resolve", () => {
    for (const { names } of TOPIC_WORDS) expect(run({ preferences: prefer("high", ...names) }).mapped.preferences.mechanics.filter(({ status }) => status !== "resolved")).toEqual([]);
    expect(searchWordsOf("Teleport", "build:teleport")).toEqual(["blink", "movement", "mobility"]);
    expect(searchWordsOf("Leap", "build:leap")).toEqual(["jump", "movement", "mobility"]);
    expect(searchWordsOf("Explode", "build:explode")).toEqual([]);
    expect(searchWordsOf("Melee", null)).toEqual([]);
    expect(run({ preferences: prefer("high", "mobility") }).mapped.preferences.mechanics[0]!.status).toBe("unresolved");
  });

  it("'not known' gives no points, but a note", () => {
    const { rows } = run({ preferences: prefer("high", "Explode") }).ranking;
    const open = rows.filter(({ id }) => answer(id, "build:explode") === "not known");
    expect(open.length).toBeGreaterThan(0);
    for (const row of open) expect([row.score, row.warnings.includes("unsure: Explode")], row.name).toEqual([0, true]);
  });

  it("'Must' keeps only the skills that have it, and 'not known' does not pass", () => {
    const { bp, ranking } = run({ hardRequirements: [rule("Dash")] });
    expect(bp.hardRequirements.items[0]!.state).toBe("used");
    expect(new Set(ranking.rows.map(({ name }) => name)).size).toBe(32);
    expect(ranking.rows.every(({ id }) => answer(id, "build:dash") === "yes")).toBe(true);
    expect(ranking.requirements[0]).toMatchObject({ applied: true, reason: null });
    const explode = run({ hardRequirements: [rule("Explode")] }).ranking.rows;
    expect(explode.length).toBeGreaterThan(0);
    expect(explode.every(({ id }) => answer(id, "build:explode") === "yes")).toBe(true);
  });

  it("'Never use' removes the skills that have it, and 'not known' stays with one warning", () => {
    const teleport = run({ exclusions: [rule("Teleport")] });
    expect(teleport.bp.exclusions.items[0]!.state).toBe("used");
    expect(teleport.ranking.exclusions[0]).toMatchObject({ applied: true, evidence: "build" });
    expect(teleport.ranking.exclusions[0]!.removed).toBeGreaterThan(0);
    expect(teleport.ranking.rows.some(({ id }) => answer(id, "build:teleport") === "yes")).toBe(false);
    const { rows, exclusions } = run({ exclusions: [rule("Explode")] }).ranking;
    const open = rows.filter(({ id }) => answer(id, "build:explode") === "not known");
    expect(open.length).toBe(exclusions[0]!.keptWithWarning);
    for (const row of open) expect(row.warnings, row.name).toEqual(['WARNING: the data does not show for certain if the skill has excluded "Explode". The list keeps it. Check it.']);
    expect(rows.filter(({ warnings }) => warnings.length > 0)).toHaveLength(open.length);
  });

  it("shows a conflict with the locked main skill", () => {
    const main = { target: { mainSkill: mustUse("Ice Strike") } };
    expect(run({ ...main, exclusions: [rule("Dash")] }).ranking.locked!.warnings).toEqual(['CONFLICT: the skill has excluded "Dash". The list keeps your main skill. Change one of the two.']);
    expect(run({ ...main, hardRequirements: [rule("Teleport")] }).ranking.locked!.warnings).toEqual(['WARNING: the skill does not have the required "Teleport". The list keeps your main skill. Change one of the two.']);
    const skill = (name: string) => data.objects.skills.find(({ displayName }) => displayName === name)!;
    const problems = (name: string, change: object) => {
      const { mapped } = run(change);
      return ruleProblems({ skill: skill(name), label: name, role: "main" }, skillRules(mapped, data.objects), makeFilters(data.objects, data.rules), "").map(({ evidence, blocking }) => [evidence, blocking]);
    };
    expect(problems("Ice Strike", { exclusions: [rule("Dash")] })).toEqual([["build", true]]);
    // A reviewed text is not a value of the game data. The player sees the difference.
    expect(problems("Shroud", { exclusions: [rule("Dash")] })).toEqual([["text", true]]);
    expect(problems("Buried Blade", { exclusions: [rule("Frenzy Charge")] })).toEqual([["build", true]]);
    expect(problems("Ice Strike", { hardRequirements: [rule("Dash")] })).toEqual([]);
    expect(problems("Ice Strike", { hardRequirements: [rule("Teleport")] })).toEqual([["none", false]]);
    expect(problems("Glacial Bolt", { exclusions: [rule("Explode")] })).toEqual([["unsure", false]]);
    expect(problems("Glacial Bolt", { hardRequirements: [rule("Explode")] })).toEqual([["unsure", false]]);
  });

  it("reports a name that is preferred or required and also excluded", () => {
    const { mapped, ranking } = run({ exclusions: [rule("dash")] }, { preferences: prefer("high", "Dash") });
    expect(mapped.report.find(({ status }) => status === "conflict")).toMatchObject({ resolvedType: "buildTag", reason: expect.stringContaining('the build tag "build:dash"') });
    expect(ranking.preferences[0]).toMatchObject({ used: false, reason: 'The Build Intent also excludes "Dash".' });
  });

  it("does not give an empty result when the data has no build tags", () => {
    const { buildTags: _none, ...rules } = data.rules;
    const parsed = parseBuildIntent({ ...base, preferences: prefer("high", "Dash") });
    if (!parsed.ok) throw new Error("not valid");
    expect(() => makeBlueprint(parsed.intent, mapIntent(parsed.intent, data.objects), data.objects, rules)).toThrow("no build tags");
  });

  it("keeps the rule for a keyword without a tag", () => {
    expect(run({ hardRequirements: [rule("Shade")] }).bp.hardRequirements.items[0]).toMatchObject({ state: "not used yet" });
  });

  it("keeps the form of the target in the blueprint JSON", () => {
    const json = JSON.parse(serializeBlueprint(run({ exclusions: [rule("Teleport")] }).bp)) as Blueprint;
    expect(json.exclusions.items[0]).toMatchObject({ resolvedId: "build:teleport", rule: "build-tag", target: { keywordId: null, tagIds: [] } });
  });
});

describe("build ideas (acceptance checks 8 to 10)", () => {
  it("Unarmed with Dash and Strike puts four palm and strike skills in the first ten", () => {
    const { ranking } = run(input("Unarmed", null, prefer("high", "Dash", "Cold", "Ice", "Attack", "Attack Speed", "Strike", "Movement", "Travel")));
    for (const place of places(ranking, ["Ice Strike", "Shattering Palm", "Killing Palm", "Staggering Palm"])) expect(place).toBeLessThanOrEqual(10);
  });

  it("Shade and Ambushing keep the four Shadow skills in the first ten", () => {
    const { ranking } = run(input("Dagger", "Shadow Assault", [...prefer("high", "Shade", "Ambushing"), ...prefer("low", "Attack", "Melee", "Strike", "Attack Speed", "Evasion", "Physical")]));
    for (const place of places(ranking, ["Blade of Night", "Bloodstalker", "Duplicity", "Shroud"])) expect(place).toBeLessThanOrEqual(10);
  });

  it("two different ideas for one main skill give two different lists", () => {
    const first = (...names: string[]) => run({ target: { mainSkill: mustUse("Shadow Assault") }, preferences: prefer("high", ...names) }).ranking.rows.slice(0, 10).map(({ id }) => id);
    const other = first("Dash", "Faster than your weapon");
    expect(first("Shade", "Stealth").filter((id) => other.includes(id)).length).toBeLessThanOrEqual(2);
  });
});

describe("pnpm build-tags", () => {
  let names: BuildTagData;
  beforeAll(() => {
    names = loadBuildTagData({ allowUnverified: true });
  }, 60_000);

  it("shows the names of a support with their sources", () => {
    const support = names.supports().find(({ displayName }) => displayName === "Rapid Attacks I")!;
    const text = formatRecord(support, "Support");
    expect(text).toContain("  What makes you stronger\n    Attack Speed: stat text: Supported Skills have 15% increased Attack Speed\n");
    expect(text).toContain("    Attack: tag: attack\n");
    expect(text).toContain("does not know if the support gives a thing or needs it");
  });

  it("shows the names of a skill in their groups, with the source of each one", () => {
    const text = formatRecord(names.skills().find(({ displayName }) => displayName === "Shadow Assault")!, "Skill");
    expect(text).toContain("  How you move\n    Dash: hidden stat: base_melee_dash_range 68\n");
    expect(text).toContain("    Ambushing: keyword: Ambushing in the description\n");
    expect(text).toContain("    Shade: keyword:");
  });

  it("gives a support no name that moves the player", () => {
    const wrong = names.supports().flatMap(({ displayName, names: list }) => list.filter(({ name }) => ["Dash", "Teleport", "Leap", "Explode", "Cooldown"].includes(name)).map(({ name }) => `${displayName}: ${name}`));
    expect(wrong).toEqual([]);
  });

  it("lists the records that have a name", () => {
    const text = formatTag("power charge", names)!;
    expect(text).toMatch(/^Power Charge\. Group: Special mechanics\./);
    expect(text).toContain("Falling Thunder [");
    expect(formatTag("no such name", names)).toBeNull();
  });

  it("refuses unknown and incomplete options", () => {
    for (const argv of [["--bad"], ["--skill"], ["--tag", "--skill"], [], ["--skill", "Spark", "--tag", "Dash"]]) expect(main(argv), argv.join(" ")).toBe(1);
  });
});
