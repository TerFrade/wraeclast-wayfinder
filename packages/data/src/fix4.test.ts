// Tests for fix round 4: record path match, linked final folder on pull, repair-blob problem report,
// frozen loaded set and patchMatchesLabel with bad input.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newRecord, readRecord, recordPath } from "./records.js";
import { loadSnapshotSet, patchMatchesLabel, readSnapshotFile, SnapshotSetError, type SnapshotSetConfig } from "./set.js";
import { pullSource, repairBlob, sha256Bytes } from "./snapshot.js";
import { SOURCES, type SourceConfig } from "./sources.js";
import { blobsDir } from "./store.js";

let tmp: string;
let snaps: string;
const c40 = (i: number): string => i.toString(16).padStart(40, "0");
const git = (args: string[], cwd: string) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-fix4-"));
  snaps = join(tmp, "data", "snapshots");
  mkdirSync(snaps, { recursive: true });
  mkdirSync(join(tmp, "data", "blobs"), { recursive: true });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function writeBlob(content: string): { path: string; bytes: number; sha256: string } {
  const h = sha256Bytes(Buffer.from(content));
  mkdirSync(join(blobsDir(snaps), h.slice(0, 2)), { recursive: true });
  writeFileSync(join(blobsDir(snaps), h.slice(0, 2), h), content);
  return { path: `f${h.slice(0, 4)}`, bytes: Buffer.byteLength(content), sha256: h };
}

function writeSnapshot(src: string, commit: string, files: object[], patch: string | null = null): string {
  const dir = join(snaps, src, commit);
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
      commitDate: "2026-01-01T00:00:00Z",
      retrievedAt: "2026-01-01T00:00:00Z",
      includedPath: null,
      toolVersion: "1",
      license: "x",
      patch,
      knownGaps: [],
      files,
    }),
  );
  return dir;
}

function writeRecordFile(src: string, commit: string, body: object): string {
  const p = recordPath(snaps, src, commit);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, JSON.stringify(body));
  return p;
}

describe("1. a record must match its path", () => {
  const info = { patch: "1.0.0", patchSource: { path: "v", text: "1.0.0" } };
  it("reads a record that matches", () => {
    writeRecordFile("s1", c40(1), newRecord("s1", c40(1), info));
    expect(readRecord(snaps, "s1", c40(1))?.patch).toBe("1.0.0");
  });
  it("refuses a record with another sourceId", () => {
    const p = writeRecordFile("s1", c40(1), newRecord("s2", c40(1), info));
    expect(() => readRecord(snaps, "s1", c40(1))).toThrow(/does not match its path/);
    expect(() => readRecord(snaps, "s1", c40(1))).toThrow(new RegExp(`${c40(1)}\\.json`));
    expect(p).toContain(c40(1));
  });
  it("refuses a record with another commit", () => {
    writeRecordFile("s1", c40(1), newRecord("s1", c40(2), info));
    expect(() => readRecord(snaps, "s1", c40(1))).toThrow(/does not match its path/);
  });
  it("makes loadSnapshotSet refuse it", () => {
    const ids = SOURCES.map((s) => s.id);
    const f = writeBlob("x");
    for (const [i, id] of ids.entries()) writeSnapshot(id, c40(i + 1), [f], "1.0.0");
    const cfg: SnapshotSetConfig = {
      patch: "1.0.0",
      sources: Object.fromEntries(ids.map((id, i) => [id, { commit: c40(i + 1), patchVerified: true }])),
    };
    writeRecordFile(ids[0]!, c40(1), newRecord(ids[1]!, c40(1), info));
    for (const allow of [false, true]) {
      expect(() => loadSnapshotSet(cfg, { snapshotsDir: snaps, allowUnverified: allow })).toThrow(/does not match its path/);
    }
  });
});

