import { beforeAll, describe, expect, it } from "vitest";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { readSkillEntries } from "../mechanics/load.js";
import { isDeveloper } from "../blueprint/rules.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile, type LoadedSnapshotSet } from "../set.js";
import { BUILD_TAGS, buildTagName, buildTagOfName, isBuildTagId, type BuildTagId } from "./definitions.js";
import { REVIEWED_ENTRIES, buildTagsFromData, chargesOf, speedParts, sureTags, type BuildTags } from "./facts.js";
import { BUILD_TAG_GROUPS, groupOf } from "./groups.js";
import { SPEED_ENTRIES } from "./reviewed-speed.js";
import type { ReviewedEntry, SpeedEntry } from "./reviewed.js";
import { REVIEWED_TAGS, SPEED_TYPES, candidateStats, candidateTexts, plainTexts, type SkillEntries, type TagRecord } from "./texts.js";

let set: LoadedSnapshotSet;
let objects: ObjectSet;
let entries: SkillEntries;
let skills: SkillObject[];
let tags: BuildTags;
let supportTags: BuildTags;

beforeAll(() => {
  set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  const data = loadToolData({ allowUnverified: true });
  objects = data.objects;
  tags = data.rules.buildTags;
  entries = readSkillEntries(set);
  skills = objects.skills.filter((skill) => !isDeveloper(skill));
  supportTags = buildTagsFromData(entries, objects.supports);
}, 60_000);

const records = (name: string): SkillObject[] => skills.filter(({ displayName }) => displayName === name);
/** The answers of all records with this name. */
const answers = (name: string, id: BuildTagId): (string | undefined)[] => {
  const found = records(name);
  expect(found.length, name).toBeGreaterThan(0);
  return found.map((skill) => tags.get(skill.id)?.get(id)?.answer);
};
const namesWith = (id: BuildTagId): string[] => [...new Set(skills.filter((skill) => tags.get(skill.id)?.get(id)?.answer === "yes").map(({ displayName }) => displayName))].sort();
const rawStat = (skill: TagRecord, stat: string): boolean => JSON.stringify(skill.grantedSkills.map(({ id }) => entries[id])).includes(`"${stat}"`);

describe("the names of the build tags", () => {
  it("are 15 different names and IDs", () => {
    expect(BUILD_TAGS).toHaveLength(15);
    expect(new Set(BUILD_TAGS.map(({ id }) => id)).size).toBe(15);
    expect(new Set(BUILD_TAGS.map(({ name }) => name.toLowerCase())).size).toBe(15);
  });

  it("find the tag without a look at capital letters and spaces", () => {
    expect(buildTagOfName(" gROWS with life ")?.id).toBe("build:grows-with-life");
    expect(buildTagOfName("Dashing")).toBeUndefined();
    expect(isBuildTagId("build:dash")).toBe(true);
    expect(isBuildTagId("build:unknown")).toBe(false);
    expect(isBuildTagId(null)).toBe(false);
    expect(buildTagName("build:dash")).toBe("Dash");
  });

  it("do not take the name of a keyword or a mechanic tag of the data", () => {
    const taken = new Set([...objects.keywords.flatMap(({ id, term }) => [id, term]), ...objects.tags.flatMap(({ id, display }) => [id, display ?? ""])].map((name) => name.toLowerCase()));
    expect(BUILD_TAGS.filter(({ name }) => taken.has(name.toLowerCase()))).toEqual([]);
  });
});

