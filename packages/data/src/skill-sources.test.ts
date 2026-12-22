import { beforeAll, describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotSetFile } from "./set.js";
import { buildObjects } from "./objects/build.js";
import { loadAscendancyLinks, loadItemSources } from "./rank/load-ranking-data.js";
import { buildSourceEvidence, buildSourceEvidenceFromData, skillSourcesOf, type SourceEvidenceInput } from "./skill-sources.js";

const snapshot = (sourceId: string) => ({ sourceId, commit: "a".repeat(40), patchVerified: false });
const fixture = (): SourceEvidenceInput => ({
  objects: {
    skills: [
      ...["a", "b", "c"].map((id) => ({ id, displayName: id === "c" ? "Unique Skill" : "Shared", craftingLevel: 0, releaseState: "released", isUnique: false, grantsSkills: [], tags: [] })),
    ] as SourceEvidenceInput["objects"]["skills"],
    supports: [{ id: "support", displayName: "Support", craftingLevel: 1, releaseState: "released", isUnique: false, grantsSkills: [], isLineage: false }] as SourceEvidenceInput["objects"]["supports"],
  },
  patch: "1.0.0", hasUnverifiedPatch: true,
  snapshots: [snapshot("repoe-poe2"), snapshot("pob-data-poe2"), snapshot("ggg-skilltree")],
  baseItems: { item: { name: "Weapon", item_class: "Wand", release_state: "released", skills_granted: ["c", "missing"] } },
  modifiers: { mod: { generation_type: "unique", type: "Item", grants_skill_gems: ["c"] } },
  tree: { nodes: { "123": { id: "node", name: "Node", grantedSkill: { typeLine: "Shared" } } } },
  uniqueFiles: [{ file: "Uniques/test.json", records: ["Named Item\nSource: Example drop\nGrants Skill: Level (1-20) Unique Skill\n", "Variant Item\n{variant:1}Grants Skill: Level 1 Unique Skill\n", "Other Item\nSource: Unavailable\nGrants Skill: Shared\n", "No Level\nGrants Skill: Unique Skill\n"] }],
  pobGems: { another: { gameId: "c", name: "Other Name" } },
});

