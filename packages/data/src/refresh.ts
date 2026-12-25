// Refresh logic for raw source snapshots.
// Find the latest upstream commit. If it is new, pull a new snapshot and write a change report.
// The code never changes an old snapshot. See docs/data/SOURCE_POLICY.md.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultSnapshotsDir,
  excludedField,
  listSnapshots,
  normaliseInclude,
  pullSource,
  repoRoot,
  resolveHead,
  sameExcluded,
  type Manifest,
  type ManifestFile,
} from "./snapshot.js";
import { findSeen } from "./seen.js";
import type { SourceConfig } from "./sources.js";

export const REPORT_VERSION = 1;

export interface SnapshotSide {
  commitSha: string;
  commitDate: string;
  files: number;
  bytes: number;
}

export interface ChangedFile {
  path: string;
  oldBytes: number;
  newBytes: number;
  oldSha256: string;
  newSha256: string;
}

export interface ManifestDiff {
  old: SnapshotSide;
  new: SnapshotSide;
  added: { path: string; bytes: number }[];
  removed: { path: string; bytes: number }[];
  changed: ChangedFile[];
  unchangedCount: number;
  /** New total bytes minus old total bytes. */
  bytesDelta: number;
}

export interface ChangeReport extends ManifestDiff {
  reportVersion: number;
  sourceId: string;
  name: string;
  repoUrl: string;
  includedPath: string | null;
  /** Paths that the tool did not download for the new snapshot. Not set means nothing was excluded. */
  excludedPaths?: string[];
  generatedAt: string;
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function side(m: Manifest): SnapshotSide {
  return {
    commitSha: m.commitSha,
    commitDate: m.commitDate,
    files: m.files.length,
    bytes: m.files.reduce((s, f) => s + f.bytes, 0),
  };
}

/**
 * Compare two manifests. The result has no clock and no randomness.
 * Each list is sorted by path (code unit order).
 */
export function diffManifests(oldM: Manifest, newM: Manifest): ManifestDiff {
  const oldMap = new Map<string, ManifestFile>(oldM.files.map((f) => [f.path, f]));
  const newMap = new Map<string, ManifestFile>(newM.files.map((f) => [f.path, f]));
  const added: ManifestDiff["added"] = [];
  const removed: ManifestDiff["removed"] = [];
  const changed: ChangedFile[] = [];
  let unchangedCount = 0;
  for (const [path, nf] of newMap) {
    const of = oldMap.get(path);
    if (of === undefined) added.push({ path, bytes: nf.bytes });
    else if (of.sha256 !== nf.sha256) {
      changed.push({
        path,
        oldBytes: of.bytes,
        newBytes: nf.bytes,
        oldSha256: of.sha256,
        newSha256: nf.sha256,
      });
    } else unchangedCount++;
  }
  for (const [path, of] of oldMap) {
    if (!newMap.has(path)) removed.push({ path, bytes: of.bytes });
  }
  const byPath = (a: { path: string }, b: { path: string }): number => compareCodeUnits(a.path, b.path);
  added.sort(byPath);
  removed.sort(byPath);
  changed.sort(byPath);
  const o = side(oldM);
  const n = side(newM);
  return { old: o, new: n, added, removed, changed, unchangedCount, bytesDelta: n.bytes - o.bytes };
}

export function buildReport(
  source: SourceConfig,
  oldM: Manifest,
  newM: Manifest,
  generatedAt: string,
): ChangeReport {
  return {
    reportVersion: REPORT_VERSION,
    sourceId: source.id,
    name: source.name,
    repoUrl: source.repoUrl,
    includedPath: source.includePath,
    ...excludedField(source.excludedPaths),
    generatedAt,
    ...diffManifests(oldM, newM),
  };
}

const MD_LIMIT = 50;

/** Short readable report. */
export function reportToMarkdown(r: ChangeReport): string {
  const lines: string[] = [];
  lines.push(`# Change report: ${r.sourceId}`, "");
  lines.push(`- Source: ${r.name}`);
  lines.push(`- Repository: ${r.repoUrl}`);
  lines.push(`- Included path: ${r.includedPath ?? "whole repository"}`);
  if (r.excludedPaths !== undefined) lines.push(`- Excluded paths: ${r.excludedPaths.join(", ")}`);
  lines.push(`- Generated at: ${r.generatedAt}`);
  lines.push(`- Old commit: ${r.old.commitSha} (${r.old.commitDate})`);
  lines.push(`- New commit: ${r.new.commitSha} (${r.new.commitDate})`);
  lines.push("");
  lines.push("| | Old | New |", "|---|---|---|");
  lines.push(`| Files | ${r.old.files} | ${r.new.files} |`);
  lines.push(`| Bytes | ${r.old.bytes} | ${r.new.bytes} |`);
  lines.push("");
  lines.push(
    `Added: ${r.added.length}. Removed: ${r.removed.length}. Changed: ${r.changed.length}. Unchanged: ${r.unchangedCount}. Byte change: ${r.bytesDelta}.`,
  );
  const section = (title: string, items: string[]): void => {
    if (items.length === 0) return;
    lines.push("", `## ${title}`, "");
    for (const i of items.slice(0, MD_LIMIT)) lines.push(`- ${i}`);
    if (items.length > MD_LIMIT) lines.push(`- ... and ${items.length - MD_LIMIT} more. See the JSON report.`);
  };
  section("Added", r.added.map((f) => `${f.path} (${f.bytes} bytes)`));
  section("Removed", r.removed.map((f) => `${f.path} (${f.bytes} bytes)`));
  section("Changed", r.changed.map((f) => `${f.path} (${f.oldBytes} to ${f.newBytes} bytes)`));
  return lines.join("\n") + "\n";
}

export function defaultReportsDir(): string {
  return join(repoRoot(), "data", "reports");
}

export function reportBaseName(oldSha: string, newSha: string): string {
  return `${oldSha}..${newSha}`;
}

/** Write the JSON and Markdown report. Return the two paths. */
export function writeReport(
  report: ChangeReport,
  reportsDir: string = defaultReportsDir(),
): { json: string; md: string } {
  const dir = join(reportsDir, report.sourceId);
  mkdirSync(dir, { recursive: true });
  const base = reportBaseName(report.old.commitSha, report.new.commitSha);
  const json = join(dir, `${base}.json`);
  const md = join(dir, `${base}.md`);
  writeFileSync(json, JSON.stringify(report, null, 2) + "\n");
  writeFileSync(md, reportToMarkdown(report));
  return { json, md };
}

/** Read the manifest of a stored snapshot. */
export function readManifest(snapshotsDir: string, sourceId: string, sha: string): Manifest {
  return JSON.parse(readFileSync(join(snapshotsDir, sourceId, sha, "manifest.json"), "utf8")) as Manifest;
}

/** All local snapshots of a source, newest first. The code is in snapshot.ts, so pull can use it. */
export { listSnapshots };

export interface RefreshOptions {
  snapshotsDir?: string;
  reportsDir?: string;
  dryRun?: boolean;
  /** Clock for the report date and the snapshot retrieved date. Tests set it. */
  now?: () => Date;
  log?: (msg: string) => void;
  /** Resolve the latest upstream commit. Tests may replace it. */
  resolveLatest?: (repoUrl: string) => string;
}

export interface RefreshResult {
  sourceId: string;
  status: "no-change" | "no-baseline" | "would-refresh" | "refreshed";
  oldSha: string | null;
  newSha: string;
  reportJson?: string;
  reportMd?: string;
  diff?: ManifestDiff;
  /** true when the status is "no-change" because the commit is in the seen note. The code did not fetch. */
  seenCommit?: boolean;
}

export function refreshSource(source: SourceConfig, opts: RefreshOptions = {}): RefreshResult {
  const snapshotsDir = opts.snapshotsDir ?? defaultSnapshotsDir();
  const reportsDir = opts.reportsDir ?? defaultReportsDir();
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? (() => {});
  const latest = (opts.resolveLatest ?? resolveHead)(source.repoUrl);

  const local = listSnapshots(snapshotsDir, source.id);
  const newest = local[0];
  if (newest === undefined) {
    log(`${source.id}: no local snapshot. Run pull first. Nothing done.`);
    return { sourceId: source.id, status: "no-baseline", oldSha: null, newSha: latest };
  }
  if (local.some((m) => m.commitSha === latest)) {
    log(`${source.id}: no change (upstream ${latest}).`);
    return { sourceId: source.id, status: "no-change", oldSha: newest.commitSha, newSha: latest };
  }
  // A commit in the seen note gave the same content as a snapshot. Trust the note only when that snapshot is
  // still the newest one. Then the new commit would again give the same content, and the code does not fetch.
  let seen: ReturnType<typeof findSeen>;
  try {
    seen = findSeen(snapshotsDir, source.id, latest);
  } catch (e) {
    log(`${source.id}: seen note ignored: ${(e as Error).message}`);
  }
  // An entry counts only when it has the same included and excluded paths as the source config now.
  // An entry without includedPath (an old note) does not count. The code fetches again, which is safe.
  if (seen !== undefined && seen.includedPath !== normaliseInclude(source.includePath)) {
    log(`${source.id}: seen note entry ignored. Its included path differs from the source config.`);
    seen = undefined;
  }
  if (seen !== undefined && !sameExcluded(seen.excludedPaths, source.excludedPaths)) {
    log(`${source.id}: seen note entry ignored. Its excluded paths differ from the source config.`);
    seen = undefined;
  }
  if (seen !== undefined && seen.matchedSnapshot === newest.commitSha) {
    log(`${source.id}: no change (seen commit). Upstream ${latest} gave the same content as ${newest.commitSha} on ${seen.date}.`);
    return { sourceId: source.id, status: "no-change", oldSha: newest.commitSha, newSha: latest, seenCommit: true };
  }
  if (opts.dryRun === true) {
    log(`${source.id}: dry run. Would pull ${latest} and write a report against ${newest.commitSha}.`);
    return { sourceId: source.id, status: "would-refresh", oldSha: newest.commitSha, newSha: latest };
  }

  const pulled = pullSource(source, { commit: latest, snapshotsDir, now, log });
  if (pulled.status === "same") {
    // The new commit has the same files as the newest snapshot. The code made no snapshot.
    return { sourceId: source.id, status: "no-change", oldSha: newest.commitSha, newSha: latest };
  }
  const newM = readManifest(snapshotsDir, source.id, latest);
  const report = buildReport(source, newest, newM, now().toISOString());
  const paths = writeReport(report, reportsDir);
  log(`${source.id}: report written to ${paths.json}`);
  return {
    sourceId: source.id,
    status: "refreshed",
    oldSha: newest.commitSha,
    newSha: latest,
    reportJson: paths.json,
    reportMd: paths.md,
    diff: report,
  };
}
