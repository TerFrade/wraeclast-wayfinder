// Prune old snapshots and blobs that no snapshot lists.
// The default is a list only. The code removes nothing without apply.
// The code never touches data/records/ or data/seen/.
// Retention: keep the newest N snapshots of each source (commit date, then retrieved date, then SHA).

import { existsSync, lstatSync, readdirSync, rmdirSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { listSnapshotEntries, sortNewestFirst, STAGING_PREFIX, type Manifest } from "./snapshot.js";
import { acquirePruneLock, assertPlainDir, assertPlainStore, blobPath, blobsDir, isSha256Hex, releasePruneLock, stagingParent } from "./store.js";

export const DEFAULT_KEEP = 5;
/** The owner asked to keep 3 to 5 snapshots of each source. A lower value is refused. */
export const MIN_KEEP = 3;
/** Blobs per delete batch. The code checks for a staging folder before each batch. */
export const BLOB_BATCH = 100;

export interface PruneSnapshot {
  sourceId: string;
  commit: string;
  commitDate: string;
  retrievedAt: string;
  dir: string;
}

export interface PrunePlan {
  keep: number;
  /** Snapshots to remove: all but the newest N of each chosen source. */
  remove: PruneSnapshot[];
  /** Number of snapshots kept in the chosen sources. */
  keptCount: number;
  /** Blobs that no remaining manifest lists. */
  blobs: { sha256: string; bytes: number }[];
  blobBytes: number;
  /** Entries in the blobs folder that are not blobs. The code never removes them. */
  unknownBlobEntries: string[];
  /** Reasons why apply is refused. Empty means apply is allowed. */
  blockers: string[];
}

export interface PruneOptions {
  snapshotsDir: string;
  keep?: number;
  /** All source ids that exist in the store. Needed to find every manifest that still lists a blob. */
  allSourceIds: string[];
}

function sourceDirs(snapshotsDir: string): string[] {
  if (!existsSync(snapshotsDir)) return [];
  // A link counts as a source folder here. The check in listSnapshotEntries then refuses it.
  return readdirSync(snapshotsDir).filter((n) => {
    const st = lstatSync(join(snapshotsDir, n));
    return st.isDirectory() || st.isSymbolicLink();
  });
}

/** One message for each staging folder in the data folder. */
function stagingBlockers(snapshotsDir: string): string[] {
  const data = stagingParent(snapshotsDir);
  const out: string[] = [];
  if (existsSync(data)) {
    for (const n of readdirSync(data)) {
      if (n.startsWith(STAGING_PREFIX)) out.push(`Staging folder ${n} exists. A run may be active or may have stopped. Not pruning.`);
    }
  }
  return out;
}

/** The snapshot folder must be snapshots/<id>/<40 hex> and a direct child of the source folder. */
function checkSnapshotDir(root: string, s: PruneSnapshot): void {
  const ok =
    /^[0-9a-f]{40}$/.test(s.commit) &&
    basename(resolve(s.dir)) === s.commit &&
    resolve(dirname(resolve(s.dir))) === resolve(root, s.sourceId) &&
    resolve(s.dir) === resolve(root, s.sourceId, s.commit);
  if (!ok) throw new Error(`Prune refused. The snapshot folder is not snapshots/${s.sourceId}/<commit>: ${s.dir}. Nothing removed.`);
}

/** Every blob in the store. Names that are not a blob path go to `unknown`. */
function scanBlobs(blobs: string): { found: { sha256: string; bytes: number }[]; unknown: string[] } {
  const found: { sha256: string; bytes: number }[] = [];
  const unknown: string[] = [];
  if (!existsSync(blobs)) return { found, unknown };
  for (const d of readdirSync(blobs)) {
    const dp = join(blobs, d);
    if (!/^[0-9a-f]{2}$/.test(d) || !lstatSync(dp).isDirectory()) {
      unknown.push(d);
      continue;
    }
    for (const f of readdirSync(dp)) {
      const fp = join(dp, f);
      if (!isSha256Hex(f) || f.slice(0, 2) !== d || !lstatSync(fp).isFile()) {
        unknown.push(`${d}/${f}`);
        continue;
      }
      found.push({ sha256: f, bytes: statSync(fp).size });
    }
  }
  return { found, unknown };
}

/**
 * Make the prune plan. It reads only.
 * `chosen` are the source ids to prune. The other sources keep all snapshots, and their blobs stay.
 */
export function planPrune(chosen: string[], opts: PruneOptions): PrunePlan {
  const keep = opts.keep ?? DEFAULT_KEEP;
  if (!Number.isInteger(keep) || keep < MIN_KEEP) throw new Error(`--keep needs a whole number of ${MIN_KEEP} or more`);
  const root = opts.snapshotsDir;
  // Refuse a linked snapshots folder or blobs folder. listSnapshotEntries checks each source folder.
  assertPlainStore(root);
  const remove: PruneSnapshot[] = [];
  const kept: Manifest[] = [];
  const blockers: string[] = [];
  let keptCount = 0;

  const ids = new Set([...opts.allSourceIds, ...sourceDirs(root)]);
  const perSource = new Map<string, { manifest: Manifest; dir: string }[]>();
  for (const id of [...ids].sort()) {
    const valid: { manifest: Manifest; dir: string }[] = [];
    for (const e of listSnapshotEntries(root, id)) {
      if (e.manifest === null) blockers.push(`Bad manifest, plan refused: ${e.problem ?? e.manifestPath}`);
      else valid.push({ manifest: e.manifest, dir: e.dir });
    }
    perSource.set(id, valid);
  }
  // One bad manifest refuses the whole plan. The code then lists no removal.
  if (blockers.length > 0) return { keep, remove: [], keptCount: 0, blobs: [], blobBytes: 0, unknownBlobEntries: [], blockers };

  for (const id of [...ids].sort()) {
    const dirOf = new Map(perSource.get(id)!.map((x) => [x.manifest.commitSha, x.dir]));
    const all = sortNewestFirst(perSource.get(id)!.map((x) => x.manifest)); // newest first
    // Fewer than keep+1 snapshots: nothing to remove.
    const cut = chosen.includes(id) && all.length > keep ? keep : all.length;
    kept.push(...all.slice(0, cut));
    if (chosen.includes(id)) keptCount += cut;
    for (const m of all.slice(cut)) {
      remove.push({ sourceId: id, commit: m.commitSha, commitDate: m.commitDate, retrievedAt: m.retrievedAt, dir: dirOf.get(m.commitSha)! });
    }
    // Any version 1 snapshot that is not migrated makes the blob list unsafe.
    for (const m of all) {
      if (m.manifestVersion !== 2) blockers.push(`${id}/${m.commitSha} is a version 1 snapshot that is not migrated. Run migrate first.`);
    }
  }

  const referenced = new Set<string>();
  for (const m of kept) for (const f of m.files) referenced.add(f.sha256);
  // A linked blob subfolder that holds a kept blob blocks the plan. Prune does not touch it, but the owner must know.
  const badPrefix = new Set<string>();
  for (const h of referenced) {
    const pre = h.slice(0, 2);
    if (badPrefix.has(pre)) continue;
    try {
      assertPlainDir(join(blobsDir(root), pre), "The blob subfolder");
    } catch (e) {
      badPrefix.add(pre);
      blockers.push(`A kept manifest lists a blob in a bad blob subfolder. ${(e as Error).message}`);
    }
  }
  const { found, unknown } = scanBlobs(blobsDir(root));
  const blobs = found.filter((b) => !referenced.has(b.sha256)).sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));

  // A staging folder can mean a pull or migrate is running. Its new blobs have no manifest yet.
  blockers.push(...stagingBlockers(root));

  return {
    keep,
    remove,
    keptCount,
    blobs,
    blobBytes: blobs.reduce((s, b) => s + b.bytes, 0),
    unknownBlobEntries: unknown,
    blockers,
  };
}

