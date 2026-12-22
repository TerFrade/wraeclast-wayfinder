// Source evidence only. This does not decide whether a skill can be acquired or used.
import { buildObjects } from "./objects/build.js";
import { z } from "zod";
import type { SkillObject, SourceRef, SupportObject } from "./objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "./set.js";

export const SKILL_SOURCE_EVIDENCE_VERSION = "4.1c.1";

export interface GrantEvidence {
  kind: "gem-record" | "base-item" | "item-modifier" | "unique-item" | "ascendancy-node" | "passive-node";
  grantorId: string;
  grantorName: string | null;
  // A name-based match is evidence to investigate, not an ID-level proof.
  link: "direct-id" | "name-match";
  evidence: SourceRef;
  detail: string | null;
  /** Raw source statements, not verified acquisition routes. */
  acquisitionEvidence: string[];
  acquisition: "unknown";
}

export interface SourceEvidenceEntry {
  id: string;
  name: string;
  kind: "skill" | "support";
  gemRecord: { craftingLevel: number; releaseState: string; isUnique: boolean; grantedSkillIds: string[]; isLineage: boolean | null };
  sources: GrantEvidence[];
  sourceCoverage: "incomplete";
  acquisition: "unknown";
}

export interface SourceEvidenceGap {
  kind: "ambiguous-name" | "unmatched-name" | "unresolved-id" | "unparsed-grant";
  name: string;
  candidates: string[];
  evidence: SourceRef;
  context: { kind: GrantEvidence["kind"]; grantorId: string; grantorName: string | null; detail: string | null; acquisitionEvidence: string[] };
}

export interface SourceEvidenceResult {
  schemaVersion: string;
  patch: string;
  hasUnverifiedPatch: boolean;
  snapshots: { sourceId: string; commit: string; patchVerified: boolean }[];
  entries: SourceEvidenceEntry[];
  gaps: SourceEvidenceGap[];
  nameDisagreements: { id: string; repoeName: string; pobName: string; repoe: SourceRef; pob: SourceRef }[];
}

interface BaseItem { name: string; item_class: string; release_state: string; skills_granted?: string[] | null }
interface Modifier { generation_type: string; type?: string | null; grants_skill_gems?: string[] | null }
interface TreeNode { id?: string | null; name?: string; ascendancyId?: string; grantedSkill?: { typeLine?: string } }
export interface SourceEvidenceInput {
  objects: {
    skills: Pick<SkillObject, "id" | "displayName" | "craftingLevel" | "releaseState" | "isUnique" | "grantsSkills">[];
    supports: Pick<SupportObject, "id" | "displayName" | "craftingLevel" | "releaseState" | "isUnique" | "grantsSkills" | "isLineage">[];
  };
  patch: string;
  hasUnverifiedPatch: boolean;
  snapshots: SourceEvidenceResult["snapshots"];
  baseItems: Record<string, BaseItem>;
  modifiers: Record<string, Modifier>;
  tree: { nodes: Record<string, TreeNode>; skillOverrides?: Record<string, TreeNode> };
  uniqueFiles: { file: string; records: string[] }[];
  pobGems: Record<string, { gameId: string; name?: string }>;
}

const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

