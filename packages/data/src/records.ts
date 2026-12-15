// Sidecar records. One mutable JSON file for each snapshot: data/records/<source-id>/<commit>.json.
// The record holds the patch, the validation summary, the reviewer and notes.
// The manifest stays unchanged. The loader reads the patch from a record. A record file that is not valid refuses the load.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { Manifest, ManifestFile } from "./snapshot.js";
import { assertPlainDir, stagingParent } from "./store.js";

export const RECORD_VERSION = 1;

const sha40 = z.string().regex(/^[0-9a-f]{40}$/, "expected a full 40-character lowercase SHA");

export const recordSchema = z
  .object({
    sourceId: z.string().min(1),
    commit: sha40,
    recordVersion: z.number().int().min(1),
    /** The game patch text from the patch file of the snapshot. null means unknown. */
    patch: z.string().min(1).nullable(),
    /** The file and the text that gave the patch. null when the patch is null. */
    patchSource: z.object({ path: z.string().min(1), text: z.string() }).strict().nullable(),
    validation: z
      .object({
        checkedAt: z.string().min(1),
        checkerVersion: z.string().min(1),
        /** Counts for all files, including files that have no schema. */
        summary: z
          .object({
            ok: z.number().int().min(0),
            fail: z.number().int().min(0),
            quarantined: z.number().int().min(0),
            noSchema: z.number().int().min(0),
          })
          .strict(),
        /** One entry for each file that has a schema or is quarantined. Files with no schema are only counted. */
        files: z.array(
          z
            .object({
              path: z.string().min(1),
              status: z.enum(["ok", "fail", "quarantined"]),
              issueCount: z.number().int().min(0),
            })
            .strict(),
        ),
      })
      .strict()
      .nullable(),
    reviewer: z.object({ name: z.string().min(1), date: z.string().min(1) }).strict().nullable(),
    notes: z.string(),
  })
  .strict();

export type SnapshotRecord = z.infer<typeof recordSchema>;
export type RecordValidation = NonNullable<SnapshotRecord["validation"]>;

export interface PatchInfo {
  patch: string | null;
  patchSource: { path: string; text: string } | null;
}

export function recordsDir(snapshotsDir: string): string {
  return join(stagingParent(snapshotsDir), "records");
}

export function recordPath(snapshotsDir: string, sourceId: string, commit: string): string {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Not a full commit SHA: ${commit}`);
  if (!/^[A-Za-z0-9._-]+$/.test(sourceId) || sourceId === "." || sourceId === "..") {
    throw new Error(`Source id is not allowed: ${sourceId}`);
  }
  return join(recordsDir(snapshotsDir), sourceId, `${commit}.json`);
}

/** Refuse a records folder or a source folder in it that is a link or not a plain folder. A missing folder is fine. */
function assertPlainRecordDirs(snapshotsDir: string, sourceId: string): void {
  assertPlainDir(recordsDir(snapshotsDir), "The records folder");
  assertPlainDir(join(recordsDir(snapshotsDir), sourceId), "The records source folder");
}

/** Read the record. Returns null when no record exists. Throws when the file is not valid or a records folder is a link. */
export function readRecord(snapshotsDir: string, sourceId: string, commit: string): SnapshotRecord | null {
  const p = recordPath(snapshotsDir, sourceId, commit);
  assertPlainRecordDirs(snapshotsDir, sourceId);
  if (!existsSync(p)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    throw new Error(`Record cannot be parsed: ${p}: ${(e as Error).message}`);
  }
  const r = recordSchema.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new Error(`Record is not valid: ${p}: ${first?.path.join(".") ?? "(root)"}: ${first?.message ?? "unknown"}`);
  }
  // The record must belong to its path. No option bypasses this check.
  if (r.data.sourceId !== sourceId || r.data.commit !== commit) {
    throw new Error(
      `Record does not match its path: ${p}: it says ${r.data.sourceId}/${r.data.commit}, but the path says ${sourceId}/${commit}`,
    );
  }
  return r.data;
}

/** Write the record. The file is mutable, so the code replaces it. It writes a temp file first, then renames. */
export function writeRecord(snapshotsDir: string, record: SnapshotRecord): string {
  const parsed = recordSchema.parse(record);
  const p = recordPath(snapshotsDir, parsed.sourceId, parsed.commit);
  assertPlainRecordDirs(snapshotsDir, parsed.sourceId);
  mkdirSync(dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(parsed, null, 2) + "\n");
  renameSync(tmp, p);
  return p;
}

/** Change an existing record. Throws when the record does not exist. */
export function updateRecord(
  snapshotsDir: string,
  sourceId: string,
  commit: string,
  change: (r: SnapshotRecord) => SnapshotRecord,
): SnapshotRecord {
  const old = readRecord(snapshotsDir, sourceId, commit);
  if (old === null) throw new Error(`No record for ${sourceId}/${commit}.`);
  const next = change(old);
  writeRecord(snapshotsDir, next);
  return next;
}

export function newRecord(sourceId: string, commit: string, info: PatchInfo): SnapshotRecord {
  return {
    sourceId,
    commit,
    recordVersion: RECORD_VERSION,
    patch: info.patch,
    patchSource: info.patchSource,
    validation: null,
    reviewer: null,
    notes: "",
  };
}

/**
 * Read the patch from the patch file of a snapshot. The source names the file (patchFile).
 * No patch file in the source or in the manifest gives null. The code never guesses.
 * `readEntry` returns the checked bytes of one manifest entry.
 */
export function readPatchInfo(
  manifest: Manifest,
  patchFile: string | undefined,
  readEntry: (entry: ManifestFile) => Buffer,
): PatchInfo {
  const none: PatchInfo = { patch: null, patchSource: null };
  if (patchFile === undefined) return none;
  const entry = manifest.files.find((f) => f.path === patchFile);
  if (entry === undefined) return none;
  let text: string;
  try {
    text = readEntry(entry).toString("utf8").trim();
  } catch {
    return none;
  }
  if (text === "") return none;
  return { patch: text, patchSource: { path: patchFile, text } };
}
