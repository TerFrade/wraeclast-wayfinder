// Snapshot set loader. It refuses to mix source snapshots from different game patches.
// The set file (data/snapshot-set.json) names one commit for each source and one declared patch label.
// The owner chooses the patch label. The loader never guesses a patch.
// Rules (D-035): a known patch that does not match the label is always refused.
// A source with an unverified patch is refused, unless the caller sets allowUnverified.
// A record file that exists but is not valid is always refused. A missing record file means no record.
// Only loadSnapshotSet makes a set that readSnapshotFile accepts (see LOADED_SETS).

import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import { isQuarantined, quarantineReason } from "./quarantine.js";
import { readRecord, type SnapshotRecord } from "./records.js";
import { SOURCES } from "./sources.js";
import {
  defaultSnapshotsDir,
  readStoredFile,
  repoRoot,
  StoredFileError,
  verifySnapshot,
  type Manifest,
} from "./snapshot.js";
import { assertPlainDir, assertPlainStore } from "./store.js";

const sha = z.string().regex(/^[0-9a-f]{40}$/, "expected a full 40-character lowercase SHA");

export const snapshotSetConfig = z.object({
  /** Patch label chosen by the owner, for example "1.0.0". Digits and single dots only. */
  patch: z.string().regex(/^[0-9]+(\.[0-9]+)*$/, "expected a label of digits and dots, for example 1.0.0"),
  sources: z.record(
    z.string(),
    z.object({
      commit: sha,
      /** true only when the owner checked that this commit holds data of the declared patch. */
      patchVerified: z.boolean(),
    }),
  ),
});

export type SnapshotSetConfig = z.infer<typeof snapshotSetConfig>;

export interface LoadedSource {
  sourceId: string;
  commit: string;
  /** The snapshot folder. */
  dir: string;
  manifest: Manifest;
  /** The patch in the manifest. null means the manifest has no patch. */
  manifestPatch: string | null;
  /**
   * true only when the set file says patchVerified true and the source has a known patch (record or manifest).
   * false means the patch of this source is not verified.
   */
  patchVerified: boolean;
  /** The patch in the sidecar record. null means no record, no readable record, or no patch. */
  recordPatch: string | null;
  /** The file and text that gave recordPatch. null when recordPatch is null. */
  recordPatchSource: { path: string; text: string } | null;
  /** The raw patchVerified value of the set file. */
  configVerified: boolean;
}

export interface LoadedSnapshotSet {
  patch: string;
  sources: LoadedSource[];
  /** true when at least one source has patchVerified false. Callers show this to the user. */
  hasUnverifiedPatch: boolean;
  /** Warnings for the caller to show. They do not refuse the load. */
  warnings: string[];
}

/** The sets that loadSnapshotSet made. readSnapshotFile accepts only these objects. A copy or a hand-made object fails. */
const LOADED_SETS = new WeakSet<object>();

export interface LoadSetOptions {
  snapshotsDir?: string;
  /** The source ids that the set must name. Default: all ids in sources.ts. */
  requiredSources?: readonly string[];
  /** Allow a source with an unverified patch. Default false. It never allows a known patch that differs from the label. */
  allowUnverified?: boolean;
}

/**
 * true when `patch` equals `label`, or is `label` + "." + one or two numbers with a dot between them (D-035, D-122).
 * Each number is 0 or has no leading zero. "1.0.1" matches "1.0.1", "1.0.1.2" and "1.0.1.2.2".
 * It does not match "1.0.2", "1.0.10", "1.0.1a", "1.0.1.x", "1.0.1.02", "1.0.1.2.2.1" or "".
 */
export function patchMatchesLabel(label: string, patch: string): boolean {
  if (typeof label !== "string" || typeof patch !== "string") return false;
  if (label === "" || patch === "") return false;
  if (patch === label) return true;
  if (!patch.startsWith(label + ".")) return false;
  return /^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))?$/.test(patch.slice(label.length + 1));
}

/** The verdict of the patch rules for one source. */
export interface SourcePatchVerdict {
  sourceId: string;
  /** Reasons for an always-refused mismatch. Empty means no mismatch. */
  mismatches: string[];
  /** Why the patch is not verified. null means verified. */
  unverifiedReason: string | null;
}

/** Apply the patch rules to loaded sources. It reads only. Both known patches of a source (record and manifest) must match the label. */
export function judgePatches(label: string, sources: readonly LoadedSource[]): SourcePatchVerdict[] {
  return sources.map((s) => {
    const mismatches: string[] = [];
    const known: [string, string][] = [];
    if (s.recordPatch !== null) known.push(["record", s.recordPatch]);
    if (s.manifestPatch !== null) known.push(["manifest", s.manifestPatch]);
    for (const [kind, p] of known) {
      if (!patchMatchesLabel(label, p)) mismatches.push(`the ${kind} patch "${p}" does not match the declared patch "${label}"`);
    }
    let unverifiedReason: string | null = null;
    if (!s.configVerified) unverifiedReason = "the set file says patchVerified false";
    else if (known.length === 0) unverifiedReason = "the set file says patchVerified true, but the source has no known patch";
    return { sourceId: s.sourceId, mismatches, unverifiedReason };
  });
}

