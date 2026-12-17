// Shared file store. File bytes live once, in data/blobs/<first 2 hex of sha256>/<sha256>.
// A blob has no extension. The code never overwrites an existing blob.
// All path rules for the store are in this one module.

import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function isSha256Hex(s: string): boolean {
  return SHA256_HEX.test(s);
}

/** The blobs folder that belongs to a snapshots folder: data/snapshots -> data/blobs. */
export function blobsDir(snapshotsDir: string): string {
  return join(dirname(resolve(snapshotsDir)), "blobs");
}

/** The blobs folder for one snapshot folder: data/snapshots/<source>/<commit> -> data/blobs. */
export function blobsDirOfSnapshot(snapDir: string): string {
  return blobsDir(dirname(dirname(resolve(snapDir))));
}

/** The path of one blob. Throws when the hash is not 64 lowercase hex characters. */
export function blobPath(blobs: string, sha256: string): string {
  if (!isSha256Hex(sha256)) throw new Error(`Not a SHA-256 hash: ${sha256}`);
  return join(blobs, sha256.slice(0, 2), sha256);
}

export function blobExists(blobs: string, sha256: string): boolean {
  return existsSync(blobPath(blobs, sha256));
}

/**
 * Check one store folder with lstat. A missing folder is fine. A link, a junction or a plain file is an error.
 * The tool never follows a link in the store, because a link can lead to a folder outside the store.
 */
export function assertPlainDir(dir: string, what: string): void {
  let st;
  try {
    st = lstatSync(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  if (st.isSymbolicLink()) {
    throw new Error(`Refused. ${what} is a symbolic link or a junction: ${dir}. The tool does not follow links. Nothing changed.`);
  }
  if (!st.isDirectory()) {
    throw new Error(`Refused. ${what} is not a plain folder: ${dir}. Nothing changed.`);
  }
}

/**
 * For an entry in a source folder: true for a plain folder, false for a plain file or other entry.
 * Throws for a link or a junction. The caller must not skip a link without a message.
 */
export function isPlainSnapshotDir(dir: string): boolean {
  const st = lstatSync(dir);
  if (st.isSymbolicLink()) {
    throw new Error(`Refused. The snapshot folder is a symbolic link or a junction: ${dir}. The tool does not follow links. Nothing changed.`);
  }
  return st.isDirectory();
}

/**
 * Check the store folders: data/snapshots, data/blobs and (when given) data/snapshots/<source>.
 * Throws when one is a link, a junction or not a plain folder.
 */
export function assertPlainStore(snapshotsDir: string, sourceId?: string): void {
  assertPlainDir(snapshotsDir, "The snapshots folder");
  assertPlainDir(blobsDir(snapshotsDir), "The blobs folder");
  if (sourceId !== undefined) assertPlainDir(join(snapshotsDir, sourceId), `The source folder "${sourceId}"`);
}

/**
 * The state of the place of one blob: "absent" or "file". Throws a clear error when the place holds
 * a folder, a link or another entry. The tool never changes such an entry.
 */
export function blobPlaceState(blobs: string, sha256: string): "absent" | "file" {
  const p = blobPath(blobs, sha256);
  assertPlainDir(dirname(p), "The blob subfolder");
  let st;
  try {
    st = lstatSync(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "absent";
    throw e;
  }
  if (st.isFile()) return "file";
  throw new Error(
    `The place of blob ${sha256} holds ${st.isDirectory() ? "a folder" : "an entry that is not a file"}: ${p}. ` +
      `Not changed. The owner must remove this entry by hand. Then run "pnpm data:repair-blob ${sha256}".`,
  );
}

/** The folder for hidden staging folders. It is the data folder, next to blobs and snapshots. */
export function stagingParent(snapshotsDir: string): string {
  return dirname(resolve(snapshotsDir));
}

/**
 * If the blob exists, check that its size equals `bytes` and return true. Throw when the size differs.
 * Return false when the blob does not exist. The code never changes an existing blob.
 */
export function checkExistingBlob(blobs: string, sha256: string, bytes: number): boolean {
  const p = blobPath(blobs, sha256);
  if (blobPlaceState(blobs, sha256) === "absent") return false;
  const size = statSync(p).size;
  if (size !== bytes) {
    throw new Error(
      `Blob ${sha256} exists with ${size} bytes. Expected ${bytes}. Not changed. The blob is corrupt. Run "pnpm data:repair-blob ${sha256}".`,
    );
  }
  return true;
}

/**
 * Put a staged file into the store with a rename. The staged file must be on the same drive.
 * - If the blob does not exist, the code renames the staged file into place.
 * - If the blob exists, the code checks that the size is the same. It never overwrites.
 * Returns true when the code added a new blob.
 */
export function placeBlob(blobs: string, sha256: string, stagedFile: string, bytes: number): boolean {
  const dest = blobPath(blobs, sha256);
  if (checkExistingBlob(blobs, sha256, bytes)) return false;
  mkdirSync(dirname(dest), { recursive: true });
  renameSync(stagedFile, dest);
  return true;
}

/** Read one blob. Returns null when it does not exist. */
export function readBlob(blobs: string, sha256: string): Buffer | null {
  if (blobPlaceState(blobs, sha256) === "absent") return null;
  return readFileSync(blobPath(blobs, sha256));
}

/** The error text for a blob that exists but has the wrong content. */
export function corruptBlobMessage(sha256: string): string {
  return (
    `Blob ${sha256} in the store is corrupt: its content does not match its hash. Not changed. ` +
    `Run "pnpm data:repair-blob ${sha256}". It replaces the blob with the upstream bytes, only if their hash matches.`
  );
}

export const PRUNE_LOCK_NAME = ".prune.lock";

/** The prune lock file: data/.prune.lock. */
export function pruneLockPath(snapshotsDir: string): string {
  return join(stagingParent(snapshotsDir), PRUNE_LOCK_NAME);
}

function describeLock(p: string): string {
  try {
    const j = JSON.parse(readFileSync(p, "utf8")) as { pid?: unknown; date?: unknown };
    return `It holds pid ${String(j.pid)} and date ${String(j.date)}.`;
  } catch {
    return "It cannot be read.";
  }
}

/**
 * Throw when the prune lock exists. pull, migrate and repair-blob call this.
 * This check leaves an existing lock in place. Prune releases its own lock when its cleanup runs.
 * A stale lock needs a manual delete after the owner checks that no prune runs.
 */
export function assertNoPruneLock(snapshotsDir: string): void {
  const p = pruneLockPath(snapshotsDir);
  if (!existsSync(p)) return;
  throw new Error(
    `A prune lock exists: ${p}. ${describeLock(p)} A prune run may be active. Do not start pull, refresh, migrate or repair-blob now. ` +
      `If no prune run is active (for example the run crashed), delete this file by hand. The tool never deletes it.`,
  );
}

/** Create the prune lock. Throws when it exists. The lock holds the pid and the date. */
export function acquirePruneLock(snapshotsDir: string, now: () => Date = () => new Date()): void {
  const p = pruneLockPath(snapshotsDir);
  mkdirSync(dirname(p), { recursive: true });
  try {
    writeFileSync(p, JSON.stringify({ pid: process.pid, date: now().toISOString() }) + "\n", { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") assertNoPruneLock(snapshotsDir);
    throw e;
  }
}

export function releasePruneLock(snapshotsDir: string): void {
  rmSync(pruneLockPath(snapshotsDir), { force: true });
}
