// Tests of the skill effect links (D-090). The small cases use made-up entries of skills.json. The others use the real snapshot set.
import { beforeAll, describe, expect, it } from "vitest";
import { makeBlueprint } from "../blueprint/blueprint.js";
import { mapIntent } from "../intent/map.js";
import { parseBuildIntent } from "../intent/schema.js";
import { hiddenNameReason, NAME_DECISIONS, offeredEffects, tagsInName } from "../preview/effect-names.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { rankSkills } from "../rank/rank.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import type { ModifierObject } from "./modifier-schemas.js";
import { skillEffectsFromData, type EffectLine } from "./skill-effects.js";

type StatKind = ModifierObject["stats"][number]["kind"];
const stat = (statId: string, kind: StatKind, direction = "increase") => ({ statId, kind, direction });
const modifier = (name: string, stats: ReturnType<typeof stat>[], taken = false) =>
  ({ id: `modifier:${name.toLowerCase()}`, name, core: name.toLowerCase(), taken, stats }) as unknown as ModifierObject;
const modifiers = [
  modifier("Attack Speed", [stat("speed_inc", "INC"), stat("speed_more", "MORE")]),
  modifier("Fire Resistance", [stat("fire_res", "FLAT")]),
  modifier("Fire Damage taken", [stat("fire_taken", "INC")], true),
  modifier("Chance to Bleed", [stat("bleed", "CHANCE")]),
];

interface Level {
  text: Record<string, string>;
  values?: [string, number][];
}
const part = ({ text, values = [] }: Level) => ({ stats: values.map(([id, value]) => ({ id, value })), stat_text: text });
/** One stat set. The key "all" holds the texts with no gem level. */
const statSet = (levels: Record<string, Level>) => ({
  static: part(levels.all ?? { text: {} }),
  per_level: Object.fromEntries(Object.entries(levels).filter(([level]) => level !== "all").map(([level, value]) => [level, part(value)])),
});
const linksOf = (...sets: Record<string, Level>[]) =>
  skillEffectsFromData({ grant: { stat_sets: sets.map(statSet) } }, [{ id: "skill", grantedSkills: [{ id: "grant" }] } as never], { modifiers }).get("skill") ?? new Map<string, readonly EffectLine[]>();
const lines = (name: string, ...sets: Record<string, Level>[]) => linksOf(...sets).get(`modifier:${name.toLowerCase()}`);

