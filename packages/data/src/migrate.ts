// Move version 1 snapshots (files/ folder) into the shared file store (data/blobs).
// Rules:
// - The version 1 manifest is the root of truth until the new manifest is in place.
// - The code never overwrites a blob. It never overwrites manifest.v1.json.
// - The code leaves files/ in place. Only --remove-legacy removes it, and only after a blob check.
// - A run that stops halfway can run again. Blobs that exist are reused.

import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  listFiles,
  readStoredFile,
  sha256Bytes,
  STAGING_PREFIX,
  verifySnapshot,
  manifestToJson,
  type Manifest,
  type ManifestFile,
} from "./snapshot.js";
import { assertNoPruneLock, assertPlainStore, blobsDir, blobPath, checkExistingBlob, isPlainSnapshotDir, placeBlob, readBlob, stagingParent } from "./store.js";

export const LEGACY_MANIFEST = "manifest.v1.json";

export interface MigrateOptions {
  snapshotsDir: string;
  dryRun?: boolean;
  removeLegacy?: boolean;
  log?: (msg: string) => void;
  /** Replaces the writer for staged blob files. Tests use it to force a failure. */
  writeFileHook?: (path: string, data: Uint8Array) => void;
  /** Replaces the free space check (bytes). Tests use it. */
  freeBytes?: () => number;
}

export interface MigrateResult {
  sourceId: string;
  commitSha: string;
  status: "migrated" | "skipped" | "dry-run" | "removed" | "failed";
  message: string;
  files: number;
  bytes: number;
  newBlobs: number;
  reusedBlobs: number;
  /** Bytes of the new blobs. This is the disk space that the run needs. */
  newBlobBytes: number;
}

const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function readManifest(snapDir: string): Manifest {
  return JSON.parse(readFileSync(join(snapDir, "manifest.json"), "utf8")) as Manifest;
}

/** Count unique blobs of a manifest: how many exist (reused) and how many are new. */
function planBlobs(
  blobs: string,
  files: ManifestFile[],
  planned: Set<string>,
): { newBlobs: number; reusedBlobs: number; newBlobBytes: number } {
  const seen = new Set<string>();
  let newBlobs = 0;
  let reusedBlobs = 0;
  let newBlobBytes = 0;
  for (const f of files) {
    if (seen.has(f.sha256)) continue;
    seen.add(f.sha256);
    // A dry run writes no blobs. A blob that an earlier snapshot of the same run adds counts as reused.
    if (planned.has(f.sha256) || checkExistingBlob(blobs, f.sha256, f.bytes)) reusedBlobs++;
    else {
      planned.add(f.sha256);
      newBlobs++;
      newBlobBytes += f.bytes;
    }
  }
  return { newBlobs, reusedBlobs, newBlobBytes };
}

function freeSpace(dir: string): number {
  const s = statfsSync(dir);
  return Number(s.bavail) * Number(s.bsize);
}