export interface PruneApplyResult {
  removedSnapshots: PruneSnapshot[];
  removedBlobs: number;
  removedBlobBytes: number;
}

/**
 * Remove the planned snapshots and blobs. Throws and removes nothing when the plan has blockers.
 * It makes the plan again, so a changed store gives a new plan. It checks that no kept manifest lists a blob that it removes.
 */
export function applyPrune(chosen: string[], opts: PruneOptions, log: (m: string) => void = () => {}): PruneApplyResult {
  const root = opts.snapshotsDir;
  // The lock stops pull and migrate during the run. A lock that exists stops this run.
  acquirePruneLock(root);
  try {
    const plan = planPrune(chosen, opts);
    if (plan.blockers.length > 0) throw new Error(`Prune refused. ${plan.blockers.join(" ")}`);
    for (const s of plan.remove) checkSnapshotDir(root, s);

    // Check: no remaining manifest lists a blob that the code removes.
    const removeDirs = new Set(plan.remove.map((s) => resolve(s.dir)));
    const stillListed = new Set<string>();
    for (const id of new Set([...opts.allSourceIds, ...sourceDirs(root)])) {
      for (const e of listSnapshotEntries(root, id)) {
        if (e.manifest === null) throw new Error(`Prune stopped. Bad manifest: ${e.problem ?? e.manifestPath}. Nothing removed.`);
        if (removeDirs.has(resolve(e.dir))) continue;
        for (const f of e.manifest.files) stillListed.add(f.sha256);
      }
    }
    const clash = plan.blobs.find((b) => stillListed.has(b.sha256));
    if (clash !== undefined) throw new Error(`Prune stopped. A kept manifest lists blob ${clash.sha256}. Nothing removed.`);

    // Snapshots first (the manifest goes with the folder). A stop halfway leaves only unlisted blobs.
    // Before each removal the code checks the store again. A folder that became a link stops the run at once.
    const removedSnapshots: PruneSnapshot[] = [];
    const blobs = blobsDir(root);
    let removedBlobs = 0;
    let removedBlobBytes = 0;
    try {
      for (const s of plan.remove) {
        assertPlainStore(root, s.sourceId);
        checkSnapshotDir(root, s);
        const st = lstatSync(s.dir);
        if (st.isSymbolicLink() || !st.isDirectory()) {
          throw new Error(`The snapshot folder is a link or not a plain folder: ${s.dir}.`);
        }
        rmSync(s.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        removedSnapshots.push(s);
        log(`removed snapshot ${s.sourceId}/${s.commit}`);
      }
      for (let i = 0; i < plan.blobs.length; i += BLOB_BATCH) {
        // A run that makes a staging folder after the plan can add blobs that it reuses. Stop at once.
        const now = stagingBlockers(root);
        if (now.length > 0) throw new Error(`Prune stopped before a blob batch. ${now.join(" ")}`);
        assertPlainStore(root);
        for (const b of plan.blobs.slice(i, i + BLOB_BATCH)) {
          const file = blobPath(blobs, b.sha256);
          const d = join(blobs, b.sha256.slice(0, 2));
          assertPlainDir(d, "The blob subfolder");
          if (!lstatSync(file).isFile()) throw new Error(`The blob is not a regular file: ${file}.`);
          rmSync(file, { force: true });
          removedBlobs++;
          removedBlobBytes += b.bytes;
          // Remove the two-character folder when it is empty.
          try {
            if (readdirSync(d).length === 0) rmdirSync(d);
          } catch {
            /* The folder is gone or not empty. Nothing to do. */
          }
        }
      }
    } catch (e) {
      const names = removedSnapshots.map((x) => `${x.sourceId}/${x.commit}`).join(", ");
      throw new Error(
        `${(e as Error).message} Prune stopped. Nothing more removed. Already removed: ${removedSnapshots.length} snapshot(s)` +
          `${names === "" ? "" : ` (${names})`} and ${removedBlobs} blob(s). The kept data is complete.`,
      );
    }
    return { removedSnapshots, removedBlobs, removedBlobBytes };
  } finally {
    releasePruneLock(root);
  }
}

/** Text lines for the list-only output. */
export function formatPlan(plan: PrunePlan): string[] {
  const lines: string[] = [];
  lines.push(`Retention: keep the newest ${plan.keep} snapshot(s) of each chosen source. Kept: ${plan.keptCount}.`);
  if (plan.remove.length === 0) lines.push("Snapshots to remove: none.");
  else {
    lines.push(`Snapshots to remove: ${plan.remove.length}`);
    for (const s of plan.remove) {
      lines.push(`  ${s.sourceId}/${s.commit}  commit date ${s.commitDate}  retrieved ${s.retrievedAt}`);
    }
  }
  lines.push(`Blobs that no kept manifest lists: ${plan.blobs.length} (${plan.blobBytes} bytes).`);
  if (plan.unknownBlobEntries.length > 0) {
    lines.push(`Entries in the blobs folder that are not blobs (never removed): ${plan.unknownBlobEntries.length}.`);
  }
  for (const b of plan.blockers) lines.push(`BLOCKED: ${b}`);
  if (plan.remove.length === 0 && plan.blobs.length === 0) lines.push("Nothing to remove.");
  else if (plan.blockers.length === 0) lines.push("List only. Nothing removed. Add --apply to remove.");
  else lines.push("List only. --apply is refused until the blocks are gone.");
  return lines;
}