describe("the rules", () => {
  it("Dash: the 30 names with the stat, and each other name has a reviewed entry", () => {
    const byStat = [...new Set(skills.filter((skill) => tags.get(skill.id)?.get("build:dash")?.source === "stat").map(({ displayName }) => displayName))];
    expect(byStat).toHaveLength(30);
    expect(byStat).toEqual(expect.arrayContaining(["Ice Strike", "Shadow Assault", "Killing Palm"]));
    const extra = namesWith("build:dash").filter((name) => !byStat.includes(name));
    expect(extra).toEqual(["Shield Throw", "Shroud"]);
    for (const name of extra) expect(REVIEWED_ENTRIES.some((entry) => entry.tagId === "build:dash" && entry.name === name && entry.decision === "yes"), name).toBe(true);
    expect(answers("Fireball", "build:dash")).toEqual([undefined]);
  });

  it("Teleport: the stat or a reviewed text, and not a skill where only the Shade moves", () => {
    expect(namesWith("build:teleport")).toEqual(expect.arrayContaining(["Blink", "Shadowstep"]));
    expect(answers("Shadow Assault", "build:teleport")).toEqual([undefined]);
  });

  it("Leap: the type or a reviewed text, and not a creature that jumps", () => {
    expect(tags.get(records("Leap Slam")[0]!.id)?.get("build:leap")).toEqual({ answer: "yes", source: "type", from: "Jumping" });
    expect(tags.get(records("Frozen Locus")[0]!.id)?.get("build:leap")?.source).toBe("reviewed text");
    expect(answers("Bursting Fen Toad", "build:leap")).toEqual([undefined]);
    // A flip and "launch yourself" are moves through the air. "Take on the position" is a teleport.
    for (const name of ["Wave of Frost", "Ethereal Knives", "Gathering Storm", "Wing Blast"]) expect(answers(name, "build:leap"), name).toEqual(["yes"]);
    expect(answers("Dreamer's Path", "build:teleport")).toEqual(["yes"]);
    expect(answers("Dreamer's Path", "build:leap")).toEqual([undefined]);
  });

  it("a hidden stat: the entry gives the stat and its value as the source, not a text", () => {
    expect(tags.get(records("Blood Nova")[0]!.id)?.get("build:grows-with-life")).toEqual({ answer: "yes", source: "hidden stat", from: "support_blood_nova_%_of_current_life_consumed 25" });
    expect(tags.get(records("Buried Blade")[0]!.id)?.get("build:frenzy-charge")).toEqual({ answer: "yes", source: "hidden stat", from: "triggered_buried_blade_on_hit_from_frenzy_charge_spent 1" });
    expect(tags.get(records("Soul Crystal: {0}")[0]!.id)?.get("build:grows-with-life")).toBeUndefined();
    // The amount is known, but no text says that the damage grows with it.
    for (const name of ["Mana Flare", "Mana Burst"]) expect(supportTags.get(objects.supports.find(({ displayName }) => displayName === name)!.id)?.get("build:grows-with-mana")?.answer, name).toBe("not known");
  });

  it("charges: the shown text names the charge", () => {
    for (const name of ["Killing Palm", "Falling Thunder"]) {
      expect(answers(name, "build:power-charge"), name).toEqual(["yes"]);
      expect(answers(name, "build:frenzy-charge"), name).toEqual([undefined]);
      expect(answers(name, "build:endurance-charge"), name).toEqual([undefined]);
    }
    expect(chargesOf("Gain a [Charges|Frenzy Charge]")).toEqual(["Frenzy"]);
    expect(chargesOf("Consume 3 [Charges|Power and/or Endurance Charges]")).toEqual(["Power", "Endurance"]);
    expect(chargesOf("Gain a Power [Charges|Charge]")).toEqual(["Power"]);
    expect(chargesOf("Consumes [Charges], with a [Critical|Power] text")).toEqual([]);
    expect(chargesOf("You cannot gain [Charges|Power Charges]")).toEqual([]);
  });

  it("Cooldown: the type", () => {
    const typed = skills.filter(({ grantedSkills }) => grantedSkills.some(({ activeSkillTypes }) => activeSkillTypes?.includes("Cooldown")));
    expect(typed.length).toBeGreaterThan(100);
    expect(skills.filter((skill) => tags.get(skill.id)?.has("build:cooldown"))).toEqual(typed);
  });

  it("speed: the sign of the value of an Attack, and no tag for no value, a Spell or a skill that Hits many times", () => {
    expect(answers("Shadow Assault", "build:faster-than-weapon")).toEqual(["yes"]);
    expect(answers("Ice Strike", "build:faster-than-weapon")).toEqual(["yes"]);
    expect(answers("Killing Palm", "build:slower-than-weapon")).toEqual(["yes"]);
    expect(answers("Killing Palm", "build:faster-than-weapon")).toEqual([undefined]);
    for (const name of ["Cyclone", "Arctic Cyclone", "Flame Breath", "Fireball"])
      for (const id of ["build:faster-than-weapon", "build:slower-than-weapon"] as const) expect(new Set(answers(name, id)), `${name} ${id}`).toEqual(new Set([undefined]));
    // An Attack with no value or with 0.
    const noValue = skills.filter((skill) => skill.grantedSkills.some(({ activeSkillTypes }) => activeSkillTypes?.includes("Attack")) && speedParts(skill, entries).length === 0 && !rawStat(skill, "attack_speed_multiplier"));
    expect(noValue.length).toBeGreaterThan(0);
    for (const skill of noValue) expect([tags.get(skill.id)?.has("build:faster-than-weapon") ?? false, tags.get(skill.id)?.has("build:slower-than-weapon") ?? false], skill.displayName).toEqual([false, false]);
  });

  it("Grows with Life: a part becomes stronger, and recovery does not count", () => {
    expect(answers("Holyflame Link", "build:grows-with-life")).toEqual(["yes"]);
    expect(answers("Bloodstalker", "build:grows-with-life")).toEqual([undefined]);
  });

  it("read each granted skill of a record", () => {
    const part = (id: string, types: string[] | null) => ({ id, description: null, activeSkillTypes: types });
    const record = { id: "test", displayName: "Two parts", grantedSkills: [part("first", ["Spell"]), part("second", ["Attack", "Jumping"])] } as unknown as TagRecord;
    const data = {
      first: { stat_sets: [{ static: { stats: [{ id: "base_melee_dash_range", value: 0 }] } }] },
      second: { static: { attack_speed_multiplier: -20 }, stat_sets: [{ static: { stats: [{ id: "base_melee_dash_range", value: 5 }] } }] },
    };
    expect([...sureTags(record, data).keys()].sort()).toEqual(["build:dash", "build:leap"]);
    const noText: SpeedEntry = { recordId: "test", name: "Two parts", part: "second", value: -20, decision: "yes", reason: "test", text: "" };
    const all = (speed: SpeedEntry[]) => [...buildTagsFromData(data, [record], { reviewed: [], speed }).get("test")!].map(([id, { answer }]) => `${id} ${answer}`).sort();
    expect(all([noText])).toEqual(["build:dash yes", "build:leap yes", "build:slower-than-weapon yes"]);
    expect(all([{ ...noText, decision: "no" }])).toEqual(["build:dash yes", "build:leap yes"]);
    expect(all([{ ...noText, decision: "not known" }])).toEqual(["build:dash yes", "build:faster-than-weapon not known", "build:leap yes", "build:slower-than-weapon not known"]);
    // A stat of 0 gives no tag, and a faster and slower value at the same time is an error in the data.
    expect(sureTags({ ...record, grantedSkills: record.grantedSkills.slice(0, 1) }, data).size).toBe(0);
    expect(() => speedParts(record, { second: { static: { attack_speed_multiplier: -20 }, per_level: { 1: { attack_speed_multiplier: 5 } } } })).toThrow("faster and slower");
  });

  it("a real record with two attack parts uses both parts", () => {
    const two = skills.filter((skill) => skill.grantedSkills.length > 1 && speedParts(skill, entries).length > 0);
    expect(two.length).toBeGreaterThan(0);
    const [skill] = two.filter((item) => speedParts(item, entries).some(({ part }) => part !== item.grantedSkills[0]!.id));
    expect(skill).toBeDefined();
  });

  it("supports: the charges and the Grows with names", () => {
    const ids = [...supportTags.values()].flatMap((found) => [...found.keys()]);
    for (const id of ["build:power-charge", "build:frenzy-charge", "build:endurance-charge", "build:grows-with-life"] as const) expect(ids, id).toContain(id);
  });
});

