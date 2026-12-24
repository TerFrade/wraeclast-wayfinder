import { beforeAll, describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile, type LoadedSnapshotSet } from "../set.js";
import { readSkillEntries } from "./load.js";
import { checkLibrary, LIBRARY_SNAPSHOT, MECHANIC_RULES, mechanicRule, type LibraryData, type MechanicRule, type RuleSource } from "./library.js";

let set: LoadedSnapshotSet;
let data: LibraryData;

beforeAll(() => {
  set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  data = { keywords: readSnapshotJson(set, LIBRARY_SNAPSHOT.sourceId, LIBRARY_SNAPSHOT.keywords) as LibraryData["keywords"], skills: readSkillEntries(set) };
});

const sourcesOf = (rule: MechanicRule): RuleSource[] => [...rule.sources, ...rule.values.flatMap(({ sources }) => sources)];
const withValue = (id: string, value: number): MechanicRule => {
  const rule = mechanicRule(id);
  return { ...rule, values: [{ ...rule.values[0]!, value }, ...rule.values.slice(1)] };
};

describe("the mechanics library", () => {
  it("has only the 19 rules that the engine uses", () => {
    expect(MECHANIC_RULES.map(({ id }) => id)).toEqual([
      "shock", "ignite", "freeze", "chill", "poison", "bleeding", "ailment-stop", "damage-conversion", "damage-gained-as-extra", "skill-part-types", "empower", "glory", "banners",
      "support-types", "support-categories", "lineage-limit", "global-benefit-limit", "kalguuran-limit", "support-requirement",
    ]);
  });

  it("has a source, a patch, an evidence label and a user for each rule", () => {
    for (const rule of MECHANIC_RULES) {
      expect(rule.sources.length, rule.id).toBeGreaterThan(0);
      expect(rule.values.every(({ sources }) => sources.length > 0), rule.id).toBe(true);
      expect(rule.patch, rule.id).toBe(set.patch);
      expect(rule.evidence, rule.id).toBe("VERIFIED DATA");
      expect(rule.usedBy.length, rule.id).toBeGreaterThan(0);
    }
    expect(set.sources.find(({ sourceId }) => sourceId === LIBRARY_SNAPSHOT.sourceId)?.commit).toBe(LIBRARY_SNAPSHOT.commit);
  });

  it("agrees with the pinned data", () => {
    expect(checkLibrary(MECHANIC_RULES, data)).toEqual([]);
  });

  it("finds a changed value in each rule that has values, and names the rule", () => {
    const rules = MECHANIC_RULES.filter(({ values }) => values.length > 0);
    expect(rules.map(({ id }) => id)).toEqual(["shock", "ignite", "chill", "poison", "bleeding", "banners", "lineage-limit", "kalguuran-limit", "support-requirement"]);
    for (const rule of rules) {
      const problems = checkLibrary([withValue(rule.id, rule.values[0]!.value + 1)], data);
      expect(problems.length, rule.id).toBeGreaterThan(0);
      for (const problem of problems) expect(problem).toContain(`Rule "${rule.title}"`);
    }
    // 2 is a part of the text "20%".
    expect(checkLibrary([withValue("shock", 2)], data)).toHaveLength(1);
  });

  it("finds changed data, and names the rule", () => {
    const shock = data.keywords["Shock"]!;
    const changed = { ...data, keywords: { ...data.keywords, Shock: { definition: shock.definition.replace("20%", "25%") } } };
    expect(changed.keywords.Shock.definition).not.toBe(shock.definition);
    const problems = checkLibrary(MECHANIC_RULES, changed);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^Rule "Shock": the keyword Shock does not have the text/);

    const conversion = mechanicRule("damage-conversion");
    const other = { ...conversion, sources: conversion.sources.map((source) => (source.kind === "stat" ? { ...source, value: 80 } : source)) };
    expect(checkLibrary([other], data)).toEqual(['Rule "Damage conversion": the stat active_skill_base_physical_damage_%_to_convert_to_lightning of LightningArrowPlayer is 100, not 80.']);
    expect(checkLibrary([conversion], { ...data, skills: {} })[0]).toContain('Rule "Damage conversion": the skill LightningArrowPlayer is not in the data');
  });

  it("checks each level of the Kalguuran limit", () => {
    const rule = mechanicRule("kalguuran-limit");
    expect(rule.values.map(({ fromLevel, value }) => [fromLevel, value])).toEqual([[1, 1], [17, 2], [33, 3], [45, 4], [65, 5], [80, 6]]);
    for (const [n, value] of rule.values.entries()) {
      for (const changed of [{ ...value, value: value.value + 1 }, { ...value, fromLevel: value.fromLevel! + 1 }]) {
        expect(checkLibrary([{ ...rule, values: rule.values.map((item, at) => (at === n ? changed : item)) }], data), value.name).toHaveLength(1);
      }
    }
  });

  it("checks the type lists of a support", () => {
    const rule = mechanicRule("support-types");
    const wrong = { ...rule, sources: [{ kind: "support type", typeId: "Cooldown", grantedSkillId: "SupportSecondWindPlayerTwo", list: "added_types" } as const] };
    expect(checkLibrary([wrong], data)).toEqual(['Rule "Support types": the support SupportSecondWindPlayerTwo does not have the type Cooldown in added_types.']);
  });

  it("marks each patch note as a check by hand and quotes it", () => {
    const notes = MECHANIC_RULES.flatMap(sourcesOf).flatMap((source) => (source.kind === "patch notes" ? [source] : []));
    expect([...new Set(notes.map(({ line }) => line))].sort((a, b) => a - b)).toEqual([1086, 1092, 1094, 1096, 1224, 2041, 3562]);
    for (const note of notes) {
      expect(note.check).toBe("by hand");
      expect(note.quote.length).toBeGreaterThan(20);
    }
  });

  it("uses the patch notes for the Banners and shows the conflict", () => {
    const banners = mechanicRule("banners");
    expect(banners.values.map(({ value, unit }) => `${value}${unit}`)).toEqual(["100 Glory", "1 per type"]);
    expect(banners.values.every(({ sources }) => sources[0]!.kind === "patch notes")).toBe(true);
    expect(banners.conflict?.note).toContain("patch notes");
    // A new keyword text makes the check fail. Then a person removes the conflict note.
    const changed = { ...data, keywords: { ...data.keywords, Banner: { definition: data.keywords["Banner"]!.definition.replace("limit of a single", "limit of one") } } };
    expect(checkLibrary([banners], changed).join()).toContain('Rule "Banners": the keyword Banner does not have the text "Normally you have a limit');
  });

  it("stops for an unknown rule", () => {
    expect(() => mechanicRule("impale")).toThrow('no rule "impale"');
  });
});
