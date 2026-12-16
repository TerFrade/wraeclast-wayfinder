import { beforeAll, describe, expect, it } from "vitest";
import { buildObjects } from "../objects/build.js";
import type { ObjectSet } from "../objects/schemas.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile, type LoadedSnapshotSet } from "../set.js";
import { classifySentence, strongest, type KeywordOf } from "./classify.js";
import { decide, DECISION_ENTRIES, DECISIONS } from "./decisions.js";
import { conversionDecision, physicalParts, type RawSkills } from "./parts.js";
import { formatTagGaps, tagGapInput, tagGaps, type TagGap, type TagGapInput } from "./tag-gaps.js";

const keywordOf: KeywordOf = (mark) => mark;
const cls = (sentence: string, keyword: string) => classifySentence(sentence, keyword, keywordOf);

describe("classifySentence", () => {
  it("gives no class when the sentence does not name the keyword", () => {
    expect(cls("Deals 1 to 2 [Cold] damage", "Fire")).toBeNull();
  });
  it("finds a negation", () => {
    expect(cls("Cannot [Chain]", "Chain")).toBe("negated");
    expect(cls("Spear cannot [Pierce|Pierce], [Fork|Fork], [Chain|Chain] or [Return|Return]", "Chain")).toBe("negated");
  });
  it("finds direct actions", () => {
    expect(cls("[Chain|Chains] 4 times", "Chain")).toBe("does it");
    expect(cls("Bolts [Chain] to 5 enemies", "Chain")).toBe("does it");
    expect(cls("Deals 23 to 35 [Fire] Damage", "Fire")).toBe("does it");
  });
  it("finds uses, bonuses and mentions", () => {
    expect(cls("+0.1 seconds to flight time per additional [Chain]", "Chain")).toBe("consumes or benefits");
    expect(cls("Triggers all Socketed [Spell|Spells]", "Spell")).toBe("mentions only");
    expect(cls("Releases a beam when a [Trap] is [Trigger|Triggered].", "Trap")).toBe("mentions only");
  });
  it("does not guess does it", () => {
    expect(cls("This skill is [Trigger|Triggered] each time you summon a [Totem|Totem].", "Totem")).not.toBe("does it");
    expect(cls("Summons a [Shapeshift|Shapeshifting] Spirit Vessel", "Shapeshift")).not.toBe("does it");
    expect(cls("Blades can be charged by [Chain|Chaining] beams", "Chain")).toBe("mentions only");
    expect(cls("Something [Chain] something", "Chain")).toBe("unclear");
  });
  it("puts does it first and negated last", () => {
    expect(strongest(["negated", "mentions only", "does it"])).toBe("does it");
    expect(strongest(["negated", "mentions only"])).toBe("mentions only");
    expect(strongest([])).toBe("unclear");
  });
});

describe("tag gaps on the pinned data", () => {
  let objects: ObjectSet;
  let input: TagGapInput;
  let gaps: TagGap[];
  let set: LoadedSnapshotSet;
  beforeAll(() => {
    set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    objects = buildObjects(set);
    input = tagGapInput(set, objects);
    gaps = tagGaps(input);
  }, 60_000);
  const tag = (id: string): TagGap => gaps.find((g) => g.tagId === id)!;

  it("covers the 62 mechanic tags", () => {
    expect(gaps).toHaveLength(62);
  });
  it("Lightning Rod benefits from chaining, it does not chain", () => {
    const d = tag("chaining").textWithoutTag.find((x) => x.name === "Lightning Rod");
    expect(d?.class).toBe("consumes or benefits");
    expect(d?.evidence).toContain("beams can [Chain|Chain] to it");
  });
  it("Ice Shards cannot chain", () => {
    const d = tag("chaining").textWithoutTag.find((x) => x.name === "Ice Shards");
    expect(d).toMatchObject({ class: "negated", evidence: "Cannot [Chain]" });
  });
  it("does not compare a tag with no keyword, and notes Link and Pack", () => {
    for (const id of ["link", "cast", "vaal"]) {
      expect(tag(id).keywordId).toBeNull();
      expect(tag(id).tagWithoutText).toEqual([]);
    }
    expect(tag("link").note).toContain("keywordId");
    expect(tag("pack").note).toContain("PackCompanion");
  });
  it("has a decision for each A case", () => {
    for (const g of gaps) for (const d of g.textWithoutTag) expect(DECISIONS).toContain(decide(g.tagId, d));
  });
  it("has an entry for each A case that a rule cannot settle safely", () => {
    const entries = new Set(DECISION_ENTRIES.map((e) => `${e.tagId} ${e.skillId}`));
    const missing = gaps.flatMap((g) =>
      g.textWithoutTag
        .filter((d) => d.class !== "negated" && d.class !== "mentions only")
        .map((d) => `${g.tagId} ${d.skillId}`)
        .filter((k) => !entries.has(k)),
    );
    expect(missing).toEqual([]);
  });
  it("has no entry for a case that does not exist, and no double entry", () => {
    const cases = new Set(gaps.flatMap((g) => g.textWithoutTag.map((d) => `${g.tagId} ${d.skillId} ${d.name}`)));
    const keys = DECISION_ENTRIES.map((e) => `${e.tagId} ${e.skillId}`);
    expect(DECISION_ENTRIES.filter((e) => !cases.has(`${e.tagId} ${e.skillId} ${e.name}`))).toEqual([]);
    expect(new Set(keys).size).toBe(keys.length);
    const order = [...DECISION_ENTRIES].sort((a, b) => (a.tagId < b.tagId ? -1 : a.tagId > b.tagId ? 1 : a.skillId < b.skillId ? -1 : 1));
    expect(DECISION_ENTRIES).toEqual(order);
  });
  it("gives each physical conversion entry the percentages of the data", () => {
    const raw = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as RawSkills;
    const byId = new Map(objects.skills.map((s) => [s.id, s]));
    let checked = 0;
    for (const e of DECISION_ENTRIES.filter((x) => x.tagId === "physical")) {
      const expected = conversionDecision(physicalParts(byId.get(e.skillId)!, raw));
      if (expected === null) continue;
      expect({ name: e.name, decision: e.decision, reason: e.reason }).toEqual({ name: e.name, ...expected });
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
  it("reads each damage part of a skill", () => {
    const raw = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as RawSkills;
    const parts = (name: string): number[] => physicalParts(objects.skills.find((s) => s.displayName === name)!, raw);
    expect(parts("Snipe")).toEqual([0, 0, 100]);
    expect(parts("Arctic Cyclone")).toEqual([50, 50, 50]);
  });
  it("gives the same text each time", () => {
    expect(formatTagGaps(tagGaps(input), objects)).toBe(formatTagGaps(gaps, objects));
  });
});