describe("the reviewed lists", () => {
  /** The problems of the list against the data. An empty list means that each candidate has one correct entry. */
  const problems = (list: readonly ReviewedEntry[]): string[] => {
    const all: TagRecord[] = [...skills, ...objects.supports];
    const byId = new Map(all.map((record) => [record.id, record]));
    const wanted = new Set<string>();
    for (const tagId of REVIEWED_TAGS) {
      for (const record of /^build:grows|charge$/.test(tagId) ? all : skills) {
        if (!sureTags(record, entries).has(tagId) && candidateTexts(tagId, record, entries).length + candidateStats(tagId, record, entries).length > 0) wanted.add(`${tagId} ${record.id}`);
      }
    }
    const keys = list.map(({ tagId, recordId }) => `${tagId} ${recordId}`);
    return [
      ...[...wanted].filter((key) => !keys.includes(key)).map((key) => `no decision: ${key}`),
      ...keys.filter((key) => !wanted.has(key)).map((key) => `not a candidate: ${key}`),
      ...keys.filter((key, n) => keys.indexOf(key) !== n).map((key) => `two times: ${key}`),
      ...list.filter(({ recordId }) => !byId.has(recordId)).map(({ recordId }) => `unknown ID: ${recordId}`),
      ...list.filter(({ recordId, name }) => byId.has(recordId) && byId.get(recordId)!.displayName !== name).map(({ recordId }) => `wrong name: ${recordId}`),
      ...list.filter(({ reason }) => reason.trim() === "").map(({ recordId }) => `no reason: ${recordId}`),
      ...list.filter(({ recordId, text, stats }) => byId.has(recordId) && (text === "" ? stats === undefined : !plainTexts(byId.get(recordId)!, entries).some((item) => item.includes(text)))).map(({ recordId }) => `the data does not have the text: ${recordId}`),
      ...list.filter(({ tagId, recordId, stats }) => byId.has(recordId) && JSON.stringify(stats ?? []) !== JSON.stringify(candidateStats(tagId, byId.get(recordId)!, entries))).map(({ recordId }) => `other hidden stats: ${recordId}`),
    ];
  };

  it("have one decision for each candidate, and the data still has each text", () => {
    expect(problems(REVIEWED_ENTRIES)).toEqual([]);
  });

  it("fail the check above for a missing, a double, an unknown and a changed entry", () => {
    const [first, ...rest] = REVIEWED_ENTRIES;
    const key = `${first!.tagId} ${first!.recordId}`;
    expect(problems(rest)).toEqual([`no decision: ${key}`]);
    expect(problems([first!, ...REVIEWED_ENTRIES])).toEqual([`two times: ${key}`]);
    expect(problems([...REVIEWED_ENTRIES, { ...first!, recordId: "Metadata/Unknown" }])).toEqual([`not a candidate: ${first!.tagId} Metadata/Unknown`, "unknown ID: Metadata/Unknown"]);
    expect(problems([{ ...first!, text: "A text that is not in the game" }, ...rest])).toEqual([`the data does not have the text: ${first!.recordId}`]);
  });

  it("fail the check above for a hidden stat without an entry, with a different value or without its name in the entry", () => {
    const at = REVIEWED_ENTRIES.findIndex(({ name }) => name === "Blood Nova");
    const entry = REVIEWED_ENTRIES[at]!;
    const change = (...items: ReviewedEntry[]): ReviewedEntry[] => [...REVIEWED_ENTRIES.slice(0, at), ...items, ...REVIEWED_ENTRIES.slice(at + 1)];
    expect(problems(change())).toEqual([`no decision: build:grows-with-life ${entry.recordId}`]);
    expect(problems(change({ ...entry, stats: [{ ...entry.stats![0]!, value: 20 }] }))).toEqual([`other hidden stats: ${entry.recordId}`]);
    const { stats: _stats, ...noStats } = entry;
    expect(problems(change(noStats))).toEqual([`the data does not have the text: ${entry.recordId}`, `other hidden stats: ${entry.recordId}`]);
  });

  it("find a hidden stat of the player, and not a shown stat, a cost or a value for each second", () => {
    const record = { id: "new", displayName: "New", grantedSkills: [{ id: "new", description: null, activeSkillTypes: [] }] } as unknown as TagRecord;
    const found = (stats: Record<string, number>, stat_text: Record<string, string> = {}): string[] =>
      REVIEWED_TAGS.filter((tagId) => candidateStats(tagId, record, { new: { stat_sets: [{ static: { stats: Object.entries(stats).map(([id, value]) => ({ id, value })), stat_text } }] } }).length > 0);
    expect(found({ "new_damage_equal_to_%_maximum_life": 10 })).toEqual(["build:grows-with-life"]);
    expect(found({ new_damage_per_10_strength: 1 })).toEqual(["build:grows-with-strength"]);
    expect(found({ gain_power_charge_on_kill: 1 })).toEqual(["build:power-charge"]);
    expect(found({ gain_power_charge_on_kill: 0 })).toEqual([]);
    expect(found({ "new_damage_equal_to_%_maximum_life": 10, other: 1 }, { "new_damage_equal_to_%_maximum_life\nother": "Deals damage" })).toEqual([]);
    expect(found({ "new_%_of_mana_cost": 10, new_life_lost_per_minute: 10, "new_%_of_energy_shield": 10 })).toEqual([]);
  });

  it("find a new text with the word", () => {
    const record = { id: "new", displayName: "New", grantedSkills: [{ id: "new", description: "You [Blink|teleport] to the target. It [Explode|explodes].", activeSkillTypes: [] }] } as unknown as TagRecord;
    expect(REVIEWED_TAGS.filter((tagId) => candidateTexts(tagId, record, {}).length > 0)).toEqual(["build:teleport", "build:explode"]);
  });

  /** Each attack part with a speed value and a sign of many Hits needs an entry, with the value of the data. */
  const speedProblems = (list: readonly SpeedEntry[]): string[] => {
    const wanted = new Map<string, { name: string; value: number }>(skills.flatMap((skill) => speedParts(skill, entries).filter(({ words }) => words.length > 0).map(({ part, value }) => [`${skill.id} ${part}`, { name: skill.displayName, value }] as const)));
    const keys = list.map(({ recordId, part }) => `${recordId} ${part}`);
    return [
      ...[...wanted.keys()].filter((key) => !keys.includes(key)).map((key) => `no decision: ${key}`),
      ...keys.filter((key) => !wanted.has(key)).map((key) => `not a candidate: ${key}`),
      ...keys.filter((key, n) => keys.indexOf(key) !== n).map((key) => `two times: ${key}`),
      ...list.flatMap((entry, n) => {
        const found = wanted.get(keys[n]!);
        if (found === undefined) return [];
        return [
          ...(found.name === entry.name ? [] : [`wrong name: ${keys[n]}`]),
          ...(found.value === entry.value ? [] : [`other value: ${keys[n]}`]),
          ...(entry.reason.trim() === "" || entry.text === "" ? [`no reason or text: ${keys[n]}`] : []),
        ];
      }),
    ];
  };

  it("have a decision for each speed value with a sign of many Hits", () => {
    expect(speedProblems(SPEED_ENTRIES)).toEqual([]);
    const [first, ...rest] = SPEED_ENTRIES;
    expect(speedProblems(rest)).toEqual([`no decision: ${first!.recordId} ${first!.part}`]);
    expect(speedProblems([{ ...first!, value: 1 }, ...rest])).toEqual([`other value: ${first!.recordId} ${first!.part}`]);
  });

  it("are sorted, and use types that the data has", () => {
    for (const tagId of REVIEWED_TAGS) {
      const ids = REVIEWED_ENTRIES.filter((entry) => entry.tagId === tagId).map(({ recordId }) => recordId);
      expect(ids, tagId).toEqual([...ids].sort());
    }
    const parts = SPEED_ENTRIES.map(({ recordId, part }) => `${recordId} ${part}`);
    expect(parts).toEqual([...parts].sort());
    const types = new Set(skills.flatMap(({ grantedSkills }) => grantedSkills.flatMap(({ activeSkillTypes }) => activeSkillTypes ?? [])));
    expect([...SPEED_TYPES, "Jumping", "Cooldown", "UsedByProxy", "SkillConsumesPowerChargesOnUse"].filter((type) => !types.has(type))).toEqual([]);
    expect(JSON.stringify(readSnapshotJson(set, "repoe-poe2", "data/skills.json"))).toContain("blink_travel_distance");
  });
});

describe("the groups", () => {
  it("have each name one time, and each build tag has a group", () => {
    const names = BUILD_TAG_GROUPS.flatMap(({ names: list }) => list as readonly string[]);
    expect(BUILD_TAG_GROUPS).toHaveLength(9);
    expect(names.filter((name, n) => names.indexOf(name) !== n)).toEqual([]);
    expect(BUILD_TAGS.filter(({ name }) => groupOf(name) === undefined)).toEqual([]);
    expect(groupOf("Grows with Life")).toBe("What you build around");
    expect(groupOf("Unknown")).toBeUndefined();
  });
});