describe("source evidence", () => {
  it("retains separate variants, multiple sources, provenance and unknown acquisition", () => {
    const result = buildSourceEvidenceFromData(fixture());
    const skill = result.entries.find((entry) => entry.id === "c")!;
    expect(skill.sources.map((source) => source.kind)).toEqual(expect.arrayContaining(["gem-record", "base-item", "item-modifier", "unique-item"]));
    expect(skill.sources.find((source) => source.kind === "unique-item")).toMatchObject({ grantorName: "Named Item", link: "name-match", evidence: { sourceId: "pob-data-poe2", key: "0" }, acquisition: "unknown" });
    expect(skill.sources.every((source) => source.acquisition === "unknown")).toBe(true);
    expect(result.entries.find((entry) => entry.id === "support")).toMatchObject({ kind: "support", acquisition: "unknown", sourceCoverage: "incomplete" });
    expect(result.entries.filter((entry) => entry.name === "Shared").map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(result.gaps).toContainEqual(expect.objectContaining({ kind: "ambiguous-name", name: "Shared", candidates: ["a", "b"] }));
    expect(result.gaps).toContainEqual(expect.objectContaining({ kind: "unresolved-id", name: "missing" }));
    expect(result.gaps).toContainEqual(expect.objectContaining({ kind: "unparsed-grant", name: "{variant:1}Grants Skill: Level 1 Unique Skill" }));
    expect(skill.sources.find((source) => source.kind === "unique-item")?.acquisitionEvidence).toEqual(["Source: Example drop"]);
    expect(result.gaps).toContainEqual(expect.objectContaining({ kind: "ambiguous-name", name: "Shared", context: expect.objectContaining({ grantorName: "Other Item", acquisitionEvidence: ["Source: Unavailable"] }) }));
    expect(skill.sources).toContainEqual(expect.objectContaining({ grantorName: "No Level", detail: "Grants Skill: Unique Skill" }));
    expect(result.nameDisagreements).toContainEqual(expect.objectContaining({ id: "c", repoeName: "Unique Skill", pobName: "Other Name" }));
    expect(skill.sources.some((source) => source.grantorName === "Variant Item")).toBe(false);
  });
  it("reads a grant with a tag prefix and keeps version, variant and group lines as gaps", () => {
    const input = fixture();
    const gapLines = ["{version:2}", "{variant:1}", "{group:1}", "{version:2}{tags:skill}", "{tags:skill}{version:2}", "{variant:1}{group:1}"].map((prefix) => `${prefix}Grants Skill: Level (1-20) Unique Skill`);
    input.uniqueFiles = [{ file: "Uniques/test.json", records: ["Tagged Item\n{tags:skill}Grants Skill: Level (1-20) Unique Skill\n", `Gap Item\n${gapLines.join("\n")}\n`] }];
    const result = buildSourceEvidenceFromData(input);
    const links = result.entries.find((entry) => entry.id === "c")!.sources.filter((source) => source.kind === "unique-item");
    expect(links.map((source) => [source.grantorName, source.detail])).toEqual([["Tagged Item", "{tags:skill}Grants Skill: Level (1-20) Unique Skill"]]);
    expect(result.gaps.filter((gap) => gap.kind === "unparsed-grant").map((gap) => gap.name).sort()).toEqual([...gapLines].sort());
  });
  it("links a triggered record only with a grant, a Trigger line and one record with the trigger tag", () => {
    const uniqueLinks = (lines: string[], tagged = ["b"], extraName?: string) => {
      const input = fixture();
      input.objects.skills = input.objects.skills.map((skill) => ({ ...skill, tags: tagged.includes(skill.id) ? ["trigger"] : [], displayName: skill.id === "c" && extraName !== undefined ? extraName : skill.displayName }));
      input.uniqueFiles = [{ file: "Uniques/test.json", records: [`First\n${lines.join("\n")}`, `Second\n${lines.join("\n")}`] }];
      return buildSourceEvidenceFromData(input).entries.flatMap((entry) => entry.sources.filter((source) => source.kind === "unique-item").map((source) => `${entry.id} ${source.grantorName}`));
    };
    const grant = "Grants Skill: Level (1-20) Shared";
    expect(uniqueLinks([grant, "{tags:skill}Trigger Shared Skill on Critical Hit"])).toEqual(["b First", "b Second"]);
    expect(uniqueLinks([grant, "Trigger Shared every 1.2 metres travelled"])).toEqual(["b First", "b Second"]);
    expect(uniqueLinks([grant])).toEqual([]);
    expect(uniqueLinks(["Trigger Shared Skill on Critical Hit"])).toEqual([]);
    expect(uniqueLinks([grant, "{version:2}Trigger Shared Skill on Critical Hit"])).toEqual([]);
    expect(uniqueLinks([grant, "Hits have 5% chance to Trigger Shared"])).toEqual([]);
    expect(uniqueLinks([grant, "Trigger Sharedness Skill on Critical Hit"])).toEqual([]);
    expect(uniqueLinks([grant, "Trigger Shared Pain Skill on Critical Hit"], ["b"], "Shared Pain")).toEqual([]);
    expect(uniqueLinks([grant, "Trigger Shared Skill on Critical Hit"], ["a", "b"])).toEqual([]);
    expect(uniqueLinks([grant, "Trigger Shared Skill on Critical Hit"], [])).toEqual([]);
  });
  it("is deterministic when input record order changes", () => {
    const first = fixture();
    const second = fixture();
    second.objects.skills = [...second.objects.skills].reverse();
    second.snapshots.reverse();
    expect(buildSourceEvidenceFromData(first)).toEqual(buildSourceEvidenceFromData(second));
  });
  it("rejects malformed grant data instead of treating text as an ID list", () => {
    const input = fixture();
    input.modifiers.mod!.grants_skill_gems = "bad" as unknown as string[];
    expect(() => buildSourceEvidenceFromData(input)).toThrow();
  });
});

describe("pinned source evidence", () => {
  let result: ReturnType<typeof buildSourceEvidence>;
  let sources: ReturnType<typeof skillSourcesOf>;
  beforeAll(() => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const objects = buildObjects(set);
    result = buildSourceEvidence(set, objects);
    sources = skillSourcesOf(result, objects.skills, loadAscendancyLinks(set, objects), loadItemSources(set, new Set(objects.weaponTypes.map((type) => type.id))));
  }, 120_000);
  it("gives one source for each skill record and does not guess an item", () => {
    expect(sources.size).toBe(result.entries.filter((entry) => entry.kind === "skill").length);
    const of = (id: string) => sources.get(`Metadata/Items/${id}`);
    expect(of("Gems/SkillGemSpark")).toEqual({ kind: "gem", names: [], use: "cast" });
    expect(of("Gem/SkillGemUniqueEarthboundTriggeredSpark")).toEqual({ kind: "unique-item", names: ["Earthbound"], use: "triggered" });
    expect(of("Gem/SkillGemUniqueDuskVigilTriggeredBlazingCluster")).toEqual({ kind: "unique-item", names: ["Dusk Vigil"], use: "triggered" });
    // Earthbound also grants Lightning Bolt, but only the item text of Choir of the Storm triggers it.
    expect(of("Gem/SkillGemUniqueBreachLightningBolt")).toEqual({ kind: "unique-item", names: ["Choir of the Storm"], use: "triggered" });
    expect(of("Gems/SkillGemLightningBolt")).toEqual({ kind: "base-item", names: ["Voltaic Staff"], use: "cast" });
    expect(of("Gems/SkillGemCorpsewadeCorpseCloud")).toEqual({ kind: "unique-item", names: ["Corpsewade"], use: "triggered" });
    expect(of("Gem/SkillGemAscendancyLeylines")).toEqual({ kind: "ascendancy", names: ["Infiltrator"], use: "cast" });
    // A unique modifier grants these records, but no item text proves the name.
    expect(of("Gems/UniqueSkillGemWitheringPresence2")).toEqual({ kind: "unique-item", names: [], use: "cast" });
    expect(of("Gems/SkillGemByrnabasTornadoCold")).toEqual({ kind: "unique-item", names: [], use: "triggered" });
    expect(of("Gems/SkillGemLeylines")).toEqual({ kind: "unknown", names: [], use: "cast" });
    // A unique modifier grants this triggered record. The item text has its name but no Trigger line, so it does not name the item.
    expect(of("Gem/SkillGemChaoticInfusion")).toEqual({ kind: "unique-item", names: [], use: "triggered" });
    // Lament Amulet also grants this gem. The gem comes first.
    expect(result.entries.find((entry) => entry.name === "Arcane Parry")?.sources).toContainEqual(expect.objectContaining({ kind: "base-item", grantorName: "Lament Amulet" }));
    expect(of("Gem/SkillGemArcaneParry")).toEqual({ kind: "gem", names: [], use: "unknown" });
    // The player presses this gem, but it has the trigger tag.
    expect([...sources].find(([id]) => id.endsWith("SkillGemInfernalCry"))?.[1]).toEqual({ kind: "gem", names: [], use: "unknown" });
  });
  it("records named sources while retaining the patch and acquisition uncertainty", () => {
    expect(result.hasUnverifiedPatch).toBe(true);
    const crackling = result.entries.find((entry) => entry.name === "Crackling Palm");
    expect(crackling?.sources).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "unique-item", grantorName: "Thunderfist", link: "name-match", acquisition: "unknown" })]));
    const bloodstalker = result.entries.find((entry) => entry.name === "Bloodstalker");
    expect(bloodstalker?.sources).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "ascendancy-node", grantorId: "AscendancyShadow1Notable6", acquisition: "unknown" })]));
    expect(result.entries.some((entry) => entry.kind === "support" && entry.acquisition === "unknown")).toBe(true);
    expect(result.entries.some((entry) => entry.kind === "skill" && entry.gemRecord.craftingLevel > 0 && entry.sources.some((source) => source.kind === "gem-record"))).toBe(true);
    expect(result.entries.some((entry) => entry.kind === "support" && entry.gemRecord.craftingLevel > 0 && entry.sources.some((source) => source.kind === "gem-record"))).toBe(true);
    // PoB commit 879a078b has the current gem names. Only two names differ, by one accent.
    expect(result.nameDisagreements.map((entry) => [entry.repoeName, entry.pobName])).toEqual([["Mórrigan's Insight", "Morrigan's Insight"], ["Oisín's Oath", "Oisin's Oath"]]);
    // The pinned data has grants with a tag prefix. A name with two records stays a gap when no Trigger line proves the record.
    expect(result.entries.find((entry) => entry.name === "Molten Shower")?.sources).toContainEqual(expect.objectContaining({ grantorName: "Brutus' Lead Sprinkler", detail: "{tags:skill}Grants Skill: Level (1-20) Molten Shower" }));
    expect(result.gaps).toContainEqual(expect.objectContaining({ kind: "ambiguous-name", name: "Decompose", context: expect.objectContaining({ grantorName: "Cursecarver" }) }));
    expect(result.gaps.filter((gap) => gap.name === "Spark")).toEqual([]);
    expect(result.gaps.filter((gap) => gap.kind === "unparsed-grant" && gap.name.startsWith("{tags:"))).toEqual([]);
  });
});
