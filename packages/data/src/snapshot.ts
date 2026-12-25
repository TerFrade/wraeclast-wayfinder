// Pull, manifest and verify logic for raw source snapshots.
// Snapshots are immutable. The code never changes an existing snapshot.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { newRecord, readPatchInfo, writeRecord } from "./records.js";
import { addSeen } from "./seen.js";
import type { SourceConfig } from "./sources.js";
import {
  assertNoPruneLock,
  assertPlainStore,
  blobPath,
  blobPlaceState,
  blobsDir,
  blobsDirOfSnapshot,
  checkExistingBlob,
  corruptBlobMessage,
  isPlainSnapshotDir,
  isSha256Hex,
  placeBlob,
  readBlob,
  stagingParent,
} from "./store.js";

export const TOOL_VERSION = "1.0.0";

export interface ManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface Manifest {
  /** 2 means the file bytes are in the shared store (data/blobs). Not set or 1 means a files/ folder in the snapshot. */
  manifestVersion?: number;
  /** "blobs" for manifest version 2. */
  storage?: string;
  sourceId: string;
  name: string;
  repoUrl: string;
  commitSha: string;
  commitDate: string;
  retrievedAt: string;
  includedPath: string | null;
  /** Repository paths that the tool did not download and did not store. Not set means nothing was excluded. */
  excludedPaths?: string[];
  toolVersion: string;
  license: string;
  patch: string | null;
  knownGaps: string[];
  files: ManifestFile[];
}

export interface Problem {
  file: string;
  kind: "changed" | "missing" | "extra" | "manifest";
  detail: string;
}

/** Repository root, found from this file location. */
export function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
}

export function defaultSnapshotsDir(): string {
  return join(repoRoot(), "data", "snapshots");
}

export function sha256Bytes(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** List all files below dir. Paths use "/" and are sorted by code unit. Symbolic links are an error. */
export function listFiles(dir: string, skipGit: boolean): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const entry of readdirSync(abs)) {
      if (skipGit && rel === "" && entry === ".git") continue;
      const absChild = join(abs, entry);
      const relChild = rel === "" ? entry : `${rel}/${entry}`;
      const st = lstatSync(absChild);
      if (st.isSymbolicLink()) throw new Error(`Symbolic link not supported: ${relChild}`);
      if (st.isDirectory()) walk(absChild, relChild);
      else if (st.isFile()) out.push(relChild);
    }
  };
  walk(dir, "");
  return out.sort(compareCodeUnits);
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function hashFiles(dir: string, relPaths: string[]): ManifestFile[] {
  return relPaths.map((p) => {
    const data = readFileSync(join(dir, p));
    return { path: p, bytes: data.length, sha256: sha256Bytes(data) };
  });
}

function git(args: string[], cwd?: string): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Latest commit of the default branch (HEAD of the remote). */
export function resolveHead(repoUrl: string): string {
  const out = git(["ls-remote", repoUrl, "HEAD"]);
  const sha = out.split(/\s+/)[0] ?? "";
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`Cannot resolve HEAD of ${repoUrl}: "${out}"`);
  return sha;
}

