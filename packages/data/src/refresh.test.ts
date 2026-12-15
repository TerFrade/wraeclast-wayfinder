import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildReport,
  diffManifests,
  listSnapshots,
  refreshSource,
  reportToMarkdown,
} from "./refresh.js";
import { buildManifest, pullSource, type Manifest, type ManifestFile } from "./snapshot.js";
import type { SourceConfig } from "./sources.js";

const src: SourceConfig = { id: "t", name: "T", repoUrl: "x", includePath: null };
const f = (path: string, bytes: number, sha256: string): ManifestFile => ({ path, bytes, sha256 });
const mf = (sha: string, date: string, files: ManifestFile[]): Manifest =>
  buildManifest(src, sha, date, "2026-01-01T00:00:00.000Z", files);

describe("diffManifests", () => {
  const oldM = mf("a".repeat(40), "2026-01-01T00:00:00+00:00", [
    f("keep.txt", 10, "h1"),
    f("edit.txt", 20, "h2"),
    f("gone.txt", 30, "h3"),
  ]);
  const newM = mf("b".repeat(40), "2026-02-01T00:00:00+00:00", [
    f("keep.txt", 10, "h1"),
    f("edit.txt", 25, "h2b"),
    f("zed.txt", 5, "h4"),
    f("new.txt", 7, "h5"),
  ]);

  it("finds added, removed, changed and unchanged files", () => {
    const d = diffManifests(oldM, newM);
    expect(d.added).toEqual([
      { path: "new.txt", bytes: 7 },
      { path: "zed.txt", bytes: 5 },
    ]);
    expect(d.removed).toEqual([{ path: "gone.txt", bytes: 30 }]);
    expect(d.changed).toEqual([
      { path: "edit.txt", oldBytes: 20, newBytes: 25, oldSha256: "h2", newSha256: "h2b" },
    ]);
    expect(d.unchangedCount).toBe(1);
    expect(d.old).toMatchObject({ commitSha: "a".repeat(40), files: 3, bytes: 60 });
    expect(d.new).toMatchObject({ commitSha: "b".repeat(40), files: 4, bytes: 47 });
    expect(d.bytesDelta).toBe(-13);
  });

  it("reports nothing for identical manifests", () => {
    const d = diffManifests(oldM, oldM);
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
    expect(d.changed).toEqual([]);
    expect(d.unchangedCount).toBe(3);
    expect(d.bytesDelta).toBe(0);
  });

  it("sorts by code unit and ignores input order", () => {
    const shuffled: Manifest = { ...newM, files: [...newM.files].reverse() };
    const a = diffManifests(oldM, newM);
    const b = diffManifests(oldM, shuffled);
    expect(b).toEqual(a);
    const m2 = mf("c".repeat(40), "2026-03-01T00:00:00+00:00", [f("B", 1, "x"), f("a", 1, "y"), f("A", 1, "z")]);
    const m1 = mf("d".repeat(40), "2026-03-01T00:00:00+00:00", []);
    expect(diffManifests(m1, m2).added.map((x) => x.path)).toEqual(["A", "B", "a"]);
  });

  it("makes the same report apart from the generated date", () => {
    const r1 = buildReport(src, oldM, newM, "2026-05-01T00:00:00.000Z");
    const r2 = buildReport(src, oldM, newM, "2026-06-01T00:00:00.000Z");
    expect({ ...r1, generatedAt: "" }).toEqual({ ...r2, generatedAt: "" });
    expect(reportToMarkdown(r1)).toContain("Added: 2. Removed: 1. Changed: 1. Unchanged: 1.");
  });
});