export class SnapshotSetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotSetError";
  }
}

export function defaultSetPath(): string {
  return join(repoRoot(), "data", "snapshot-set.json");
}

/** Read and validate the set file. */
export function readSnapshotSetFile(path: string = defaultSetPath()): SnapshotSetConfig {
  if (!existsSync(path)) throw new SnapshotSetError(`Snapshot set file is missing: ${path}`);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new SnapshotSetError(`Snapshot set file cannot be parsed: ${(e as Error).message}`);
  }
  return parseSnapshotSetConfig(raw);
}

export function parseSnapshotSetConfig(raw: unknown): SnapshotSetConfig {
  const r = snapshotSetConfig.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new SnapshotSetError(`Snapshot set config is not valid: ${first?.path.join(".") ?? "(root)"}: ${first?.message ?? "unknown"}`);
  }
  return r.data;
}

/**
 * Read the snapshots named in the config and check them. It does not apply the patch rules.
 * Throws SnapshotSetError when the config is not valid, a source is missing from the set,
 * a snapshot is missing, or a snapshot does not verify.
 */
export function inspectSnapshotSet(config: SnapshotSetConfig, opts: LoadSetOptions = {}): { patch: string; sources: LoadedSource[] } {
  const cfg = parseSnapshotSetConfig(config);
  const root = opts.snapshotsDir ?? defaultSnapshotsDir();
  const required = opts.requiredSources ?? SOURCES.map((s) => s.id);

  for (const id of required) {
    if (cfg.sources[id] === undefined) throw new SnapshotSetError(`Snapshot set does not name source "${id}".`);
  }
  for (const id of Object.keys(cfg.sources)) {
    if (!required.includes(id)) throw new SnapshotSetError(`Snapshot set names unknown source "${id}".`);
  }

  const loaded: LoadedSource[] = [];
  for (const id of required) {
    const entry = cfg.sources[id]!;
    try {
      assertPlainStore(root, id);
    } catch (e) {
      throw new SnapshotSetError((e as Error).message);
    }
    const dir = join(root, id, entry.commit);
    if (!existsSync(dir)) throw new SnapshotSetError(`Snapshot is missing: ${id}/${entry.commit}`);
    try {
      assertPlainDir(dir, "The snapshot folder");
    } catch (e) {
      throw new SnapshotSetError((e as Error).message);
    }
    const problems = verifySnapshot(dir, id, entry.commit);
    if (problems.length > 0) {
      const p = problems[0]!;
      throw new SnapshotSetError(
        `Snapshot ${id}/${entry.commit} does not verify (${problems.length} problem(s)). First: ${p.kind} ${p.file}: ${p.detail}`,
      );
    }
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
    const rawManifestPatch: unknown = manifest.patch ?? null;
    if (rawManifestPatch !== null && typeof rawManifestPatch !== "string") {
      throw new SnapshotSetError(`The manifest patch of ${id}/${entry.commit} is not text or null: ${join(dir, "manifest.json")}`);
    }
    const manifestPatch = rawManifestPatch;
    // A missing record file means no record. A record file that cannot be read or is not valid always refuses the load.
    let rec: SnapshotRecord | null;
    try {
      rec = readRecord(root, id, entry.commit);
    } catch (e) {
      throw new SnapshotSetError(`The record of ${id}/${entry.commit} cannot be used. ${(e as Error).message}`);
    }
    const rawRecordPatch: unknown = rec?.patch ?? null;
    if (rawRecordPatch !== null && typeof rawRecordPatch !== "string") {
      throw new SnapshotSetError(`The record patch of ${id}/${entry.commit} is not text or null.`);
    }
    const recordPatch = rawRecordPatch;
    loaded.push({
      sourceId: id,
      commit: entry.commit,
      dir,
      manifest,
      manifestPatch,
      patchVerified: entry.patchVerified && (recordPatch !== null || manifestPatch !== null),
      configVerified: entry.patchVerified,
      recordPatch,
      recordPatchSource: rec?.patchSource ?? null,
    });
  }
  return { patch: cfg.patch, sources: loaded };
}

/**
 * Load the snapshots named in the config. Throws SnapshotSetError when:
 * - the config is not valid, or it does not name every required source;
 * - a snapshot is missing, or does not verify against its manifest;
 * - a known patch (record or manifest) does not match the declared label. This is always refused;
 * - a source has an unverified patch and opts.allowUnverified is not true.
 *   A patch is unverified when the set file says patchVerified false, or says true but the source has no known patch.
 */