describe("the lines of one skill", () => {
  it("links one line, with no gem level when the data has none", () => {
    expect([...linksOf({ all: { text: { speed_inc: "Aura grants [Speed|25% increased Attack Speed]" } } })]).toEqual([
      ["modifier:attack speed", [{ texts: [{ levels: [], text: "Aura grants 25% increased Attack Speed" }], helps: true }]],
    ]);
  });

  it("shows gem levels 1 and 20, and one text when they are equal", () => {
    const at = (value: number): Level => ({ text: { speed_inc: `${value}% increased Attack Speed` } });
    expect(lines("Attack Speed", { 1: at(5), 2: at(6), 20: at(9), 40: at(12) })![0]!.texts).toEqual([
      { levels: [1], text: "5% increased Attack Speed" },
      { levels: [20], text: "9% increased Attack Speed" },
    ]);
    expect(lines("Attack Speed", { 1: at(5), 20: at(5) })![0]!.texts).toEqual([{ levels: [1, 20], text: "5% increased Attack Speed" }]);
    // Neither level exists, so the lowest one shows.
    expect(lines("Attack Speed", { 7: at(5), 9: at(6) })![0]!.texts).toEqual([{ levels: [7], text: "5% increased Attack Speed" }]);
  });

  it("keeps two lines and both directions in one skill, and shows an equal line one time", () => {
    const more: Record<string, Level> = { all: { text: { speed_more: "35% more Attack Speed" } } };
    const less: Record<string, Level> = { all: { text: { speed_more: "55% less Attack Speed" } } };
    expect(lines("Attack Speed", more, less, more)!.map(({ helps, texts }) => [texts[0]!.text, helps])).toEqual([
      ["35% more Attack Speed", true],
      ["55% less Attack Speed", false],
    ]);
  });

  it("counts a flat negative value and a taken effect in both directions", () => {
    expect(lines("Fire Resistance", { all: { text: { fire_res: "Curse inflicts -23% to Fire Resistance" } } })![0]!.helps).toBe(true);
    for (const text of ["10% increased Fire Damage taken", "10% reduced Fire Damage taken"])
      expect(lines("Fire Damage taken", { all: { text: { fire_taken: text } } })![0]!.helps, text).toBe(true);
  });

  it("gives no link for a value with no text, an empty text or a stat with no modifier", () => {
    expect(linksOf({ all: { text: {}, values: [["speed_inc", -30]] } }).size).toBe(0);
    expect(linksOf({ all: { text: { speed_inc: " " } } }).size).toBe(0);
    expect(linksOf({ all: { text: { other_stat: "25% increased Attack Speed" } } }).size).toBe(0);
  });

  it("uses gem level 20 when the direction changes with the gem level", () => {
    const less: Level = { text: { speed_more: "5% less Attack Speed" } };
    const more: Level = { text: { speed_more: "5% more Attack Speed" } };
    expect(lines("Attack Speed", { 1: less, 20: more, 40: less })![0]).toMatchObject({ helps: true, texts: [{ levels: [1] }, { levels: [20] }] });
    expect(lines("Attack Speed", { 1: more, 20: less, 40: more })![0]!.helps).toBe(false);
    // Without level 20, the highest level counts.
    expect(lines("Attack Speed", { 1: less, 10: more })![0]!.helps).toBe(true);
  });

  it("uses the sign of the value for a text with no direction, and gives no points when it is unknown", () => {
    const bleed = (text: string, value?: number) => lines("Chance to Bleed", { all: { text: { bleed: text }, values: value === undefined ? [] : [["bleed", value]] } })![0]!.helps;
    expect(bleed("Inflicts Bleeding", 100)).toBe(true);
    expect(bleed("Cannot inflict Bleeding", -100)).toBe(false);
    expect(bleed("Inflicts Bleeding")).toBe(false);
  });

  it("uses the direction of its own effect when a text has two effects in different directions", () => {
    // The value has the opposite sign, so the test fails when the fallback to the value decides.
    const speed = (text: string, value: number) => lines("Attack Speed", { all: { text: { speed_more: text }, values: [["speed_more", value]] } })![0]!.helps;
    expect(speed("20% less Movement Speed while moving, 30% more Attack Speed", -30)).toBe(true);
    expect(speed("20% more Movement Speed while moving, 30% less Attack Speed", 30)).toBe(false);
  });

  it("keeps the line breaks of the game, without the spaces around them", () => {
    const text = "Fires 2 additional [Projectile|Projectiles] \n 25% increased Attack Speed\n";
    expect(lines("Attack Speed", { all: { text: { speed_inc: text } } })![0]!.texts).toEqual([{ levels: [], text: "Fires 2 additional Projectiles\n25% increased Attack Speed" }]);
  });

  it("refuses a line with stats of two modifiers", () => {
    expect(() => linksOf({ all: { text: { "speed_inc\nfire_res": "Two effects" } } })).toThrow(/two modifiers/);
  });
});