/** Deterministic projection of source records; unrecognised links remain gaps. */
export function buildSourceEvidenceFromData(input: SourceEvidenceInput): SourceEvidenceResult {
  input = { ...input, baseItems: baseItemsSchema.parse(input.baseItems), modifiers: modifiersSchema.parse(input.modifiers), tree: treeSchema.parse(input.tree), pobGems: pobGemsSchema.parse(input.pobGems), uniqueFiles: uniqueFilesSchema.parse(input.uniqueFiles) };
  const refs = new Map(input.snapshots.map((s) => [s.sourceId, s.commit]));
  const ref = (sourceId: string, file: string, key: string): SourceRef => {
    const commit = refs.get(sourceId);
    if (commit === undefined) throw new Error(`Missing source snapshot: ${sourceId}`);
    return { sourceId, commit, file, key };
  };
  const entries: SourceEvidenceEntry[] = [
    ...input.objects.skills.map((s): SourceEvidenceEntry => ({ id: s.id, name: s.displayName, kind: "skill", gemRecord: { craftingLevel: s.craftingLevel, releaseState: s.releaseState, isUnique: s.isUnique, grantedSkillIds: [...s.grantsSkills], isLineage: null }, sources: [], sourceCoverage: "incomplete", acquisition: "unknown" })),
    ...input.objects.supports.map((s): SourceEvidenceEntry => ({ id: s.id, name: s.displayName, kind: "support", gemRecord: { craftingLevel: s.craftingLevel, releaseState: s.releaseState, isUnique: s.isUnique, grantedSkillIds: [...s.grantsSkills], isLineage: s.isLineage }, sources: [], sourceCoverage: "incomplete", acquisition: "unknown" })),
  ].sort((a, b) => compare(a.id, b.id));
  const byId = new Map(entries.map((e) => [e.id, e]));
  const byName = new Map<string, SourceEvidenceEntry[]>();
  for (const entry of entries) byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  const gaps: SourceEvidenceGap[] = [];
  const add = (id: string, source: Omit<GrantEvidence, "acquisition" | "acquisitionEvidence"> & { acquisitionEvidence?: string[] }) => {
    const entry = byId.get(id);
    if (entry === undefined) {
      gaps.push({ kind: "unresolved-id", name: id, candidates: [], evidence: source.evidence, context: { kind: source.kind, grantorId: source.grantorId, grantorName: source.grantorName, detail: source.detail, acquisitionEvidence: source.acquisitionEvidence ?? [] } });
      return;
    }
    entry.sources.push({ ...source, acquisitionEvidence: source.acquisitionEvidence ?? [], acquisition: "unknown" });
  };
  const nameLink = (name: string, source: Omit<GrantEvidence, "acquisition" | "acquisitionEvidence" | "link"> & { acquisitionEvidence?: string[] }) => {
    const matches = byName.get(name) ?? [];
    if (matches.length !== 1) {
      gaps.push({ kind: matches.length === 0 ? "unmatched-name" : "ambiguous-name", name, candidates: matches.map((e) => e.id).sort(compare), evidence: source.evidence, context: { kind: source.kind, grantorId: source.grantorId, grantorName: source.grantorName, detail: source.detail, acquisitionEvidence: source.acquisitionEvidence ?? [] } });
      return;
    }
    add(matches[0]!.id, { ...source, link: "name-match" });
  };
  for (const entry of entries) {
    // A gem record describes a game-data object; it does not prove a player can obtain it.
    add(entry.id, { kind: "gem-record", grantorId: entry.id, grantorName: entry.name, link: "direct-id", evidence: ref("repoe-poe2", "data/skill_gems.json", entry.id), detail: "A data record, not proof of an obtainable gem." });
  }
  for (const [id, item] of Object.entries(input.baseItems)) {
    for (const gem of item.skills_granted ?? []) add(gem, { kind: "base-item", grantorId: id, grantorName: item.name || null, link: "direct-id", evidence: ref("repoe-poe2", "data/base_items.json", id), detail: `class=${item.item_class}; release_state=${item.release_state}` });
  }
  for (const [id, mod] of Object.entries(input.modifiers)) {
    for (const gem of mod.grants_skill_gems ?? []) add(gem, { kind: "item-modifier", grantorId: id, grantorName: mod.type ?? null, link: "direct-id", evidence: ref("repoe-poe2", "data/mods.json", id), detail: `generation_type=${mod.generation_type}; item association unknown` });
  }
  for (const [section, nodes] of [["nodes", input.tree.nodes], ["skillOverrides", input.tree.skillOverrides ?? {}]] as const) {
    for (const [key, node] of Object.entries(nodes)) {
      const name = node.grantedSkill?.typeLine;
      if (!name) continue;
      nameLink(name, { kind: node.ascendancyId ? "ascendancy-node" : "passive-node", grantorId: node.id ?? key, grantorName: node.name ?? null, evidence: ref("ggg-skilltree", "data.json", `${section}.${key}`), detail: node.ascendancyId ? `ascendancyId=${node.ascendancyId}` : null });
    }
  }
  for (const { file, records } of input.uniqueFiles) {
    for (const [index, record] of records.entries()) {
      const lines = record.split("\n");
      const item = lines[0];
      if (!item) continue;
      const acquisitionEvidence = lines.filter((line) => line.startsWith("Source:") || line.startsWith("League:"));
      for (const line of lines) {
        // A {tags:...} prefix only labels the line. Version, variant and group text needs a model of item versions before it can establish a link.
        const match = /^(?:\{tags:[^{}]*\})?Grants Skill: (?:Level (?:\d+|\(\d+-\d+\)) )?(.+)$/.exec(line);
        if (!match) {
          if (line.includes("Grants Skill:")) gaps.push({ kind: "unparsed-grant", name: line, candidates: [], evidence: ref("pob-data-poe2", file, String(index)), context: { kind: "unique-item", grantorId: `${file}#${index}`, grantorName: item, detail: line, acquisitionEvidence } });
          continue;
        }
        nameLink(match[1]!, { kind: "unique-item", grantorId: `${file}#${index}`, grantorName: item, evidence: ref("pob-data-poe2", file, String(index)), detail: line, acquisitionEvidence });
      }
    }
  }
  for (const entry of entries) entry.sources.sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
  gaps.sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
  const nameDisagreements = Object.entries(input.pobGems).flatMap(([key, gem]) => {
    const entry = byId.get(gem.gameId);
    if (!entry || !gem.name || entry.name === gem.name) return [];
    return [{ id: entry.id, repoeName: entry.name, pobName: gem.name, repoe: ref("repoe-poe2", "data/skill_gems.json", entry.id), pob: ref("pob-data-poe2", "pob-data/poe2/Gems.json", key) }];
  }).sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
  return { schemaVersion: SKILL_SOURCE_EVIDENCE_VERSION, patch: input.patch, hasUnverifiedPatch: input.hasUnverifiedPatch, snapshots: [...input.snapshots].sort((a, b) => compare(a.sourceId, b.sourceId)), entries, gaps, nameDisagreements };
}