describe("refreshSource on a local git repository", () => {
  let tmp: string;
  let repo: string;
  let snaps: string;
  let reports: string;
  let sha1: string;
  let source: SourceConfig;
  const git = (args: string[], cwd: string) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const now = () => new Date("2026-04-05T06:07:08.000Z");

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "wayfinder-refresh-"));
    repo = join(tmp, "repo");
    snaps = join(tmp, "snaps");
    reports = join(tmp, "reports");
    mkdirSync(repo, { recursive: true });
    git(["init", "--quiet"], repo);
    git(["config", "user.email", "t@example.invalid"], repo);
    git(["config", "user.name", "t"], repo);
    git(["config", "core.autocrlf", "false"], repo);
    git(["config", "uploadpack.allowFilter", "true"], repo);
    git(["config", "uploadpack.allowAnySHA1InWant", "true"], repo);
    writeFileSync(join(repo, "a.txt"), "alpha");
    writeFileSync(join(repo, "b.txt"), "beta");
    writeFileSync(join(repo, "c.txt"), "gamma");
    git(["add", "-A"], repo);
    git(["commit", "--quiet", "-m", "one"], repo);
    sha1 = git(["rev-parse", "HEAD"], repo);
    source = { id: "test-src", name: "Test source", repoUrl: pathToFileURL(repo).href, includePath: null };
    pullSource(source, { commit: sha1, snapshotsDir: snaps, now });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const commitTwo = (): string => {
    writeFileSync(join(repo, "a.txt"), "alpha changed");
    rmSync(join(repo, "b.txt"));
    writeFileSync(join(repo, "d.txt"), "delta");
    git(["add", "-A"], repo);
    git(["commit", "--quiet", "-m", "two"], repo);
    return git(["rev-parse", "HEAD"], repo);
  };
  const opts = (extra: object = {}) => ({ snapshotsDir: snaps, reportsDir: reports, now, ...extra });

  it("reports no change and writes nothing when upstream is unchanged", () => {
    const r = refreshSource(source, opts());
    expect(r.status).toBe("no-change");
    expect(listSnapshots(snaps, source.id)).toHaveLength(1);
    expect(existsSync(reports)).toBe(false);
  });

  it("dry run resolves the commit and changes nothing", () => {
    const sha2 = commitTwo();
    const r = refreshSource(source, opts({ dryRun: true }));
    expect(r.status).toBe("would-refresh");
    expect(r.oldSha).toBe(sha1);
    expect(r.newSha).toBe(sha2);
    expect(listSnapshots(snaps, source.id)).toHaveLength(1);
    expect(existsSync(reports)).toBe(false);
  });

  it("pulls a new snapshot and writes the report", () => {
    const sha2 = commitTwo();
    const oldManifestText = readFileSync(join(snaps, source.id, sha1, "manifest.json"), "utf8");
    const r = refreshSource(source, opts());
    expect(r.status).toBe("refreshed");
    expect(r.diff?.added.map((x) => x.path)).toEqual(["d.txt"]);
    expect(r.diff?.removed.map((x) => x.path)).toEqual(["b.txt"]);
    expect(r.diff?.changed.map((x) => x.path)).toEqual(["a.txt"]);
    expect(r.diff?.unchangedCount).toBe(1);

    const base = join(reports, source.id, `${sha1}..${sha2}`);
    const json = JSON.parse(readFileSync(`${base}.json`, "utf8"));
    expect(json.generatedAt).toBe("2026-04-05T06:07:08.000Z");
    expect(json.old.commitSha).toBe(sha1);
    expect(json.new.commitSha).toBe(sha2);
    expect(readFileSync(`${base}.md`, "utf8")).toContain("Change report: test-src");

    // The old snapshot is unchanged. Two snapshots exist. A second run has no change.
    expect(readFileSync(join(snaps, source.id, sha1, "manifest.json"), "utf8")).toBe(oldManifestText);
    expect(listSnapshots(snaps, source.id).map((m) => m.commitSha)).toContain(sha2);
    expect(refreshSource(source, opts()).status).toBe("no-change");
  });

  it("does nothing when no local snapshot exists", () => {
    const r = refreshSource({ ...source, id: "other" }, opts());
    expect(r.status).toBe("no-baseline");
    expect(existsSync(join(snaps, "other"))).toBe(false);
  });
});
