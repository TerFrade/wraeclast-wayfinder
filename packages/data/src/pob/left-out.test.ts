import { describe, expect, it } from "vitest";
import { REVIEWED_SUPPORTS, SAMPLES } from "../guide/samples.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import type { SetupValues } from "./format.js";
import { checkSupport, compareChange, compareDamage, compareHit, expectedCost, noFindings, REVIEWED_LIST } from "./left-out.js";
import { REVIEWED_SKILL_TEXTS, REVIEWED_STATS, REVIEWED_SUPPORT_LINES } from "./reviewed.js";

const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });

const values = (change: Partial<SetupValues> = {}): SetupValues => ({
  hit: { physical: { min: 10, max: 20 } },
  averageHit: 15,
  critChance: 5,
  hitChance: 95,
  speed: 1,
  usesPerSecond: 1,
  hitDps: 15,
  damageOverTimeDps: 0,
  igniteDps: null,
  allDps: 15,
  manaCost: 10,
  manaCostPerSecond: 10,
  cooldown: null,
  duration: 5,
  primaryArea: { metres: 2, meaning: null },
  secondaryArea: null,
  projectiles: null,
  life: 100,
  mana: 50,
  manaRegen: 2,
  energyShield: 0,
  resistances: {},
  resistancesBeforeCap: {},
  maximumHit: {},
  ...change,
});

describe("compareChange", () => {
  it("accepts the change of the text and refuses no change", () => {
    expect(compareChange({ times: [["speed", 1.15]] }, values(), values({ speed: 1.15 }))).toBeNull();
    expect(compareChange({ times: [["speed", 1.15]] }, values(), values())).toContain("speed must change from 1 to about 1.150");
    expect(compareChange({ equals: ["cooldown", 10] }, values(), values())).toContain("no value");
    expect(compareChange({ higher: "hitDps" }, values(), values())).toContain("must become higher");
  });
  it("uses the cost each second for a channelled skill", () => {
    const change = { times: [["manaCost", 1.3]] } as const;
    expect(compareChange(change, values({ manaCost: 0 }), values({ manaCost: 0, manaCostPerSecond: 13 }))).toBeNull();
    expect(compareChange(change, values({ manaCost: 0, manaCostPerSecond: 100 }), values({ manaCost: 0, manaCostPerSecond: 100 }))).not.toBeNull();
  });
  it("says that a value does not exist", () => {
    expect(compareChange({ areaLength: 1.2 }, values({ primaryArea: null }), values({ primaryArea: null }))).toBe("PoB gives no value for the area");
  });
  it("compares each value of a line and each length of the area", () => {
    const surge = { times: [["speed", 1.15], ["manaRegen", 1.2]] } as const;
    expect(compareChange(surge, values(), values({ speed: 1.15, manaRegen: 2.4 }))).toBeNull();
    expect(compareChange(surge, values(), values({ speed: 1.15 }))).toContain("manaRegen must change from 2 to about 2.400");
    const lengths = (metres: number) => values({ secondaryArea: { metres, meaning: "Orb radius" } });
    expect(compareChange({ areaLength: 1 }, lengths(3.6), lengths(5))).toContain("secondaryArea must change");
  });
  it("finds a missing cost multiplier when the exact cost shows it", () => {
    const missing = values({ manaCost: 10 });
    expect(compareChange({ times: [["manaCost", 1.1]] }, values(), missing)).toBeNull();
    expect(compareChange({ times: [["manaCost", 1.1]] }, values(), missing, 11)).toBe("manaCost must be 11, and PoB gives 10");
  });
});

describe("expectedCost", () => {
  it("rounds in the order of PoB", () => {
    const lessCost = REVIEWED_SUPPORTS.find(({ costs, gains, howItWorks }) => [...gains, ...costs, ...howItWorks].includes("Supported Skills have 30% less Cost"))!.supportId;
    expect(expectedCost(8, [{ id: "x", costMultiplier: 110 }], REVIEWED_LIST)).toBe(8);
    expect(expectedCost(20, [{ id: "x", costMultiplier: 115 }], REVIEWED_LIST)).toBe(23);
    // 9 x 0.7 = 6.3, and a lower cost is rounded up.
    expect(expectedCost(9, [{ id: lessCost, costMultiplier: 100 }], REVIEWED_LIST)).toBe(7);
  });
});

