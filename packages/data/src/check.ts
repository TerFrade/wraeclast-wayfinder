// Schema check of raw snapshot files. The check only reads. It never writes.
// A schema checks the shape of fields. It does not change data.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { isQuarantined, quarantineReason } from "./quarantine.js";
import { findRule } from "./schemas/index.js";
import { defaultSnapshotsDir, readStoredFile, StoredFileError, type Manifest } from "./snapshot.js";
import { assertPlainStore, isPlainSnapshotDir } from "./store.js";

export type FileStatus = "ok" | "fail" | "no-schema" | "quarantined";

export interface FileResult {
  path: string;
  status: FileStatus;
  /** Name of the rule that ran. Not set when status is "no-schema" or "quarantined". */
  rule?: string;
  issueCount: number;
  /** The first issues only. The limit is maxIssues. */
  issues: string[];
}

export interface SnapshotCheck {
  sourceId: string;
  commitSha: string;
  files: FileResult[];
  /** Set when the snapshot cannot be read at all, for example no manifest. */
  error?: string;
  ms: number;
}

export interface CheckOptions {
  /** How many issues to keep for each file. Default 5. */
  maxIssues?: number;
}

const DEFAULT_MAX_ISSUES = 5;

function formatPath(path: ReadonlyArray<PropertyKey>): string {
  if (path.length === 0) return "(root)";
  return path.map((p) => (typeof p === "number" ? `[${p}]` : String(p))).join(".");
}

function describe(issue: z.core.$ZodIssue): string {
  return `${formatPath(issue.path)}: ${issue.message}`;
}

/** Check the content of one file against the rule for its path. */
export function checkContent(sourceId: string, relPath: string, content: string, opts: CheckOptions = {}): FileResult {
  const max = opts.maxIssues ?? DEFAULT_MAX_ISSUES;
  if (isQuarantined(sourceId, relPath)) return { path: relPath, status: "quarantined", issueCount: 0, issues: [] };
  const rule = findRule(sourceId, relPath);
  if (rule === undefined) return { path: relPath, status: "no-schema", issueCount: 0, issues: [] };
  let value: unknown;
  if (rule.format === "json") {
    try {
      value = JSON.parse(content);
    } catch (e) {
      return { path: relPath, status: "fail", rule: rule.name, issueCount: 1, issues: [`invalid JSON: ${(e as Error).message}`] };
    }
  } else {
    value = content.trim();
  }
  const parsed = rule.schema.safeParse(value);
  if (parsed.success) return { path: relPath, status: "ok", rule: rule.name, issueCount: 0, issues: [] };
  const all = parsed.error.issues;
  return {
    path: relPath,
    status: "fail",
    rule: rule.name,
    issueCount: all.length,
    issues: all.slice(0, max).map(describe),
  };
}

/** Check all files of one snapshot folder. It reads only the files that have a schema. */
export function checkSnapshotDir(snapDir: string, sourceId: string, commitSha: string, opts: CheckOptions = {}): SnapshotCheck {
  const t0 = Date.now();
  const done = (files: FileResult[], error?: string): SnapshotCheck => ({
    sourceId,
    commitSha,
    files,
    ...(error === undefined ? {} : { error }),
    ms: Date.now() - t0,
  });
  const manifestPath = join(snapDir, "manifest.json");
  if (!existsSync(manifestPath)) return done([], "manifest.json is missing");
  let manifest: Manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
  } catch (e) {
    return done([], `manifest.json cannot be parsed: ${(e as Error).message}`);
  }
  if (manifest === null || typeof manifest !== "object" || !Array.isArray(manifest.files)) {
    return done([], "manifest.json has no files array");
  }
  const files: FileResult[] = [];
  for (const f of manifest.files) {
    if (isQuarantined(sourceId, f.path)) {
      files.push({ path: f.path, status: "quarantined", issueCount: 0, issues: [] });
      continue;
    }
    if (findRule(sourceId, f.path) === undefined) {
      files.push({ path: f.path, status: "no-schema", issueCount: 0, issues: [] });
      continue;
    }
    // Read through the same function as the loader. It works for version 1 and 2 and checks the hash.
    let bytes: Buffer;
    try {
      bytes = readStoredFile(snapDir, manifest, f);
    } catch (e) {
      if (!(e instanceof StoredFileError)) throw e;
      const rule = findRule(sourceId, f.path);
      files.push({ path: f.path, status: "fail", ...(rule ? { rule: rule.name } : {}), issueCount: 1, issues: [e.message] });
      continue;
    }
    files.push(checkContent(sourceId, f.path, bytes.toString("utf8"), opts));
  }
  return done(files);
}