describe("2. pull and repair-blob with a linked snapshot folder", () => {
  let repo: string;
  let sha: string;
  const src = (): SourceConfig => ({ id: "test-src", name: "Test", repoUrl: pathToFileURL(repo).href, includePath: null });
  beforeEach(() => {
    repo = join(tmp, "repo");
    mkdirSync(repo, { recursive: true });
    git(["init", "--quiet"], repo);
    git(["config", "user.email", "t@example.invalid"], repo);
    git(["config", "user.name", "t"], repo);
    git(["config", "core.autocrlf", "false"], repo);
    writeFileSync(join(repo, "a.txt"), "alpha");
    git(["add", "-A"], repo);
    git(["commit", "--quiet", "-m", "init"], repo);
    sha = git(["rev-parse", "HEAD"], repo);
  });
  function linkSnapshot(): void {
    const dir = join(snaps, "test-src", sha);
    const out = join(tmp, "outside-snap");
    renameSync(dir, out);
    symlinkSync(out, dir, "junction");
  }

  it("pull refuses a linked folder when the commit is the same", () => {
    pullSource(src(), { commit: sha, snapshotsDir: snaps });
    linkSnapshot();
    expect(() => pullSource(src(), { commit: sha, snapshotsDir: snaps })).toThrow(/symbolic link or a junction/);
  });

  it("repair-blob reports the link problem when no valid snapshot lists the blob", () => {
    pullSource(src(), { commit: sha, snapshotsDir: snaps });
    linkSnapshot();
    const h = sha256Bytes(Buffer.from("alpha"));
    let msg = "";
    try {
      repairBlob(h, [src()], { snapshotsDir: snaps });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/symbolic link or a junction/);
    expect(msg).not.toMatch(/^No snapshot lists blob/);
  });

  it("repair-blob keeps the plain message when all snapshots are fine", () => {
    pullSource(src(), { commit: sha, snapshotsDir: snaps });
    expect(() => repairBlob(sha256Bytes(Buffer.from("none")), [src()], { snapshotsDir: snaps })).toThrow(/^No snapshot lists blob/);
  });
});

describe("3. the loaded set is frozen", () => {
  function load() {
    const ids = SOURCES.map((s) => s.id);
    const f = writeBlob("content");
    for (const [i, id] of ids.entries()) writeSnapshot(id, c40(i + 1), [f], "1.0.0");
    const cfg: SnapshotSetConfig = {
      patch: "1.0.0",
      sources: Object.fromEntries(ids.map((id, i) => [id, { commit: c40(i + 1), patchVerified: true }])),
    };
    return { set: loadSnapshotSet(cfg, { snapshotsDir: snaps }), f, ids };
  }
  it("freezes the set, sources, each source and warnings", () => {
    const { set } = load();
    expect(Object.isFrozen(set)).toBe(true);
    expect(Object.isFrozen(set.sources)).toBe(true);
    expect(Object.isFrozen(set.sources[0])).toBe(true);
    expect(Object.isFrozen(set.warnings)).toBe(true);
  });
  it("does not let a caller swap the sources", () => {
    const { set, f, ids } = load();
    const other = { ...set.sources[0]!, dir: join(tmp, "elsewhere") };
    expect(() => {
      "use strict";
      (set as { sources: unknown }).sources = [other];
    }).toThrow(TypeError);
    expect(() => {
      (set.sources as unknown[]).push(other);
    }).toThrow(TypeError);
    expect(readSnapshotFile(set, ids[0]!, f.path).toString()).toBe("content");
  });
  it("still rejects a modified copy", () => {
    const { set, f, ids } = load();
    const copy = { ...set, sources: [...set.sources] };
    expect(() => readSnapshotFile(copy, ids[0]!, f.path)).toThrow(SnapshotSetError);
  });
});

describe("4. patchMatchesLabel with bad input", () => {
  it("returns false and does not throw", () => {
    const bad: unknown[] = [undefined, null, 5, {}, [], true];
    for (const b of bad) {
      expect(patchMatchesLabel(b as string, "1.0.0")).toBe(false);
      expect(patchMatchesLabel("1.0.0", b as string)).toBe(false);
    }
    expect(patchMatchesLabel("1.0.0", "1.0.0.4")).toBe(true);
  });
});
