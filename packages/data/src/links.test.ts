// Link and junction safety (L1), repair-blob with the manifest included path (L2), and a folder in a blob place (L3).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkSources } from "./check.js";
import { migrateSources } from "./migrate.js";
import { applyPrune, planPrune } from "./prune.js";
import {
  listSnapshotEntries,
  pullSource,
  repairBlob,
  sha256Bytes,
  verifySnapshot,
  verifySources,
} from "./snapshot.js";
import type { SourceConfig } from "./sources.js";
import { blobPath, blobsDir, readBlob } from "./store.js";

let tmp: string;
let snaps: string;
const c40 = (i: number): string => i.toString(16).padStart(40, "0");
const day = (i: number): string => `2026-0${i}-01T00:00:00Z`;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-links-"));
  snaps = join(tmp, "data", "snapshots");
  mkdirSync(snaps, { recursive: true });
  mkdirSync(join(tmp, "data", "blobs"), { recursive: true });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function writeBlob(content: string): { path: string; bytes: number; sha256: string } {
  const h = sha256Bytes(Buffer.from(content));
  const b = blobsDir(snaps);
  mkdirSync(join(b, h.slice(0, 2)), { recursive: true });
  writeFileSync(join(b, h.slice(0, 2), h), content);
  return { path: `f${h.slice(0, 4)}`, bytes: Buffer.byteLength(content), sha256: h };
}

/** Write a version 2 snapshot folder at `parent`/<commit>. */
function writeSnapshot(parent: string, src: string, commit: string, date: string, files: object[]): string {
  const dir = join(parent, commit);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({
      manifestVersion: 2,
      storage: "blobs",
      sourceId: src,
      name: "x",
      repoUrl: "x",
      commitSha: commit,
      commitDate: date,
      retrievedAt: date,
      includedPath: null,
      toolVersion: "1",
      license: "x",
      patch: null,
      knownGaps: [],
      files,
    }),
  );
  return dir;
}

const opts = (keep = 3) => ({ snapshotsDir: snaps, keep, allSourceIds: ["s1"] });

/** Make snapshots/s1 a junction to an outside folder that holds 5 valid snapshots (the reviewer attack). */
function linkedSourceWithFive(): string {
  const a = writeBlob("a");
  const outside = join(tmp, "outside-s1");
  mkdirSync(outside);
  for (let i = 1; i <= 5; i++) writeSnapshot(outside, "s1", c40(i), day(i), [a]);
  symlinkSync(outside, join(snaps, "s1"), "junction");
  return outside;
}

describe("L1: a link in the store is refused", () => {
  it("prune refuses a junction at snapshots/<source> and removes nothing", () => {
    const outside = linkedSourceWithFive();
    expect(() => planPrune(["s1"], opts())).toThrow(/junction/);
    expect(() => applyPrune(["s1"], opts())).toThrow(/junction/);
    expect(readdirSync(outside)).toHaveLength(5);
    expect(existsSync(join(tmp, "data", ".prune.lock"))).toBe(false);
  });

  it("listSnapshotEntries, verify, check and migrate refuse a linked source folder", () => {
    const outside = linkedSourceWithFive();
    expect(() => listSnapshotEntries(snaps, "s1")).toThrow(/junction/);
    expect(() => verifySources(["s1"], snaps)).toThrow(/junction/);
    expect(() => checkSources(["s1"], snaps)).toThrow(/junction/);
    expect(() => migrateSources(["s1"], { snapshotsDir: snaps })).toThrow(/junction/);
    expect(() => repairBlob("a".repeat(64), [{ id: "s1", name: "x", repoUrl: "x", includePath: null }], { snapshotsDir: snaps })).toThrow(/junction/);
    expect(readdirSync(outside)).toHaveLength(5);
  });

  it("prune refuses a junction at the snapshots folder", () => {
    const real = join(tmp, "real-snaps");
    renameSync(snaps, real);
    symlinkSync(real, snaps, "junction");
    expect(() => planPrune(["s1"], opts())).toThrow(/snapshots folder is a symbolic link or a junction/);
  });

  it("prune refuses a junction at the blobs folder", () => {
    const b = blobsDir(snaps);
    const outside = join(tmp, "outside-blobs");
    mkdirSync(outside);
    rmSync(b, { recursive: true });
    symlinkSync(outside, b, "junction");
    expect(() => planPrune(["s1"], opts())).toThrow(/blobs folder is a symbolic link or a junction/);
    expect(() => applyPrune(["s1"], opts())).toThrow(/blobs folder/);
  });

  it("prune refuses a plain file in place of the snapshots/<source> folder", () => {
    writeFileSync(join(snaps, "s1"), "not a folder");
    expect(() => planPrune(["s1"], opts())).toThrow(/not a plain folder/);
  });

  it("a junction as a snapshot folder blocks the plan, and apply removes nothing", () => {
    const a = writeBlob("a");
    const outside = join(tmp, "outside-one");
    writeSnapshot(tmp, "s1", c40(1), day(1), [a]);
    renameSync(join(tmp, c40(1)), outside);
    mkdirSync(join(snaps, "s1"), { recursive: true });
    symlinkSync(outside, join(snaps, "s1", c40(1)), "junction");
    for (let i = 2; i <= 5; i++) writeSnapshot(join(snaps, "s1"), "s1", c40(i), day(i), [a]);
    const plan = planPrune(["s1"], opts());
    expect(plan.blockers.join(" ")).toMatch(/junction/);
    expect(plan.remove).toHaveLength(0);
    expect(() => applyPrune(["s1"], opts())).toThrow(/junction/);
    expect(existsSync(join(outside, "manifest.json"))).toBe(true);
    expect(readdirSync(join(snaps, "s1"))).toHaveLength(5);
  });

  it("a junction as a 2-character blob folder is not followed", () => {
    const a = writeBlob("a");
    for (let i = 1; i <= 5; i++) writeSnapshot(join(snaps, "s1"), "s1", c40(i), day(i), [a]);
    const victim = sha256Bytes(Buffer.from("victim"));
    const outside = join(tmp, "outside-victim");
    mkdirSync(outside);
    writeFileSync(join(outside, victim), "victim");
    symlinkSync(outside, join(blobsDir(snaps), victim.slice(0, 2)), "junction");
    const plan = planPrune(["s1"], opts());
    expect(plan.blobs.some((x) => x.sha256 === victim)).toBe(false);
    applyPrune(["s1"], opts());
    expect(existsSync(join(outside, victim))).toBe(true);
  });

  it("a normal store still prunes", () => {
    const a = writeBlob("a");
    for (let i = 1; i <= 5; i++) writeSnapshot(join(snaps, "s1"), "s1", c40(i), day(i), [a]);
    const r = applyPrune(["s1"], opts());
    expect(r.removedSnapshots).toHaveLength(2);
  });
});