export function normaliseInclude(p: string | null): string | null {
  if (p === null) return null;
  return p.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

/**
 * The excluded paths in one fixed form: "/" separators, no slash at the start or end, sorted, no duplicates.
 * Not set gives an empty list. A path with a character that has a meaning in a Git pattern is an error.
 */
export function normaliseExcluded(paths: readonly string[] | undefined): string[] {
  const out = (paths ?? []).map((raw) => {
    const p = normaliseInclude(raw)!;
    if (p.split("/").some((x) => x === "" || x === "." || x === "..") || /[*?[\]\r\n]/.test(p) || p !== p.trim()) {
      throw new Error(`Excluded path is not allowed: "${raw}"`);
    }
    return p;
  });
  return [...new Set(out)].sort(compareCodeUnits);
}

/** true when both lists exclude the same paths. The order has no meaning. Not set means nothing is excluded. */
export function sameExcluded(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  return JSON.stringify(normaliseExcluded(a)) === JSON.stringify(normaliseExcluded(b));
}

/** The excludedPaths field for a manifest, a report or a seen note. Nothing excluded gives no field. */
export function excludedField(paths: readonly string[] | undefined): { excludedPaths?: string[] } {
  const list = normaliseExcluded(paths);
  return list.length === 0 ? {} : { excludedPaths: list };
}

export function buildManifest(
  source: SourceConfig,
  commitSha: string,
  commitDate: string,
  retrievedAt: string,
  files: ManifestFile[],
  /** Set "blobs" to make a version 2 manifest. Not set makes a version 1 manifest (tests and old snapshots). */
  storage?: "blobs",
): Manifest {
  return {
    ...(storage === "blobs" ? { manifestVersion: 2, storage: "blobs" } : {}),
    sourceId: source.id,
    name: source.name,
    repoUrl: source.repoUrl,
    commitSha,
    commitDate,
    retrievedAt,
    includedPath: source.includePath,
    ...excludedField(source.excludedPaths),
    toolVersion: TOOL_VERSION,
    license: "not stated upstream",
    patch: null,
    knownGaps: [],
    files: [...files].sort((a, b) => compareCodeUnits(a.path, b.path)),
  };
}

export function manifestToJson(m: Manifest): string {
  return JSON.stringify(m, null, 2) + "\n";
}

/** Compare a snapshot folder with its manifest. */
export function verifySnapshot(snapDir: string, expectedId: string, expectedSha: string): Problem[] {
  const problems: Problem[] = [];
  const manifestPath = join(snapDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    return [{ file: "manifest.json", kind: "manifest", detail: "manifest.json is missing" }];
  }
  let m: Manifest;
  try {
    m = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
  } catch (e) {
    return [{ file: "manifest.json", kind: "manifest", detail: `cannot parse: ${(e as Error).message}` }];
  }
  if (m.sourceId !== expectedId) {
    problems.push({ file: "manifest.json", kind: "manifest", detail: `sourceId "${m.sourceId}" differs from folder "${expectedId}"` });
  }
  if (m.commitSha !== expectedSha) {
    problems.push({ file: "manifest.json", kind: "manifest", detail: `commitSha "${m.commitSha}" differs from folder "${expectedSha}"` });
  }
  if (m === null || typeof m !== "object" || !Array.isArray(m.files)) {
    problems.push({ file: "manifest.json", kind: "manifest", detail: "manifest has no files array" });
    return problems;
  }
  if (m.manifestVersion !== undefined && m.manifestVersion !== 1) {
    if (m.manifestVersion !== 2 || m.storage !== "blobs") {
      problems.push({
        file: "manifest.json",
        kind: "manifest",
        detail: `unsupported manifestVersion ${String(m.manifestVersion)} with storage ${String(m.storage)}`,
      });
      return problems;
    }
    // Version 2: each listed file must be a blob that exists and hashes to the listed value.
    // Blobs that no manifest lists are not an error here. The prune command handles them.
    const blobs = blobsDirOfSnapshot(snapDir);
    for (const f of m.files) {
      let data: Buffer | null;
      try {
        data = readBlob(blobs, f.sha256);
      } catch (e) {
        problems.push({ file: f.path, kind: "manifest", detail: (e as Error).message });
        continue;
      }
      if (data === null) {
        problems.push({ file: f.path, kind: "missing", detail: `blob ${f.sha256} is in the manifest but not in the store` });
        continue;
      }
      const hash = sha256Bytes(data);
      if (hash !== f.sha256 || data.length !== f.bytes) {
        problems.push({
          file: f.path,
          kind: "changed",
          detail: `expected ${f.bytes} bytes sha256 ${f.sha256}, found ${data.length} bytes sha256 ${hash}`,
        });
      }
    }
    return problems;
  }
  const filesDir = join(snapDir, "files");
  if (!existsSync(filesDir)) {
    problems.push({ file: "files/", kind: "manifest", detail: "files folder is missing" });
    return problems;
  }
  let actual: Set<string>;
  try {
    actual = new Set(listFiles(filesDir, false));
  } catch (e) {
    problems.push({ file: "files/", kind: "manifest", detail: (e as Error).message });
    return problems;
  }
  const listed = new Set<string>();
  for (const f of m.files) {
    listed.add(f.path);
    if (!actual.has(f.path)) {
      problems.push({ file: f.path, kind: "missing", detail: "file is in the manifest but not on disk" });
      continue;
    }
    const data = readFileSync(join(filesDir, f.path));
    const hash = sha256Bytes(data);
    if (hash !== f.sha256 || data.length !== f.bytes) {
      problems.push({
        file: f.path,
        kind: "changed",
        detail: `expected ${f.bytes} bytes sha256 ${f.sha256}, found ${data.length} bytes sha256 ${hash}`,
      });
    }
  }
  for (const p of actual) {
    if (!listed.has(p)) problems.push({ file: p, kind: "extra", detail: "file is on disk but not in the manifest" });
  }
  return problems;
}

export interface PullOptions {
  commit?: string;
  snapshotsDir?: string;
  /** Clock for the retrieved date. Tests set it. */
  now?: () => Date;
  log?: (msg: string) => void;
  /** Replaces the file writer for staged files. Tests use it to force a failure. */
  writeFileHook?: (path: string, data: Uint8Array) => void;
}

/** Name start of the hidden staging folder in the snapshots folder. */
export const STAGING_PREFIX = ".staging-";

export interface PullResult {
  sourceId: string;
  commitSha: string;
  /** "same" means the file list matches the newest snapshot. The code wrote nothing. */
  status: "created" | "exists" | "same";
  files: number;
  bytes: number;
  dir: string;
  /** Number of new blobs written. 0 for "exists" and "same". */
  newBlobs?: number;
  /** The commit of the snapshot with the same content. Set only when status is "same". */
  sameAs?: string;
}

export class StoredFileError extends Error {
  constructor(
    readonly kind: "missing" | "changed" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "StoredFileError";
  }
}

/**
 * Read the bytes of one manifest entry, for version 1 and version 2 snapshots.
 * Throws StoredFileError when the file is missing, has a bad path, or does not match the manifest hash and size.
 */
export function readStoredFile(snapDir: string, m: Manifest, entry: ManifestFile): Buffer {
  let data: Buffer | null;
  if (m.manifestVersion === 2) {
    if (m.storage !== "blobs") throw new StoredFileError("invalid", `unsupported storage ${String(m.storage)}`);
    try {
      data = readBlob(blobsDirOfSnapshot(snapDir), entry.sha256);
    } catch (e) {
      throw new StoredFileError("invalid", (e as Error).message);
    }
  } else {
    const parts = entry.path.split("/");
    if (entry.path === "" || entry.path.includes("\\") || parts.some((p) => p === "" || p === "." || p === "..")) {
      throw new StoredFileError("invalid", `path is not allowed: ${entry.path}`);
    }
    const abs = join(snapDir, "files", ...parts);
    data = existsSync(abs) ? readFileSync(abs) : null;
  }
  if (data === null) throw new StoredFileError("missing", "file is in the manifest but not on disk");
  if (sha256Bytes(data) !== entry.sha256 || data.length !== entry.bytes) {
    throw new StoredFileError("changed", "file does not match its manifest hash");
  }
  return data;
}

function sameFileList(a: ManifestFile[], b: ManifestFile[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => compareCodeUnits(x.path, y.path));
  const sb = [...b].sort((x, y) => compareCodeUnits(x.path, y.path));
  return sa.every((f, i) => f.path === sb[i]!.path && f.sha256 === sb[i]!.sha256);
}

const isoDate = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v)), "not an ISO 8601 date");
const safeRelPath = z.string().refine((p) => {
  if (p === "" || p.includes("\\") || p.startsWith("/") || /^[A-Za-z]:/.test(p)) return false;
  return p.split("/").every((x) => x !== "" && x !== "." && x !== "..");
}, "not a safe relative path");