const nullableStrings = z.array(z.string()).nullable().optional();
const baseItemsSchema = z.record(z.string(), z.object({ name: z.string(), item_class: z.string(), release_state: z.string(), skills_granted: nullableStrings }));
const modifiersSchema = z.record(z.string(), z.object({ generation_type: z.string(), type: z.string().nullable().optional(), grants_skill_gems: nullableStrings }));
const nodeSchema = z.object({ id: z.string().nullable().optional(), name: z.string().optional(), ascendancyId: z.string().optional(), grantedSkill: z.object({ typeLine: z.string().optional() }).optional() });
const treeSchema = z.object({ nodes: z.record(z.string(), nodeSchema), skillOverrides: z.record(z.string(), nodeSchema).optional() });
const pobGemsSchema = z.record(z.string(), z.object({ gameId: z.string(), name: z.string().optional() }));
const uniqueFilesSchema = z.array(z.object({ file: z.string(), records: z.array(z.string()) }));

export function buildSourceEvidence(set: LoadedSnapshotSet): SourceEvidenceResult {
  const pob = set.sources.find((s) => s.sourceId === "pob-data-poe2");
  if (!pob) throw new Error("Missing source snapshot: pob-data-poe2");
  const uniqueFiles = pob.manifest.files.map((f) => f.path).filter((p) => /^pob-data\/poe2\/Uniques\/[^/]+\.json$/.test(p)).sort(compare).map((file) => {
    const records = readSnapshotJson(set, "pob-data-poe2", file);
    if (!Array.isArray(records) || !records.every((r) => typeof r === "string")) throw new Error(`Invalid unique data: ${file}`);
    return { file, records: records as string[] };
  });
  return buildSourceEvidenceFromData({
    objects: buildObjects(set), patch: set.patch, hasUnverifiedPatch: set.hasUnverifiedPatch,
    snapshots: set.sources.map(({ sourceId, commit, patchVerified }) => ({ sourceId, commit, patchVerified })),
    baseItems: baseItemsSchema.parse(readSnapshotJson(set, "repoe-poe2", "data/base_items.json")),
    modifiers: modifiersSchema.parse(readSnapshotJson(set, "repoe-poe2", "data/mods.json")),
    tree: treeSchema.parse(readSnapshotJson(set, "ggg-skilltree", "data.json")), uniqueFiles,
    pobGems: pobGemsSchema.parse(readSnapshotJson(set, "pob-data-poe2", "pob-data/poe2/Gems.json")),
  });
}