describe("compareDamage", () => {
  const wall = (dot: number, ignite: number, fire: number) => values({ hit: { fire: { min: fire, max: fire } }, damageOverTimeDps: dot, igniteDps: ignite });
  const hits = [{ hit: [["fire"], 0.6] }] as const;
  const all = [{ damage: [["physical", "lightning", "cold", "fire", "chaos"], 0.6] }] as const;
  it("lets a text about Hits change the Ignite, and not the damage over time", () => {
    expect(compareDamage(hits, wall(5, 4, 20), wall(5, 2, 12))).toBeNull();
    expect(compareDamage(hits, wall(5, 4, 20), wall(3, 2, 12))).toEqual({ answer: "missing", text: "damageOverTimeDps must stay 5, and PoB gives 3" });
    expect(compareDamage(hits, wall(5, 4, 20), wall(5, 4, 12))?.text).toContain("igniteDps must become lower than 4");
  });
  it("needs the change of the damage over time for a text about all damage", () => {
    expect(compareDamage(all, wall(5, 4, 20), wall(3, 2, 12))).toBeNull();
    expect(compareDamage(all, wall(5, 4, 20), wall(5, 2, 12))?.text).toContain("damageOverTimeDps must change from 5 to about 3");
  });
  it("finds a change with no text", () => {
    expect(compareDamage([], wall(5, 4, 20), wall(4, 4, 20))?.text).toContain("damageOverTimeDps must stay 5");
    expect(compareDamage([], wall(5, 4, 20), wall(5, 5, 20))?.text).toContain("igniteDps must stay 4");
  });
  it('says "not known" for an Ignite and a damage over time that it cannot compare', () => {
    const faster = { ...wall(5, 5, 20), usesPerSecond: 2 };
    expect(compareDamage([], wall(5, 4, 20), faster)).toMatchObject({ answer: "not known", text: expect.stringContaining("igniteDps changes from 4 to 5") });
    const gain = [{ gain: ["fire", 25] }] as const;
    expect(compareDamage(gain, wall(0, 4, 20), wall(0, 5, 25))).toMatchObject({ answer: "not known", text: expect.stringContaining("igniteDps") });
    expect(compareDamage(gain, wall(5, 0, 20), wall(5, 0, 25))).toMatchObject({ answer: "not known", text: expect.stringContaining("the damage over time") });
    // A wrong value stays "missing", also together with a value that is not known.
    expect(compareDamage([], wall(5, 4, 20), { ...faster, damageOverTimeDps: 4 })).toMatchObject({ answer: "missing" });
  });
  it("gives an entry for the Ignite of a support that changes only the speed", async () => {
    const supportId = REVIEWED_SUPPORTS.find(({ name }) => name === "Rapid Casting I")!.supportId;
    const findings = noFindings();
    const after = { ...wall(0, 5, 20), speed: 1.15, usesPerSecond: 1.15 };
    await checkSupport(findings, { supportId, costMultiplier: 100, cost: 10, before: wall(0, 4, 20), after, withSetting: () => Promise.resolve(after) }, REVIEWED_LIST);
    expect(findings.leftOut).toMatchObject([{ source: supportId, effect: "damage", answer: "not known" }]);
  });
});

describe("compareHit", () => {
  it("adds the gained damage first and then multiplies", () => {
    const changes = [{ gain: ["fire", 25] }, { hit: [["physical", "fire"], 1.4] }] as const;
    expect(compareHit(changes, values(), values({ hit: { physical: { min: 14, max: 28 }, fire: { min: 4, max: 7 } } }))).toBeNull();
    expect(compareHit(changes, values(), values({ hit: { physical: { min: 14, max: 28 } } }))).toContain("fire hit");
  });
  it("finds a change that no text explains", () => {
    expect(compareHit([], values(), values({ hit: { physical: { min: 10, max: 30 } } }))).toContain("max physical hit must be about 20.0");
  });
});