/** The shape of a manifest (version 1 and 2). Prune uses it for every manifest that it reads. */
export const manifestSchema = z.object({
  manifestVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  storage: z.string().optional(),
  sourceId: z.string().min(1),
  name: z.string(),
  repoUrl: z.string(),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  commitDate: isoDate,
  retrievedAt: isoDate,
  includedPath: z.string().nullable(),
  excludedPaths: z.array(safeRelPath).optional(),
  toolVersion: z.string(),
  license: z.string(),
  patch: z.string().nullable(),
  knownGaps: z.array(z.string()),
  files: z.array(
    z.object({
      path: safeRelPath,
      bytes: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
});

export interface SnapshotEntry {
  sourceId: string;
  /** The real folder name. The code takes the snapshot path from this name, never from the manifest. */
  folder: string;
  dir: string;
  manifestPath: string;
  /** Set only when the manifest is valid and its commitSha equals the folder name. */
  manifest: Manifest | null;
  /** Why the entry is not valid. null when valid. The text starts with the manifest path. */
  problem: string | null;
}

/**
 * Read all snapshot folders of a source with a manifest. A folder without manifest.json is not listed.
 * Each manifest must pass the schema. The folder name must be 40 lowercase hex characters and must equal manifest commitSha.
 */
export function listSnapshotEntries(snapshotsDir: string, sourceId: string): SnapshotEntry[] {
  // A link or junction in the store can lead outside it. Refuse before any read.
  assertPlainStore(snapshotsDir, sourceId);
  const dir = join(snapshotsDir, sourceId);
  if (!existsSync(dir)) return [];
  const out: SnapshotEntry[] = [];
  for (const folder of readdirSync(dir).sort(compareCodeUnits)) {
    const snapDir = join(dir, folder);
    const st = lstatSync(snapDir);
    const manifestPath = join(snapDir, "manifest.json");
    const entry: SnapshotEntry = { sourceId, folder, dir: snapDir, manifestPath, manifest: null, problem: null };
    const fail = (why: string): SnapshotEntry => ({ ...entry, problem: `${manifestPath}: ${why}` });
    if (st.isSymbolicLink()) {
      out.push(fail("the snapshot folder is a symbolic link or a junction. The tool does not follow links"));
      continue;
    }
    if (!st.isDirectory()) continue;
    if (!existsSync(manifestPath)) continue;
    if (!/^[0-9a-f]{40}$/.test(folder)) {
      out.push(fail(`the folder name "${folder}" is not a 40-character lowercase hex commit`));
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch (e) {
      out.push(fail(`cannot parse: ${(e as Error).message}`));
      continue;
    }
    const r = manifestSchema.safeParse(raw);
    if (!r.success) {
      const i = r.error.issues[0];
      out.push(fail(`not a valid manifest: ${i?.path.join(".") ?? "(root)"}: ${i?.message ?? "unknown"}`));
      continue;
    }
    if (r.data.commitSha !== folder) {
      out.push(fail(`commitSha "${r.data.commitSha}" differs from the folder name "${folder}"`));
      continue;
    }
    if (r.data.sourceId !== sourceId) {
      out.push(fail(`sourceId "${r.data.sourceId}" differs from the source folder "${sourceId}"`));
      continue;
    }
    // The resolved path must be a direct child of snapshots/<id>.
    if (resolve(dirname(snapDir)) !== resolve(snapshotsDir, sourceId) || resolve(snapDir) !== resolve(snapshotsDir, sourceId, folder)) {
      out.push(fail("the snapshot folder is not a direct child of the source folder"));
      continue;
    }
    out.push({ ...entry, manifest: r.data as Manifest });
  }
  return out;
}

/**
 * All local manifests of a source (version 1 and 2). Newest first (commit date, then retrieved date, then SHA).
 * Throws when a manifest is not valid.
 */
export function listSnapshots(snapshotsDir: string, sourceId: string): Manifest[] {
  const out: Manifest[] = [];
  for (const e of listSnapshotEntries(snapshotsDir, sourceId)) {
    if (e.manifest === null) throw new Error(e.problem ?? "snapshot is not valid");
    out.push(e.manifest);
  }
  return sortNewestFirst(out);
}

/** Sort manifests: newest first (commit date, then retrieved date, then SHA). */
export function sortNewestFirst(list: Manifest[]): Manifest[] {
  const t = (s: string): number => Date.parse(s);
  return [...list].sort(
    (a, b) =>
      t(b.commitDate) - t(a.commitDate) ||
      t(b.retrievedAt) - t(a.retrievedAt) ||
      compareCodeUnits(b.commitSha, a.commitSha),
  );
}

function summarise(m: Manifest): { files: number; bytes: number } {
  return { files: m.files.length, bytes: m.files.reduce((s, f) => s + f.bytes, 0) };
}

interface Checkout {
  /** The folder that holds the included files. */
  sourceDir: string;
  include: string | null;
  /** Path prefix for manifest paths: "" or "<include>/". */
  prefix: string;
  commitDate: string;
}

const noFileLeftMessage = (sourceId: string, sha: string): string =>
  `${sourceId}: the excluded paths leave no file of commit ${sha}. Nothing was stored. Check the excluded paths of the source.`;

/** Fetch one commit into <tmp>/clone and check it out. The caller removes tmp. */
function checkoutCommit(source: SourceConfig, sha: string, tmp: string, log: (m: string) => void): Checkout {
  const include = normaliseInclude(source.includePath);
  const excluded = normaliseExcluded(source.excludedPaths);
  const work = join(tmp, "clone");
  mkdirSync(work);
  git(["init", "--quiet"], work);
  git(["config", "core.autocrlf", "false"], work);
  git(["config", "core.symlinks", "false"], work);
  git(["remote", "add", "origin", source.repoUrl], work);
  const fetchArgs = ["fetch", "--quiet", "--depth", "1"];
  if (excluded.length > 0) {
    // Cone mode cannot exclude a folder. With the blob filter, Git downloads only the files that the patterns select.
    const patterns = [include === null ? "/*" : `/${include}`, ...excluded.map((p) => `!/${p}`)];
    git(["sparse-checkout", "set", "--no-cone", ...patterns], work);
    fetchArgs.push("--filter=blob:none");
  } else if (include !== null) {
    git(["sparse-checkout", "set", "--cone", include], work);
    fetchArgs.push("--filter=blob:none");
  }
  fetchArgs.push("origin", sha);
  log(`${source.id}: fetching ${sha}`);
  git(fetchArgs, work);
  git(["checkout", "--quiet", "--detach", "FETCH_HEAD"], work);
  const head = git(["rev-parse", "HEAD"], work);
  if (head !== sha) throw new Error(`Fetched commit ${head} differs from requested ${sha}`);
  const commitDate = git(["show", "-s", "--format=%cI", "HEAD"], work);
  /** The commit has a file or a folder with this path. This reads only the tree and downloads no file. */
  const isInCommit = (path: string): boolean => git(["ls-tree", "--name-only", "HEAD", "--", path], work) !== "";
  for (const path of excluded) {
    if (!isInCommit(path)) log(`${source.id}: WARNING: the excluded path "${path}" matches no file of commit ${sha}. Check the excluded paths of the source.`);
  }
  const sourceDir = include === null ? work : join(work, ...include.split("/"));
  if (!existsSync(sourceDir) && include !== null && excluded.length > 0 && isInCommit(include)) throw new Error(noFileLeftMessage(source.id, sha));
  if (!existsSync(sourceDir)) throw new Error(`Included path "${include}" does not exist at commit ${sha}`);
  return { sourceDir, include, prefix: include === null ? "" : `${include}/`, commitDate };
}

export function pullSource(source: SourceConfig, opts: PullOptions = {}): PullResult {
  const log = opts.log ?? (() => {});
  const root = opts.snapshotsDir ?? defaultSnapshotsDir();
  const now = opts.now ?? (() => new Date());
  assertNoPruneLock(root);
  if (opts.commit !== undefined && !/^[0-9a-f]{40}$/.test(opts.commit)) {
    throw new Error("--commit needs a full 40-character lowercase SHA");
  }
  const sha = opts.commit ?? resolveHead(source.repoUrl);
  const finalDir = join(root, source.id, sha);

  // Check the final folder with lstat first. A link is refused with a clear message, also when the commit is the same.
  const finalExists = ((): boolean => {
    try {
      lstatSync(finalDir);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw e;
    }
  })();
  if (finalExists) {
    isPlainSnapshotDir(finalDir);
    const problems = verifySnapshot(finalDir, source.id, sha);
    if (problems.length > 0) {
      throw new Error(
        `Snapshot ${source.id}/${sha} exists but does not verify (${problems.length} problem(s)). Not changed. Run verify.`,
      );
    }
    const m = JSON.parse(readFileSync(join(finalDir, "manifest.json"), "utf8")) as Manifest;
    log(`${source.id}: snapshot for ${sha} already exists and verifies. No new snapshot.`);
    return { sourceId: source.id, commitSha: sha, status: "exists", ...summarise(m), dir: finalDir };
  }

  const tmp = mkdtempSync(join(tmpdir(), "wayfinder-pull-"));
  try {
    const { sourceDir, include, prefix, commitDate } = checkoutCommit(source, sha, tmp, log);

    const excluded = normaliseExcluded(source.excludedPaths);
    const rels = listFiles(sourceDir, include === null).filter(
      (rel) => !excluded.some((x) => prefix + rel === x || (prefix + rel).startsWith(`${x}/`)),
    );
    if (excluded.length > 0 && rels.length === 0) throw new Error(noFileLeftMessage(source.id, sha));

    // Hash all files first. Read one file at a time.
    const entries: ManifestFile[] = rels.map((rel) => {
      const data = readFileSync(join(sourceDir, ...rel.split("/")));
      return { path: prefix + rel, bytes: data.length, sha256: sha256Bytes(data) };
    });

    // Compare with the newest local snapshot of this source (version 1 or 2). Same file list: write nothing.
    const newest = listSnapshots(root, source.id)[0];
    if (newest !== undefined && sameFileList(newest.files, entries)) {
      log(`${source.id}: same content as snapshot ${newest.commitSha}`);
      // Note the commit, so refresh does not fetch it again. A failed note write does not stop the pull.
      try {
        addSeen(root, source.id, {
          commit: sha,
          matchedSnapshot: newest.commitSha,
          date: now().toISOString(),
          includedPath: normaliseInclude(source.includePath),
          ...excludedField(source.excludedPaths),
        });
      } catch (e) {
        log(`${source.id}: seen note not written: ${(e as Error).message}`);
      }
      return {
        sourceId: source.id,
        commitSha: sha,
        status: "same",
        ...summarise(newest),
        dir: join(root, source.id, newest.commitSha),
        newBlobs: 0,
        sameAs: newest.commitSha,
      };
    }

    // Stage inside the data folder (next to blobs and snapshots), so each rename stays on one drive.
    // The staging folder name starts with ".staging-". verify and check read only source folders, so they ignore it.
    // A failed run removes the staging folder. It leaves no manifest, so it leaves no snapshot.
    // It can leave blobs that no manifest lists. The prune command handles those.
    const blobs = blobsDir(root);
    mkdirSync(stagingParent(root), { recursive: true });
    const stage = mkdtempSync(join(stagingParent(root), STAGING_PREFIX));
    try {
      // Prune checks for a staging folder after it makes the lock. The pull checks for the lock after it makes the staging folder.
      // So at least one of the two runs sees the other.
      assertNoPruneLock(root);
      const write = opts.writeFileHook ?? writeFileSync;
      const tmpBlobs = join(stage, "blobs-tmp");
      mkdirSync(tmpBlobs, { recursive: true });
      const done = new Set<string>();
      let newBlobs = 0;
      for (const e of entries) {
        if (done.has(e.sha256)) continue;
        done.add(e.sha256);
        const data = readFileSync(join(sourceDir, ...e.path.slice(prefix.length).split("/")));
        if (sha256Bytes(data) !== e.sha256 || data.length !== e.bytes) throw new Error(`File changed while pulling: ${e.path}`);
        if (checkExistingBlob(blobs, e.sha256, e.bytes)) {
          // Reuse only a blob with the right content. Never overwrite it.
          const old = readBlob(blobs, e.sha256);
          if (old === null || sha256Bytes(old) !== e.sha256) throw new Error(corruptBlobMessage(e.sha256));
          continue;
        }
        const tmpFile = join(tmpBlobs, e.sha256);
        write(tmpFile, data);
        if (placeBlob(blobs, e.sha256, tmpFile, e.bytes)) newBlobs++;
      }
      // The manifest is the last thing the code writes. A snapshot exists only when its manifest exists.
      const manifest = buildManifest(source, sha, commitDate, now().toISOString(), entries, "blobs");
      const stageSnap = join(stage, "snapshot");
      mkdirSync(stageSnap);
      writeFileSync(join(stageSnap, "manifest.json"), manifestToJson(manifest));
      mkdirSync(dirname(finalDir), { recursive: true });
      renameSync(stageSnap, finalDir);
      // The sidecar record holds the patch. A failed record write does not undo the snapshot.
      // The records backfill command can make the record later.
      try {
        const info = readPatchInfo(manifest, source.patchFile, (e) => readStoredFile(finalDir, manifest, e));
        writeRecord(root, newRecord(source.id, sha, info));
      } catch (e) {
        log(`${source.id}: record not written: ${(e as Error).message}. Run records backfill.`);
      }
      log(`${source.id}: created ${finalDir} (${newBlobs} new blob(s))`);
      return { sourceId: source.id, commitSha: sha, status: "created", ...summarise(manifest), dir: finalDir, newBlobs };
    } finally {
      // The staging folder is always removed, on success and on failure.
      rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

export interface VerifyResult {
  sourceId: string;
  commitSha: string;
  problems: Problem[];
}

/** Verify all stored snapshots of the given sources. */
export function verifySources(sourceIds: string[], snapshotsDir: string = defaultSnapshotsDir()): VerifyResult[] {
  const results: VerifyResult[] = [];
  for (const id of sourceIds) {
    assertPlainStore(snapshotsDir, id);
    const dir = join(snapshotsDir, id);
    if (!existsSync(dir)) continue;
    for (const sha of readdirSync(dir).sort(compareCodeUnits)) {
      const snap = join(dir, sha);
      if (!isPlainSnapshotDir(snap)) continue;
      results.push({ sourceId: id, commitSha: sha, problems: verifySnapshot(snap, id, sha) });
    }
  }
  return results;
}

export interface RepairResult {
  sha256: string;
  /** "ok": the blob is fine, nothing done. "restored": the blob was missing. "replaced": the blob was corrupt. */
  status: "ok" | "restored" | "replaced";
  sourceId: string;
  commitSha: string;
  path: string;
}

/**
 * Put back one blob. The code finds a snapshot that lists the hash, fetches that commit again and takes the file.
 * It writes the blob only when the fetched bytes have the hash. It never writes other bytes.
 * A corrupt blob is moved into the staging folder first, then the new blob is renamed into place.
 */
export function repairBlob(
  sha256: string,
  sources: readonly SourceConfig[],
  opts: { snapshotsDir?: string; log?: (msg: string) => void } = {},
): RepairResult {
  const log = opts.log ?? (() => {});
  const root = opts.snapshotsDir ?? defaultSnapshotsDir();
  if (!isSha256Hex(sha256)) throw new Error("repair-blob needs a SHA-256 hash: 64 lowercase hex characters");
  assertNoPruneLock(root);

  let found: { source: SourceConfig; manifest: Manifest; entry: ManifestFile } | undefined;
  let firstProblem: string | null = null;
  for (const source of sources) {
    for (const e of listSnapshotEntries(root, source.id)) {
      if (e.problem !== null && firstProblem === null) firstProblem = e.problem;
      const entry = e.manifest?.files.find((f) => f.sha256 === sha256);
      if (e.manifest !== null && entry !== undefined) {
        found = { source, manifest: e.manifest, entry };
        break;
      }
    }
    if (found !== undefined) break;
  }
  if (found === undefined) {
    // A snapshot with a problem can hide the blob. Report the problem first.
    if (firstProblem !== null) {
      throw new Error(`No valid snapshot lists blob ${sha256}. A snapshot has a problem, so the list can be incomplete. ${firstProblem}. Nothing changed.`);
    }
    throw new Error(`No snapshot lists blob ${sha256}. Nothing to repair.`);
  }
  const { source, manifest, entry } = found;
  const base = { sha256, sourceId: source.id, commitSha: manifest.commitSha, path: entry.path };

  const blobs = blobsDir(root);
  const dest = blobPath(blobs, sha256);
  const present = blobPlaceState(blobs, sha256) === "file"; // throws a clear error when the place holds a folder
  if (present) {
    const cur = readFileSync(dest);
    if (sha256Bytes(cur) === sha256 && cur.length === entry.bytes) {
      log(`Blob ${sha256} is fine. Nothing done.`);
      return { ...base, status: "ok" };
    }
  }

  const tmp = mkdtempSync(join(tmpdir(), "wayfinder-repair-"));
  try {
    // Fetch with the included and excluded paths of the manifest, not the ones in the current source config.
    const fetchSource: SourceConfig = {
      ...source,
      includePath: manifest.includedPath,
      excludedPaths: manifest.excludedPaths ?? [],
    };
    const { sourceDir, prefix } = checkoutCommit(fetchSource, manifest.commitSha, tmp, log);
    const rel = entry.path.startsWith(prefix) ? entry.path.slice(prefix.length) : entry.path;
    const abs = join(sourceDir, ...rel.split("/"));
    if (!existsSync(abs)) throw new Error(`The fetched commit has no file ${entry.path}. Blob not changed.`);
    const data = readFileSync(abs);
    if (sha256Bytes(data) !== sha256 || data.length !== entry.bytes) {
      throw new Error(`The fetched file ${entry.path} does not have hash ${sha256}. Blob not changed.`);
    }
    mkdirSync(stagingParent(root), { recursive: true });
    const stage = mkdtempSync(join(stagingParent(root), STAGING_PREFIX));
    try {
      assertNoPruneLock(root);
      const staged = join(stage, "new-blob");
      writeFileSync(staged, data);
      mkdirSync(dirname(dest), { recursive: true });
      if (present) renameSync(dest, join(stage, "corrupt-blob")); // keep the bad bytes until the end of the run
      renameSync(staged, dest);
    } finally {
      rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    log(`Blob ${sha256} ${present ? "replaced" : "restored"}.`);
    return { ...base, status: present ? "replaced" : "restored" };
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
