import { beforeAll, describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotSetFile } from "./set.js";
import { buildSourceEvidence, buildSourceEvidenceFromData, type SourceEvidenceInput } from "./skill-sources.js";

const snapshot = (sourceId: string) => ({ sourceId, commit: "a".repeat(40), patchVerified: false });
const fixture = (): SourceEvidenceInput => ({
  objects: {
    skills: [
      ...["a", "b", "c"].map((id) => ({ id, displayName: id === "c" ? "Unique Skill" : "Shared", craftingLevel: 0, releaseState: "released", isUnique: false, grantsSkills: [] })),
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
  beforeAll(() => { result = buildSourceEvidence(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true })); }, 120_000);
  it("records named sources while retaining the patch and acquisition uncertainty", () => {
    expect(result.hasUnverifiedPatch).toBe(true);
    const crackling = result.entries.find((entry) => entry.name === "Crackling Palm");
    expect(crackling?.sources).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "unique-item", grantorName: "Thunderfist", link: "name-match", acquisition: "unknown" })]));
    const bloodstalker = result.entries.find((entry) => entry.name === "Bloodstalker");
    expect(bloodstalker?.sources).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "ascendancy-node", grantorId: "AscendancyShadow1Notable6", acquisition: "unknown" })]));
    expect(result.entries.some((entry) => entry.kind === "support" && entry.acquisition === "unknown")).toBe(true);
    expect(result.entries.some((entry) => entry.kind === "skill" && entry.gemRecord.craftingLevel > 0 && entry.sources.some((source) => source.kind === "gem-record"))).toBe(true);
    expect(result.entries.some((entry) => entry.kind === "support" && entry.gemRecord.craftingLevel > 0 && entry.sources.some((source) => source.kind === "gem-record"))).toBe(true);
    expect(result.nameDisagreements).toContainEqual(expect.objectContaining({ id: "Metadata/Items/Gems/SupportGemAmbush", repoeName: "Find Weakness", pobName: "Ambush" }));
  });
});