/** Check all stored snapshots of the given sources. */
export function checkSources(sourceIds: string[], snapshotsDir: string = defaultSnapshotsDir(), opts: CheckOptions = {}): SnapshotCheck[] {
  const out: SnapshotCheck[] = [];
  for (const id of sourceIds) {
    assertPlainStore(snapshotsDir, id);
    const dir = join(snapshotsDir, id);
    if (!existsSync(dir)) continue;
    for (const sha of readdirSync(dir).sort()) {
      const snap = join(dir, sha);
      if (!isPlainSnapshotDir(snap)) continue;
      // A folder with no manifest is reported as an error by checkSnapshotDir.
      out.push(checkSnapshotDir(snap, id, sha, opts));
    }
  }
  return out;
}

export function snapshotFailed(c: SnapshotCheck): boolean {
  return c.error !== undefined || c.files.some((f) => f.status === "fail");
}

/** Text report. One line for each file with a schema. No-schema files are grouped, unless listNoSchema is set. */
export function formatReport(c: SnapshotCheck, listNoSchema = false): string[] {
  const lines: string[] = [];
  lines.push(`${snapshotFailed(c) ? "FAIL" : "OK  "}  ${c.sourceId}/${c.commitSha}  (${c.ms} ms)`);
  if (c.error !== undefined) {
    lines.push(`  ERROR ${c.error}`);
    return lines;
  }
  const noSchema = c.files.filter((f) => f.status === "no-schema");
  const quarantined = c.files.filter((f) => f.status === "quarantined");
  let ok = 0;
  for (const f of c.files) {
    if (f.status === "ok") {
      ok++;
      lines.push(`  OK         ${f.path}  [${f.rule}]`);
    } else if (f.status === "fail") {
      lines.push(`  FAIL       ${f.path}  [${f.rule}]  ${f.issueCount} issue(s)`);
      for (const i of f.issues) lines.push(`    - ${i}`);
      if (f.issueCount > f.issues.length) lines.push(`    ... and ${f.issueCount - f.issues.length} more`);
    }
  }
  for (const f of quarantined) lines.push(`  quarantined ${f.path}  (${quarantineReason(c.sourceId, f.path) ?? "no reason"})`);
  if (listNoSchema) for (const f of noSchema) lines.push(`  no schema  ${f.path}`);
  else if (noSchema.length > 0) {
    const groups = new Map<string, number>();
    for (const f of noSchema) {
      const parts = f.path.split("/");
      const key = parts.length <= 1 ? "(root)" : parts.slice(0, Math.min(parts.length - 1, 3)).join("/");
      groups.set(key, (groups.get(key) ?? 0) + 1);
    }
    lines.push(`  no schema  ${noSchema.length} file(s), grouped by folder (use --list-no-schema for all):`);
    for (const [k, n] of [...groups].sort((a, b) => b[1] - a[1])) lines.push(`    ${String(n).padStart(6)}  ${k}`);
  }
  const failed = c.files.filter((f) => f.status === "fail").length;
  const q = quarantined.length > 0 ? `, ${quarantined.length} quarantined` : "";
  lines.push(`  summary: ${ok} OK, ${failed} FAIL${q}, ${noSchema.length} no schema`);
  return lines;
}