describe("checkSupport", () => {
  const execute = REVIEWED_SUPPORTS.find(({ name }) => name === "Execute I")!.supportId;
  const run = async (withSetting: SetupValues, list = REVIEWED_LIST) => {
    const findings = noFindings();
    await checkSupport(findings, { supportId: execute, costMultiplier: 110, cost: 11, before: values(), after: values({ manaCost: 11 }), withSetting: () => Promise.resolve(withSetting) }, list);
    return findings;
  };
  it("accepts a condition only if its setting changes the value", async () => {
    const works = await run(values({ hit: { physical: { min: 14, max: 28 } } }));
    expect(works.leftOut).toEqual([]);
    expect(works.accepted).toMatchObject([{ answer: "off", check: 3 }]);
    expect((await run(values())).leftOut).toMatchObject([{ answer: "missing", check: 3 }]);
  });
  it("counts a line with no rule and a support with no reviewed text as missing", async () => {
    expect((await run(values(), { ...REVIEWED_LIST, supportLines: {} })).leftOut).toHaveLength(1);
    const findings = noFindings();
    await checkSupport(findings, { supportId: "x", costMultiplier: 100, cost: 10, before: values(), after: values(), withSetting: () => Promise.resolve(values()) }, REVIEWED_LIST);
    expect(findings.leftOut).toMatchObject([{ source: "x", answer: "missing" }]);
  });
});

describe("the lines with two effects", () => {
  const supportId = (name: string) => REVIEWED_SUPPORTS.find((support) => support.name === name)!.supportId;
  const check = async (name: string, after: SetupValues, changed = after) => {
    const findings = noFindings();
    await checkSupport(findings, { supportId: supportId(name), costMultiplier: 100, cost: 10, before: values(), after, withSetting: () => Promise.resolve(changed) }, REVIEWED_LIST);
    return findings;
  };
  it("names the longer use of a Repeat, also when the damage is higher", async () => {
    const { leftOut } = await check("Unleash", values({ hitDps: 18 }));
    expect(leftOut).toMatchObject([{ answer: "missing", effect: "Supported Skills Repeat 1 time per Seal broken" }]);
    expect(leftOut[0]!.reason).toContain("5% longer");
  });
  it("needs the Mana Regeneration Rate of Arcane Surge", async () => {
    expect((await check("Arcane Surge", values(), values({ speed: 1.15 }))).leftOut[0]?.reason).toContain("manaRegen");
    expect((await check("Arcane Surge", values(), values({ speed: 1.15, manaRegen: 2.4 }))).leftOut).toEqual([]);
  });
});

describe("the reviewed list", () => {
  it("has a rule for each text line of the reviewed supports, and no other rule", () => {
    const lines = REVIEWED_SUPPORTS.flatMap(({ gains, costs, howItWorks }) => [...gains, ...costs, ...howItWorks]);
    expect(Object.keys(REVIEWED_SUPPORT_LINES).sort()).toEqual([...new Set(lines)].sort());
  });

  it("quotes the pinned text of each skill of the trial", () => {
    const gems = readSnapshotJson(set, "repoe-poe2", "data/skill_gems.json") as Record<string, { grants_skills: string[] }>;
    const skills = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, { active_skill: { description: string } }>;
    for (const { acts } of SAMPLES) for (const act of acts) for (const { id } of act.skills) expect(REVIEWED_SKILL_TEXTS).toHaveProperty(gems[id]!.grants_skills[0]!);
    for (const [skillId, entries] of Object.entries(REVIEWED_SKILL_TEXTS)) {
      const text = skills[skillId]!.active_skill.description.replaceAll(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1");
      for (const { quote } of entries) expect(text).toContain(quote);
    }
  });

  it('says "not known" for each stat that has only a name, and says "no text" only when the pinned data has no text', () => {
    const files = set.sources.find(({ sourceId }) => sourceId === "repoe-poe2")!.manifest.files.map(({ path }) => path);
    const withText = new Set(
      files
        .filter((path) => path.startsWith("data/stat_translations/") && path.endsWith(".json"))
        .flatMap((path) => Object.values(readSnapshotJson(set, "repoe-poe2", path) as Record<string, { ids?: string[] }>).flatMap(({ ids }) => ids ?? [])),
    );
    expect(withText.size).toBeGreaterThan(1000);
    const nameOnly = Object.entries(REVIEWED_STATS).flatMap(([stat, { basis }]) => (basis === "name only" ? [stat] : []));
    expect(nameOnly.length).toBeGreaterThan(0);
    expect(nameOnly.filter((stat) => withText.has(stat))).toEqual([]);
    expect(nameOnly.filter((stat) => REVIEWED_STATS[stat]!.answer !== "not known")).toEqual([]);
  });
});
