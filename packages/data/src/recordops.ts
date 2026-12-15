// Record operations that need to read snapshot files: create, backfill, set reviewer, store validation.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { SnapshotCheck } from "./check.js";
import {
  newRecord,
  readPatchInfo,
  readRecord,
  updateRecord,
  writeRecord,
  type RecordValidation,
  type SnapshotRecord,
} from "./records.js";
import { listSnapshots, readStoredFile, TOOL_VERSION, type Manifest } from "./snapshot.js";
import { findSource } from "./sources.js";

/** Read the manifest of a stored snapshot. Throws when the snapshot does not exist. */
function manifestOf(snapshotsDir: string, sourceId: string, commit: string): Manifest {
  const m = listSnapshots(snapshotsDir, sourceId).find((x) => x.commitSha === commit);
  if (m === undefined) throw new Error(`No snapshot ${sourceId}/${commit}.`);
  return m;
}

/** Return the record. Make it (patch read through the store, no network) when it does not exist. */
export function ensureRecord(snapshotsDir: string, sourceId: string, commit: string): { record: SnapshotRecord; created: boolean } {
  const old = readRecord(snapshotsDir, sourceId, commit);
  if (old !== null) return { record: old, created: false };
  const m = manifestOf(snapshotsDir, sourceId, commit);
  const dir = join(snapshotsDir, sourceId, commit);
  const info = readPatchInfo(m, findSource(sourceId)?.patchFile, (e) => readStoredFile(dir, m, e));
  const record = newRecord(sourceId, commit, info);
  writeRecord(snapshotsDir, record);
  return { record, created: true };
}

export interface BackfillResult {
  sourceId: string;
  commit: string;
  status: "created" | "exists";
  patch: string | null;
}

/** Make a record for each snapshot that has none. Never changes an existing record. */
export function backfillRecords(sourceIds: string[], snapshotsDir: string): BackfillResult[] {
  const out: BackfillResult[] = [];
  for (const id of sourceIds) {
    if (!existsSync(join(snapshotsDir, id))) continue;
    for (const m of listSnapshots(snapshotsDir, id)) {
      const { record, created } = ensureRecord(snapshotsDir, id, m.commitSha);
      out.push({ sourceId: id, commit: m.commitSha, status: created ? "created" : "exists", patch: record.patch });
    }
  }
  return out;
}

/** Set the reviewer and the date. Makes the record first when it does not exist. */
export function setReviewer(snapshotsDir: string, sourceId: string, commit: string, name: string, now: Date): SnapshotRecord {
  const trimmed = name.trim();
  if (trimmed === "") throw new Error("--reviewer needs a name");
  ensureRecord(snapshotsDir, sourceId, commit);
  return updateRecord(snapshotsDir, sourceId, commit, (r) => ({
    ...r,
    reviewer: { name: trimmed, date: now.toISOString() },
  }));
}

/** The validation summary of a check result. Files with no schema are counted, not listed. */
export function validationOf(c: SnapshotCheck, now: Date): RecordValidation {
  const count = (s: string): number => c.files.filter((f) => f.status === s).length;
  return {
    checkedAt: now.toISOString(),
    checkerVersion: TOOL_VERSION,
    summary: { ok: count("ok"), fail: count("fail"), quarantined: count("quarantined"), noSchema: count("no-schema") },
    files: c.files
      .filter((f) => f.status !== "no-schema")
      .map((f) => ({ path: f.path, status: f.status as "ok" | "fail" | "quarantined", issueCount: f.issueCount })),
  };
}

/** Store the validation summary of a check in the record. Makes the record first when it does not exist. */
export function storeValidation(snapshotsDir: string, c: SnapshotCheck, now: Date): SnapshotRecord {
  ensureRecord(snapshotsDir, c.sourceId, c.commitSha);
  return updateRecord(snapshotsDir, c.sourceId, c.commitSha, (r) => ({ ...r, validation: validationOf(c, now) }));
}