describe("the links with the real snapshot set", () => {
  const load = () => loadToolData({ allowUnverified: true });
  let tool: ReturnType<typeof load>;
  /** The effects that the search offers. The mapper resolves each of them to its modifier. */
  let offered: ModifierObject[];
  beforeAll(() => {
    tool = load();
    const menu = tool.objects.skills.filter((skill) => tool.offered.refusal(skill) === null).map(({ id }) => id);
    const names = offeredEffects(tool.modifiers.modifiers, tool.objects, tool.rules.skillEffects, menu);
    const mapped = mapNames(names.map(({ name }) => name));
    offered = names.filter((_, index) => mapped[index]!.rule === "modifier");
  }, 120_000);

  const free = { mode: "engine_select", requestedName: null };
  const intentOf = (wishes: readonly (readonly [string, string])[]) => {
    const parsed = parseBuildIntent({
      schemaVersion: "2b.1",
      acquisitionMode: "ssf",
      character: { class: free, ascendancy: free },
      weapon: free,
      unarmed: { mode: "engine_select" },
      target: { mainSkill: free },
      inspirationSkills: [],
      hardRequirements: [],
      exclusions: [],
      preferences: wishes.map(([mechanic, weight]) => ({ mechanic, weight })),
      playstyle: { manualCombatActionLimit: null, preferSimpleRotation: false, clearFocus: "low", bossFocus: "low", defensivePreference: "balanced" },
      campaign: { scope: "start_to_endgame", generateMilestones: true, allowTemporaryBridgeSetup: true },
      playerDescription: "",
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    return parsed.intent;
  };
  const mapNames = (names: readonly string[]) => mapIntent(intentOf(names.map((name) => [name, "low"])), tool.objects, undefined, tool.modifiers).preferences.mechanics;
  const ranking = (wishes: readonly (readonly [string, string])[]) => {
    const intent = intentOf(wishes);
    const blueprint = makeBlueprint(intent, mapIntent(intent, tool.objects, undefined, tool.modifiers), tool.objects, tool.rules);
    return rankSkills(blueprint, tool.objects, { ...tool.rules, top: 10_000 });
  };
  const scores = (wishes: readonly (readonly [string, string])[]) => new Map(ranking(wishes).rows.map((row) => [row.id, row.score!]));
  const matching = (name: string) => ranking([[name, "high"]]).rows.filter((row) => row.matches.length > 0);

  it("agrees with a simple second count for all names", () => {
    // This count does not use the link code: each text key of skills.json, and the modifier list.
    const raw = readSnapshotJson(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }), "repoe-poe2", "data/skills.json") as Record<string, { stat_sets?: { static?: { stat_text?: Record<string, string> }; per_level?: Record<string, { stat_text?: Record<string, string> }> }[] }>;
    const nameOf = new Map<string, string>();
    for (const { id, stats } of tool.modifiers.modifiers) for (const { statId } of stats) nameOf.set(statId, id);
    const expected = new Set<string>();
    for (const skill of tool.objects.skills)
      for (const grant of skill.grantedSkills)
        for (const set of raw[grant.id]?.stat_sets ?? [])
          for (const { stat_text = {} } of [set.static ?? {}, ...Object.values(set.per_level ?? {})])
            for (const [key, text] of Object.entries(stat_text))
              for (const id of key.split("\n")) if (text.trim() !== "" && nameOf.has(id)) expected.add(`${skill.id} | ${nameOf.get(id)}`);
    const found = [...tool.rules.skillEffects].flatMap(([id, effects]) => [...effects.keys()].map((name) => `${id} | ${name}`));
    expect(found.length).toBeGreaterThan(500);
    expect(found.sort()).toEqual([...expected].sort());
    expect(new Set(found.map((pair) => pair.split(" | ")[1])).size).toBe(161);
  });

  it("matches Fire Resistance only with Flammability and Purity of Fire, with the text and the gem level", () => {
    expect(matching("Fire Resistance").map(({ name, score, matches }) => [name, score, matches[0]!.evidence, matches[0]!.lines])).toEqual([
      ["Flammability", 4, "effect", [{ helps: true, texts: [{ levels: [1], text: "Curse inflicts -23% to Fire Resistance" }, { levels: [20], text: "Curse inflicts -29% to Fire Resistance" }] }]],
      ["Purity of Fire", 4, "effect", [{ helps: true, texts: [{ levels: [1], text: expect.stringContaining("+22%") }, { levels: [20], text: expect.stringContaining("+41%") }] }]],
    ]);
  });

  it("matches Attack Speed with 7 skills, and counts the two lines of Shred one time", () => {
    const rows = matching("Attack Speed");
    expect(rows.map(({ name }) => name)).toEqual(["Blade of Night", "Charged Slash", "Earthrend", "Forge Hammer", "Perforate", "Shred", "War Banner"]);
    const shred = rows.find(({ name }) => name === "Shred")!;
    expect(shred.score).toBe(4);
    expect(shred.matches[0]!.lines!.map(({ helps }) => helps).sort()).toEqual([false, true]);
  });

  it("gives no text with link marks", () => {
    const texts = [...tool.rules.skillEffects.values()].flatMap((effects) => [...effects.values()].flat().flatMap((line) => line.texts.map(({ text }) => text)));
    expect(texts.length).toBeGreaterThan(500);
    expect(texts.filter((text) => /[[\]|]/.test(text))).toEqual([]);
  });

  it("offers 71 effects, and hides each reviewed name for a reason", () => {
    expect(offered).toHaveLength(71);
    const names = offered.map(({ name }) => name);
    for (const name of ["Fire Resistance", "Attack Speed", "Trap Limit"]) expect(names).toContain(name);
    for (const { name, reason } of NAME_DECISIONS) {
      // The list has only names that skills change and that decision 5 permits, so each entry has an effect.
      const found = tool.modifiers.modifiers.filter((item) => item.name === name);
      expect(found.map((item) => hiddenNameReason(item, tool.objects)), name).toEqual([reason]);
      expect(names).not.toContain(name);
      expect(matching(name).length, name).toBeGreaterThan(0);
    }
  });

  it("finds only full words of a tag in a name", () => {
    const tags = (name: string) => tagsInName(name, tool.objects).map(({ display }) => display);
    expect(tags("Grenade Damage")).toEqual(["Grenade"]);
    expect(tags("Grenades")).toEqual([]);
  });

  it("gives the same scores in each order, and the sum of the single scores", () => {
    const tags = ["Attack", "Fire", "Projectile", "Minion", "Curse", "Bleeding"];
    const names = [...offered.map(({ name }) => name), ...tags];
    const single = new Map(names.map((name) => [name, scores([[name, "low"]])]));
    const points = { low: 1, medium: 2, high: 4 };
    const levels = Object.keys(points) as (keyof typeof points)[];
    const sum = (wishes: readonly (readonly [string, keyof typeof points])[]) =>
      new Map([...single.get("Attack")!.keys()].map((id) => [id, wishes.reduce((total, [name, level]) => total + single.get(name)!.get(id)! * points[level], 0)]));
    const sorted = (map: Map<string, number>) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));
    // All names at the same time cover each pair: two names that count one time would lower a sum.
    const all = names.map((name) => [name, "high"] as const);
    expect(sorted(scores(all))).toEqual(sorted(sum(all)));
    expect(sorted(scores([...all].reverse()))).toEqual(sorted(sum(all)));
    let seed = 7;
    const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
    for (let run = 0; run < 40; run++) {
      const wishes = names
        .map((name) => ({ name, place: random(1_000_000) }))
        .sort((a, b) => a.place - b.place)
        .slice(0, 2 + random(7))
        .map(({ name }) => [name, levels[random(3)]!] as const);
      const expected = sorted(sum(wishes));
      expect(sorted(scores(wishes)), JSON.stringify(wishes)).toEqual(expected);
      expect(sorted(scores([...wishes].reverse())), JSON.stringify(wishes)).toEqual(expected);
    }
  }, 120_000);

  it("counts two names of one effect one time, with the highest level", () => {
    // The name lookup ignores the second space, but the intent schema sees two names.
    for (const wishes of [[["Attack Speed", "low"], ["Attack  Speed", "high"]], [["Attack  Speed", "high"], ["Attack Speed", "low"]]] as [string, string][][]) {
      const result = ranking(wishes);
      expect(result.preferences.map(({ used }) => used)).toEqual(wishes.map(([, level]) => level === "high"));
      expect(result.rows[0]!.score).toBe(4);
    }
  });

  it("says why an effect gives no points", () => {
    const reason = (name: string) => ranking([[name, "high"]]).preferences[0];
    expect(reason("Grenade Damage")).toMatchObject({ used: false, reason: "The tool found no skill that changes Grenade Damage." });
    expect(reason("Minion Movement Speed")).toMatchObject({ used: false, reason: "The skills that the tool found only make Minion Movement Speed worse." });
  });

  it("does not check an effect without the links", () => {
    const intent = intentOf([["Attack Speed", "high"]]);
    const mapped = mapIntent(intent, tool.objects, undefined, tool.modifiers);
    expect(() => makeBlueprint(intent, mapped, tool.objects, { ...tool.rules, skillEffects: undefined })).toThrow(/no skill effect links/);
  });
});