function migrateOne(
  sourceId: string,
  sha: string,
  snapDir: string,
  opts: MigrateOptions,
  planned: Set<string>,
): MigrateResult {
  const log = opts.log ?? (() => {});
  const blobs = blobsDir(opts.snapshotsDir);
  const res: MigrateResult = {
    sourceId,
    commitSha: sha,
    status: "skipped",
    message: "",
    files: 0,
    bytes: 0,
    newBlobs: 0,
    reusedBlobs: 0,
    newBlobBytes: 0,
  };
  const manifestPath = join(snapDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    res.message = "no manifest.json. Skipped.";
    return res;
  }
  const m = readManifest(snapDir);
  res.files = m.files.length;
  res.bytes = m.files.reduce((s, f) => s + f.bytes, 0);
  const isV2 = m.manifestVersion === 2;

  if (opts.removeLegacy) return removeLegacy(res, snapDir, m, blobs, opts);

  if (isV2) {
    res.message = "already version 2. Skipped.";
    return res;
  }

  // Step 1. The version 1 snapshot must verify. If not, change nothing.
  const problems = verifySnapshot(snapDir, sourceId, sha);
  if (problems.length > 0) {
    const first = problems[0]!;
    res.status = "failed";
    res.message = `version 1 snapshot does not verify (${problems.length} problem(s), first: ${first.kind} ${first.file}: ${first.detail}). Nothing changed.`;
    return res;
  }

  const plan = planBlobs(blobs, m.files, planned);
  Object.assign(res, plan);

  if (opts.dryRun) {
    res.status = "dry-run";
    res.message = `would migrate: ${res.files} files, ${res.bytes} bytes, ${plan.newBlobs} new blobs, ${plan.reusedBlobs} reused blobs, ${plan.newBlobBytes} bytes of free space needed`;
    return res;
  }

  // Free space check. Refuse when free space is less than needed plus 10 percent.
  const dataDir = stagingParent(opts.snapshotsDir);
  const free = (opts.freeBytes ?? (() => freeSpace(dataDir)))();
  const needed = Math.ceil(plan.newBlobBytes * 1.1);
  if (free < needed) {
    res.status = "failed";
    res.message = `not enough free disk space. Needed ${needed} bytes (with 10 percent margin). Free ${free} bytes. Nothing changed.`;
    return res;
  }

  // Step 2. Copy each unique file into the store.
  mkdirSync(dataDir, { recursive: true });
  const stage = mkdtempSync(join(dataDir, STAGING_PREFIX));
  try {
    // Prune checks for a staging folder after it makes the lock. Migrate checks for the lock after it makes the staging folder.
    assertNoPruneLock(opts.snapshotsDir);
    const write = opts.writeFileHook ?? writeFileSync;
    const tmpBlobs = join(stage, "blobs-tmp");
    mkdirSync(tmpBlobs, { recursive: true });
    const done = new Set<string>();
    let added = 0;
    for (const e of m.files) {
      if (done.has(e.sha256)) continue;
      done.add(e.sha256);
      const data = readStoredFile(snapDir, m, e); // checks path, hash and size of the legacy file
      if (checkExistingBlob(blobs, e.sha256, e.bytes)) {
        // Reuse. Check the content of the existing blob. Never change it.
        const old = readBlob(blobs, e.sha256);
        if (old === null || sha256Bytes(old) !== e.sha256) {
          throw new Error(`Existing blob ${e.sha256} does not match its hash. Not changed. Run verify.`);
        }
        continue;
      }
      const tmpFile = join(tmpBlobs, e.sha256);
      write(tmpFile, data);
      const back = readFileSync(tmpFile);
      if (back.length !== e.bytes || sha256Bytes(back) !== e.sha256) {
        throw new Error(`Copy check failed for ${e.path}: the staged file does not match its hash.`);
      }
      if (placeBlob(blobs, e.sha256, tmpFile, e.bytes)) added++;
    }
    res.newBlobs = added;
    res.reusedBlobs = done.size - added;

    // Step 3. Keep the old manifest as a byte copy. Never overwrite.
    const legacyPath = join(snapDir, LEGACY_MANIFEST);
    const oldBytes = readFileSync(manifestPath);
    if (existsSync(legacyPath)) {
      if (!readFileSync(legacyPath).equals(oldBytes)) {
        throw new Error(`${LEGACY_MANIFEST} exists and differs from manifest.json. Not changed.`);
      }
    } else {
      const stagedLegacy = join(stage, LEGACY_MANIFEST);
      writeFileSync(stagedLegacy, oldBytes);
      copyIfAbsent(stagedLegacy, legacyPath);
    }

    // The version 2 manifest. Stage it, then rename. This is the last step.
    const v2: Manifest = {
      manifestVersion: 2,
      storage: "blobs",
      ...m,
      files: [...m.files].sort((a, b) => byCodeUnits(a.path, b.path)),
    };
    v2.manifestVersion = 2;
    v2.storage = "blobs";
    const stagedManifest = join(stage, "manifest.json");
    writeFileSync(stagedManifest, manifestToJson(v2));
    renameSync(stagedManifest, manifestPath);
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  // Check the result from the blobs only.
  const after = verifySnapshot(snapDir, sourceId, sha);
  if (after.length > 0) {
    res.status = "failed";
    res.message = `version 2 snapshot does not verify (${after.length} problem(s)). ${LEGACY_MANIFEST} holds the old manifest.`;
    return res;
  }
  res.status = "migrated";
  res.message = `migrated: ${res.files} files, ${res.newBlobs} new blobs, ${res.reusedBlobs} reused blobs`;
  log(`${sourceId}/${sha}: ${res.message}`);
  return res;
}

/** Copy a staged file to dest. Throws when dest exists. */
function copyIfAbsent(src: string, dest: string): void {
  // COPYFILE_EXCL makes the copy fail when dest exists.
  copyFileSync(src, dest, 1);
}

function removeLegacy(res: MigrateResult, snapDir: string, m: Manifest, blobs: string, opts: MigrateOptions): MigrateResult {
  if (m.manifestVersion !== 2) {
    res.message = "version 1. Run migrate first. Skipped.";
    return res;
  }
  const filesDir = join(snapDir, "files");
  if (!existsSync(filesDir)) {
    res.message = "no legacy files/ folder. Skipped.";
    return res;
  }
  const problems = verifySnapshot(snapDir, m.sourceId, m.commitSha);
  if (problems.length > 0) {
    res.status = "failed";
    res.message = `version 2 snapshot does not verify (${problems.length} problem(s)). files/ not removed.`;
    return res;
  }
  // Each file in files/ must have a blob with the same content.
  const names = listFiles(filesDir, false);
  let bytes = 0;
  for (const rel of names) {
    const data = readFileSync(join(filesDir, ...rel.split("/")));
    bytes += data.length;
    const hash = sha256Bytes(data);
    const stored = existsSync(blobPath(blobs, hash)) ? readBlob(blobs, hash) : null;
    if (stored === null || stored.length !== data.length || sha256Bytes(stored) !== hash) {
      res.status = "failed";
      res.message = `files/${rel} has no matching blob. files/ not removed.`;
      return res;
    }
  }
  if (opts.dryRun) {
    res.status = "dry-run";
    res.message = `would remove files/: ${names.length} files, ${bytes} bytes`;
    return res;
  }
  if (lstatSync(filesDir).isSymbolicLink()) throw new Error("files/ is a symbolic link. Not removed.");
  rmSync(filesDir, { recursive: true, maxRetries: 5, retryDelay: 200 });
  res.status = "removed";
  res.message = `removed files/: ${names.length} files, ${bytes} bytes. ${LEGACY_MANIFEST} and blobs kept.`;
  return res;
}

/** Migrate (or remove legacy files of) all snapshots of the given sources. */
export function migrateSources(sourceIds: string[], opts: MigrateOptions): MigrateResult[] {
  assertNoPruneLock(opts.snapshotsDir); // Throws at once. A prune run may be active.
  // Refuse every link first, so a refusal happens before the code migrates any snapshot.
  for (const id of sourceIds) {
    assertPlainStore(opts.snapshotsDir, id);
    const d = join(opts.snapshotsDir, id);
    if (existsSync(d)) for (const n of readdirSync(d)) isPlainSnapshotDir(join(d, n));
  }
  const out: MigrateResult[] = [];
  const planned = new Set<string>();
  for (const id of sourceIds) {
    assertPlainStore(opts.snapshotsDir, id);
    const dir = join(opts.snapshotsDir, id);
    if (!existsSync(dir)) continue;
    for (const sha of readdirSync(dir).sort(byCodeUnits)) {
      const snapDir = join(dir, sha);
      if (!isPlainSnapshotDir(snapDir)) continue;
      let r: MigrateResult;
      try {
        r = migrateOne(id, sha, snapDir, opts, planned);
      } catch (e) {
        r = {
          sourceId: id,
          commitSha: sha,
          status: "failed",
          message: `stopped: ${(e as Error).message}. A new run can finish it.`,
          files: 0,
          bytes: 0,
          newBlobs: 0,
          reusedBlobs: 0,
          newBlobBytes: 0,
        };
      }
      out.push(r);
    }
  }
  return out;
}

/** Print the results and return an exit code. */
export function reportMigration(results: MigrateResult[], dryRun: boolean, print: (s: string) => void): number {
  if (results.length === 0) {
    print("No snapshots found. Nothing was migrated.");
    return 1;
  }
  let failed = 0;
  for (const r of results) {
    if (r.status === "failed") failed++;
    print(`${r.status.toUpperCase().padEnd(8)} ${r.sourceId}/${r.commitSha}: ${r.message}`);
  }
  const sum = (f: (r: MigrateResult) => number): number => results.reduce((s, r) => s + f(r), 0);
  print(
    `${dryRun ? "Dry run total" : "Total"}: ${results.length} snapshot(s), ${failed} failed, ` +
      `${sum((r) => r.files)} files, ${sum((r) => r.bytes)} bytes, ` +
      `${sum((r) => r.newBlobs)} new blobs, ${sum((r) => r.reusedBlobs)} reused blobs.`,
  );
  return failed > 0 ? 1 : 0;
}