export function loadSnapshotSet(config: SnapshotSetConfig, opts: LoadSetOptions = {}): LoadedSnapshotSet {
  const { patch, sources } = inspectSnapshotSet(config, opts);
  const verdicts = judgePatches(patch, sources);

  const bad = verdicts.filter((v) => v.mismatches.length > 0);
  if (bad.length > 0) {
    const list = bad.map((v) => `source "${v.sourceId}": ${v.mismatches.join("; ")}`).join(". ");
    throw new SnapshotSetError(`Patch mixing refused. ${list}. Nothing allows this.`);
  }

  const unverified = verdicts.filter((v) => v.unverifiedReason !== null);
  if (unverified.length > 0 && opts.allowUnverified !== true) {
    const list = unverified.map((v) => `"${v.sourceId}" (${v.unverifiedReason})`).join(", ");
    throw new SnapshotSetError(
      `Patch not verified for: ${list}. To load anyway, pass allowUnverified true (command line: pnpm data:set --allow-unverified). ` +
        `To verify, check the patch of each source and set patchVerified true in data/snapshot-set.json.`,
    );
  }

  const set: LoadedSnapshotSet = { patch, sources, hasUnverifiedPatch: sources.some((s) => !s.patchVerified), warnings: patchWarnings(sources) };
  // Freeze the set, so a caller cannot swap its sources. The brand stays in LOADED_SETS.
  for (const s of set.sources) {
    Object.freeze(s.manifest.files);
    Object.freeze(s.manifest);
    if (s.recordPatchSource !== null) Object.freeze(s.recordPatchSource);
    Object.freeze(s);
  }
  Object.freeze(set.sources);
  Object.freeze(set.warnings);
  Object.freeze(set);
  LOADED_SETS.add(set);
  return set;
}

/** A warning when the sources show more than one known patch (for example 1.0.0.4 and 1.0.0.5). It reads only. */
export function patchWarnings(sources: readonly LoadedSource[]): string[] {
  const byPatch = new Map<string, string[]>();
  for (const s of sources) {
    const known: [string, string | null][] = [["record", s.recordPatch], ["manifest", s.manifestPatch]];
    for (const [kind, p] of known) {
      if (p === null) continue;
      const list = byPatch.get(p) ?? [];
      list.push(`${s.sourceId} ${kind}`);
      byPatch.set(p, list);
    }
  }
  if (byPatch.size <= 1) return [];
  const parts = [...byPatch].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([p, who]) => `${p} (${who.join(", ")})`);
  return [`The sources show different known patches: ${parts.join("; ")}. Check that the data fits together.`];
}

/**
 * Read the bytes of one file from a set that loadSnapshotSet returned. Throws SnapshotSetError when:
 * - the set did not come from loadSnapshotSet;
 * - the source is not in the set;
 * - the path is quarantined;
 * - the path is empty, absolute, or has a "." or ".." part, or leaves the files folder;
 * - the manifest does not list the path;
 * - the bytes on disk no longer match the manifest hash.
 * The path uses "/" and is relative to the files folder, in the same form as the manifest.
 */
export function readSnapshotFile(set: LoadedSnapshotSet, sourceId: string, relPath: string): Buffer {
  if (typeof set !== "object" || set === null || !LOADED_SETS.has(set)) {
    throw new SnapshotSetError("The set did not come from loadSnapshotSet. A copy or a hand-made set is not allowed.");
  }
  const src = set.sources.find((s) => s.sourceId === sourceId);
  if (src === undefined) throw new SnapshotSetError(`Source "${sourceId}" is not in the loaded set.`);
  if (isQuarantined(sourceId, relPath)) {
    throw new SnapshotSetError(`File is quarantined and must not be read: ${sourceId}/${relPath} (${quarantineReason(sourceId, relPath) ?? "no reason"})`);
  }
  const parts = relPath.split("/");
  if (relPath === "" || relPath.includes("\\") || /^[A-Za-z]:/.test(relPath) || parts.some((p) => p === "" || p === "." || p === "..")) {
    throw new SnapshotSetError(`Path is not allowed (outside the files folder): ${relPath}`);
  }
  const filesDir = resolve(src.dir, "files");
  const abs = resolve(filesDir, ...parts);
  const rel = relative(filesDir, abs);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new SnapshotSetError(`Path is not allowed (outside the files folder): ${relPath}`);
  }
  const entry = src.manifest.files.find((f) => f.path === relPath);
  if (entry === undefined) throw new SnapshotSetError(`File is not in the manifest: ${sourceId}/${relPath}`);
  // Version 1 reads files/<path>. Version 2 reads the blob. Both check the hash and size.
  try {
    return readStoredFile(src.dir, src.manifest, entry);
  } catch (e) {
    if (e instanceof StoredFileError) {
      throw new SnapshotSetError(
        e.kind === "changed"
          ? `File does not match its manifest hash: ${sourceId}/${relPath}`
          : `File cannot be read (${e.kind}): ${sourceId}/${relPath}: ${e.message}`,
      );
    }
    throw e;
  }
}

/** Read one file of a loaded set and parse it as JSON. Same rules as readSnapshotFile. */
export function readSnapshotJson(set: LoadedSnapshotSet, sourceId: string, relPath: string): unknown {
  const text = readSnapshotFile(set, sourceId, relPath).toString("utf8");
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new SnapshotSetError(`File is not valid JSON: ${sourceId}/${relPath}: ${(e as Error).message}`);
  }
}