describe("L3: a folder in a blob place gives a clear error", () => {
  it("readBlob, verify and repair-blob name the place and do not give EISDIR", () => {
    const a = writeBlob("a");
    const dir = writeSnapshot(join(snaps, "s1"), "s1", c40(1), day(1), [a]);
    const place = blobPath(blobsDir(snaps), a.sha256);
    rmSync(place);
    mkdirSync(place);
    expect(() => readBlob(blobsDir(snaps), a.sha256)).toThrow(/holds a folder/);
    const problems = verifySnapshot(dir, "s1", c40(1));
    expect(problems).toHaveLength(1);
    expect(problems[0]!.detail).toMatch(/holds a folder/);
    expect(problems[0]!.detail).not.toMatch(/EISDIR/);
    const src: SourceConfig = { id: "s1", name: "x", repoUrl: "x", includePath: null };
    expect(() => repairBlob(a.sha256, [src], { snapshotsDir: snaps })).toThrow(/holds a folder/);
    expect(existsSync(place)).toBe(true);
  });
});

describe("L2: repair-blob uses the included path of the manifest", () => {
  it("fetches with the manifest value when the source config differs", () => {
    const repo = join(tmp, "repo");
    mkdirSync(join(repo, "sub"), { recursive: true });
    const git = (args: string[]): string =>
      execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    git(["init", "--quiet"]);
    git(["config", "user.email", "t@example.invalid"]);
    git(["config", "user.name", "t"]);
    git(["config", "core.autocrlf", "false"]);
    git(["config", "uploadpack.allowFilter", "true"]);
    git(["config", "uploadpack.allowAnySHA1InWant", "true"]);
    writeFileSync(join(repo, "a.txt"), "alpha");
    writeFileSync(join(repo, "sub", "b.txt"), "beta");
    git(["add", "-A"]);
    git(["commit", "--quiet", "-m", "init"]);
    const sha = git(["rev-parse", "HEAD"]);
    const url = pathToFileURL(repo).href;
    const pulledWith: SourceConfig = { id: "test-src", name: "x", repoUrl: url, includePath: null };
    pullSource(pulledWith, { commit: sha, snapshotsDir: snaps });
    // The config now has another included path. The manifest still says null.
    const changed: SourceConfig = { ...pulledWith, includePath: "sub" };
    const hash = sha256Bytes(Buffer.from("alpha"));
    rmSync(blobPath(blobsDir(snaps), hash));
    const r = repairBlob(hash, [changed], { snapshotsDir: snaps });
    expect(r.status).toBe("restored");
    expect(readBlob(blobsDir(snaps), hash)!.toString()).toBe("alpha");
  });
});
