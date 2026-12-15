// Tests for fix round 2: safe prune paths, manifest checks, keep minimum, prune lock, seen note path, blob repair.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "./cli.js";
import { migrateSources } from "./migrate.js";
import { applyPrune, DEFAULT_KEEP, MIN_KEEP, planPrune } from "./prune.js";
import { refreshSource } from "./refresh.js";
import { addSeen, readSeen } from "./seen.js";
import {
  buildManifest,
  listSnapshotEntries,
  manifestToJson,
  pullSource,
  repairBlob,
  sha256Bytes,
  verifySnapshot,
  type ManifestFile,
} from "./snapshot.js";
import type { SourceConfig } from "./sources.js";
import { acquirePruneLock, blobPath, blobsDir, pruneLockPath } from "./store.js";

let tmp: string;
let dataDir: string;
let snaps: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-fix2-"));
  dataDir = join(tmp, "data");
  snaps = join(dataDir, "snapshots");
  mkdirSync(snaps, { recursive: true });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const sha40 = (n: number): string => n.toString(16).padStart(40, "0");
const day = (n: number): string => `2026-01-${String(n).padStart(2, "0")}T00:00:00.000Z`;
const opts = (keep = 3) => ({ snapshotsDir: snaps, keep, allSourceIds: ["s1"] });
const blobFiles = (): string[] => {
  const b = blobsDir(snaps);
  return existsSync(b) ? readdirSync(b).flatMap((d) => readdirSync(join(b, d))) : [];
};

/** Make blobs and return manifest entries. */
function putBlobs(files: Record<string, string>): ManifestFile[] {
  return Object.entries(files).map(([path, text]) => {
    const data = Buffer.from(text);
    const sha = sha256Bytes(data);
    const bp = blobPath(blobsDir(snaps), sha);
    mkdirSync(join(bp, ".."), { recursive: true });
    writeFileSync(bp, data);
    return { path, bytes: data.length, sha256: sha };
  });
}

/** Make a snapshot. `folder` and `patch` let a test break the manifest. */
function makeSnap(
  id: string,
  commit: string,
  files: Record<string, string>,
  date: string,
  patch: (m: Record<string, unknown>) => void = () => {},
  folder: string = commit,
): string {
  const entries = putBlobs(files);
  const m = buildManifest({ id, name: "T", repoUrl: "https://example.invalid/x", includePath: null }, commit, date, date, entries, "blobs");
  const obj = JSON.parse(manifestToJson(m)) as Record<string, unknown>;
  patch(obj);
  const dir = join(snaps, id, folder);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(obj, null, 2));
  return dir;
}

/** Five good snapshots, then one more that the test can break. The broken one is the oldest, so prune would remove it. */
function fiveGood(): void {
  for (let i = 2; i <= 6; i++) makeSnap("s1", sha40(i), { a: `a${i}` }, day(i));
}

describe("prune: snapshot folder comes from the folder name", () => {
  it("refuses the whole plan when manifest commitSha is a path (../../VICTIM)", () => {
    fiveGood();
    const victim = join(dataDir, "VICTIM");
    mkdirSync(victim);
    writeFileSync(join(victim, "x.txt"), "important");
    const bad = makeSnap("s1", sha40(1), { a: "old" }, day(1), (m) => (m.commitSha = "../../VICTIM"));
    const plan = planPrune(["s1"], opts());
    expect(plan.remove).toEqual([]);
    expect(plan.blobs).toEqual([]);
    expect(plan.blockers.join(" ")).toContain(join(bad, "manifest.json"));
    const before = blobFiles().length;
    expect(() => applyPrune(["s1"], opts())).toThrow(/Prune refused/);
    expect(existsSync(join(victim, "x.txt"))).toBe(true);
    expect(existsSync(bad)).toBe(true);
    expect(blobFiles()).toHaveLength(before);
  });

  it("refuses when manifest commitSha is empty", () => {
    fiveGood();
    const bad = makeSnap("s1", sha40(1), { a: "old" }, day(1), (m) => (m.commitSha = ""));
    expect(() => applyPrune(["s1"], opts())).toThrow(/Prune refused/);
    expect(existsSync(bad)).toBe(true);
    expect(existsSync(join(snaps, "s1"))).toBe(true);
  });

  it("refuses when the folder holds a manifest for another commit", () => {
    fiveGood();
    makeSnap("s1", sha40(7), { a: "other" }, day(1), () => {}, sha40(1));
    const plan = planPrune(["s1"], opts());
    expect(plan.blockers.join(" ")).toMatch(/differs from the folder name/);
    expect(plan.remove).toEqual([]);
  });

  it("refuses when the folder name is not 40 lowercase hex characters", () => {
    fiveGood();
    makeSnap("s1", sha40(1), { a: "old" }, day(1), () => {}, "latest");
    makeSnap("s1", sha40(8).toUpperCase().replace(/^0+/, (z) => z), { a: "up" }, day(1), (m) => (m.commitSha = sha40(8).toUpperCase()));
    const plan = planPrune(["s1"], opts());
    expect(plan.blockers.length).toBeGreaterThanOrEqual(1);
    expect(() => applyPrune(["s1"], opts())).toThrow(/Prune refused/);
  });

  it("refuses when a kept manifest is bad, and names its path", () => {
    const cases: [string, (m: Record<string, unknown>) => void][] = [
      ["uppercase hash", (m) => ((m.files as ManifestFile[])[0]!.sha256 = "A".repeat(64))],
      ["short hash", (m) => ((m.files as ManifestFile[])[0]!.sha256 = "ab")],
      ["negative bytes", (m) => ((m.files as ManifestFile[])[0]!.bytes = -1)],
      ["bad date", (m) => (m.commitDate = "yesterday")],
      ["path with ..", (m) => ((m.files as ManifestFile[])[0]!.path = "../x")],
      ["absolute path", (m) => ((m.files as ManifestFile[])[0]!.path = "/etc/x")],
      ["backslash path", (m) => ((m.files as ManifestFile[])[0]!.path = "a\\b")],
      ["no files array", (m) => delete m.files],
    ];
    for (const [name, patch] of cases) {
      rmSync(snaps, { recursive: true, force: true });
      mkdirSync(snaps, { recursive: true });
      fiveGood();
      const kept = makeSnap("s1", sha40(9), { a: "new" }, day(20), patch); // the newest, so kept
      const plan = planPrune(["s1"], opts());
      expect(plan.blockers.join(" "), name).toContain(join(kept, "manifest.json"));
      expect(plan.remove, name).toEqual([]);
      expect(() => applyPrune(["s1"], opts()), name).toThrow(/Prune refused/);
      expect(existsSync(join(snaps, "s1", sha40(2))), name).toBe(true);
    }
  });

  it("reports a manifest that cannot be parsed", () => {
    fiveGood();
    const d = makeSnap("s1", sha40(1), { a: "old" }, day(1));
    writeFileSync(join(d, "manifest.json"), "{bad");
    expect(planPrune(["s1"], opts()).blockers.join(" ")).toContain(join(d, "manifest.json"));
  });

  it("still prunes good data (control)", () => {
    for (let i = 1; i <= 6; i++) makeSnap("s1", sha40(i), { a: `a${i}` }, day(i));
    const r = applyPrune(["s1"], opts());
    expect(r.removedSnapshots.map((s) => s.commit)).toEqual([sha40(3), sha40(2), sha40(1)]);
    expect(r.removedSnapshots).toHaveLength(3);
    expect(existsSync(join(snaps, "s1", sha40(1)))).toBe(false);
    expect(verifySnapshot(join(snaps, "s1", sha40(6)), "s1", sha40(6))).toEqual([]);
  });

  it("listSnapshotEntries gives the folder path, not a manifest value", () => {
    makeSnap("s1", sha40(1), { a: "x" }, day(1));
    const e = listSnapshotEntries(snaps, "s1");
    expect(e).toHaveLength(1);
    expect(e[0]!.dir).toBe(join(snaps, "s1", sha40(1)));
    expect(e[0]!.problem).toBeNull();
  });
});

describe("prune: keep minimum", () => {
  it("refuses --keep below 3 in the plan and on the command line, and the default is 5", () => {
    expect(DEFAULT_KEEP).toBe(5);
    expect(MIN_KEEP).toBe(3);
    expect(() => planPrune(["s1"], opts(2))).toThrow(/3 or more/);
    expect(() => applyPrune(["s1"], opts(1))).toThrow(/3 or more/);
    expect(existsSync(pruneLockPath(snaps))).toBe(false);
    expect(() => main(["prune", "--keep", "2"], snaps)).toThrow(/3 or more/);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(main(["prune", "--keep", "3"], snaps)).toBe(0);
    } finally {
      log.mockRestore();
    }
  });
});

describe("prune lock", () => {
  it("is held during apply, holds pid and date, and is removed at the end", () => {
    for (let i = 1; i <= 6; i++) makeSnap("s1", sha40(i), { a: `a${i}` }, day(i));
    let during: { pid: number; date: string } | null = null;
    applyPrune(["s1"], opts(), () => {
      during = JSON.parse(readFileSync(pruneLockPath(snaps), "utf8")) as { pid: number; date: string };
    });
    expect(during).not.toBeNull();
    expect(during!.pid).toBe(process.pid);
    expect(Number.isNaN(Date.parse(during!.date))).toBe(false);
    expect(existsSync(pruneLockPath(snaps))).toBe(false);
  });

  it("is removed when apply fails", () => {
    for (let i = 1; i <= 6; i++) makeSnap("s1", sha40(i), { a: `a${i}` }, day(i));
    mkdirSync(join(dataDir, ".staging-run"));
    expect(() => applyPrune(["s1"], opts())).toThrow(/Staging folder/);
    expect(existsSync(pruneLockPath(snaps))).toBe(false);
  });

  it("stops before a blob batch when a staging folder appears after the plan", () => {
    for (let i = 1; i <= 4; i++) makeSnap("s1", sha40(i), { a: `a${i}` }, day(i));
    // 150 orphan blobs: two batches.
    for (let i = 0; i < 150; i++) putBlobs({ o: `orphan${i}` });
    const before = blobFiles().length;
    expect(() =>
      applyPrune(["s1"], opts(3), () => {
        mkdirSync(join(dataDir, ".staging-late")); // appears after the plan, during the snapshot removal
      }),
    ).toThrow(/Prune stopped before a blob batch/);
    expect(blobFiles()).toHaveLength(before); // the check runs before the first batch, so no blob is removed
    expect(existsSync(pruneLockPath(snaps))).toBe(false);
  });

  it("refuses apply when a lock exists, and never deletes a stale lock", () => {
    for (let i = 1; i <= 6; i++) makeSnap("s1", sha40(i), { a: `a${i}` }, day(i));
    writeFileSync(pruneLockPath(snaps), JSON.stringify({ pid: 4242, date: "2026-01-01T00:00:00.000Z" }));
    expect(() => applyPrune(["s1"], opts())).toThrow(/prune lock exists.*pid 4242.*2026-01-01.*by hand/s);
    expect(existsSync(pruneLockPath(snaps))).toBe(true);
    expect(existsSync(join(snaps, "s1", sha40(1)))).toBe(true);
  });

  it("makes pull and migrate refuse while the lock exists", () => {
    acquirePruneLock(snaps, () => new Date("2026-02-03T04:05:06.000Z"));
    const src: SourceConfig = { id: "s1", name: "T", repoUrl: pathToFileURL(join(tmp, "none")).href, includePath: null };
    expect(() => pullSource(src, { commit: sha40(1), snapshotsDir: snaps })).toThrow(/prune lock exists.*2026-02-03/s);
    expect(() => migrateSources(["s1"], { snapshotsDir: snaps })).toThrow(/prune lock exists/);
    expect(() => repairBlob("a".repeat(64), [src], { snapshotsDir: snaps })).toThrow(/prune lock exists/);
    expect(existsSync(pruneLockPath(snaps))).toBe(true);
  });

});

describe("seen note keeps the included path", () => {
  const git = (args: string[], cwd: string) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const now = () => new Date("2026-05-06T07:08:09.000Z");
  let repo: string;
  const commit = (msg: string, files: Record<string, string>): string => {
    for (const [k, v] of Object.entries(files)) {
      mkdirSync(join(repo, k, ".."), { recursive: true });
      writeFileSync(join(repo, k), v);
    }
    git(["add", "-A"], repo);
    git(["commit", "--quiet", "--allow-empty", "-m", msg], repo);
    return git(["rev-parse", "HEAD"], repo);
  };
  const src = (includePath: string | null): SourceConfig => ({ id: "inc", name: "T", repoUrl: pathToFileURL(repo).href, includePath });

  beforeEach(() => {
    repo = join(tmp, "repo");
    mkdirSync(repo);
    git(["init", "--quiet"], repo);
    git(["config", "user.email", "t@example.invalid"], repo);
    git(["config", "user.name", "t"], repo);
    git(["config", "core.autocrlf", "false"], repo);
    git(["config", "uploadpack.allowFilter", "true"], repo);
    git(["config", "uploadpack.allowAnySHA1InWant", "true"], repo);
  });

  it("refresh ignores an entry whose includedPath differs from the source config", () => {
    const c1 = commit("one", { "sub/a.txt": "A", "top.txt": "top1" });
    const c2 = commit("two, only top changes", { "top.txt": "top2" });
    expect(pullSource(src("sub"), { commit: c1, snapshotsDir: snaps, now }).status).toBe("created");
    expect(pullSource(src("sub"), { commit: c2, snapshotsDir: snaps, now }).status).toBe("same");
    expect(readSeen(snaps, "inc").entries[0]).toMatchObject({ commit: c2, includedPath: "sub" });
    // Same config: the note counts.
    const same = refreshSource(src("sub"), { snapshotsDir: snaps, dryRun: true, resolveLatest: () => c2 });
    expect(same.status).toBe("no-change");
    expect(same.seenCommit).toBe(true);
    // The config now includes the whole repository. The note must not hide the change in top.txt.
    const logs: string[] = [];
    const changed = refreshSource(src(null), { snapshotsDir: snaps, dryRun: true, resolveLatest: () => c2, log: (m) => logs.push(m) });
    expect(changed.status).toBe("would-refresh");
    expect(changed.seenCommit).toBeUndefined();
    expect(logs.join("\n")).toContain("seen note entry ignored");
  });

  it("treats an old entry without includedPath as not matching", () => {
    const c1 = commit("one", { "a.txt": "A" });
    const c2 = commit("two, same", {});
    pullSource(src(null), { commit: c1, snapshotsDir: snaps, now });
    mkdirSync(join(dataDir, "seen"), { recursive: true });
    writeFileSync(
      join(dataDir, "seen", "inc.json"),
      JSON.stringify({ sourceId: "inc", entries: [{ commit: c2, matchedSnapshot: c1, date: "2026-01-01T00:00:00.000Z" }] }),
    );
    const r = refreshSource(src(null), { snapshotsDir: snaps, dryRun: true, resolveLatest: () => c2 });
    expect(r.status).toBe("would-refresh");
  });

  it("addSeen replaces an entry for the same commit with another includedPath", () => {
    const e = { commit: sha40(1), matchedSnapshot: sha40(2), date: "2026-01-01T00:00:00.000Z" };
    addSeen(snaps, "inc", { ...e, includedPath: "sub" });
    addSeen(snaps, "inc", { ...e, includedPath: "sub" });
    expect(readSeen(snaps, "inc").entries).toHaveLength(1);
    addSeen(snaps, "inc", { ...e, includedPath: null });
    const entries = readSeen(snaps, "inc").entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]!.includedPath).toBeNull();
  });
});

describe("repair-blob", () => {
  const git = (args: string[], cwd: string) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  let repo: string;
  let sha: string;
  let src: SourceConfig;
  const now = () => new Date("2026-05-06T07:08:09.000Z");

  beforeEach(() => {
    repo = join(tmp, "repo");
    mkdirSync(join(repo, "sub"), { recursive: true });
    git(["init", "--quiet"], repo);
    git(["config", "user.email", "t@example.invalid"], repo);
    git(["config", "user.name", "t"], repo);
    git(["config", "core.autocrlf", "false"], repo);
    git(["config", "uploadpack.allowFilter", "true"], repo);
    git(["config", "uploadpack.allowAnySHA1InWant", "true"], repo);
    writeFileSync(join(repo, "a.txt"), "alpha");
    writeFileSync(join(repo, "sub", "b.txt"), "beta!");
    git(["add", "-A"], repo);
    git(["commit", "--quiet", "-m", "one"], repo);
    sha = git(["rev-parse", "HEAD"], repo);
    src = { id: "rep", name: "T", repoUrl: pathToFileURL(repo).href, includePath: null };
    pullSource(src, { commit: sha, snapshotsDir: snaps, now });
  });
  const hashOf = (s: string): string => sha256Bytes(Buffer.from(s));
  const bpath = (s: string): string => blobPath(blobsDir(snaps), hashOf(s));

  it("does nothing when the blob is fine", () => {
    expect(repairBlob(hashOf("alpha"), [src], { snapshotsDir: snaps }).status).toBe("ok");
  });

  it("replaces a corrupt blob with the upstream bytes, and verify passes again", () => {
    writeFileSync(bpath("alpha"), "ALPHA"); // same size, other bytes
    expect(verifySnapshot(join(snaps, "rep", sha), "rep", sha)).toHaveLength(1);
    const r = repairBlob(hashOf("alpha"), [src], { snapshotsDir: snaps });
    expect(r.status).toBe("replaced");
    expect(readFileSync(bpath("alpha"), "utf8")).toBe("alpha");
    expect(verifySnapshot(join(snaps, "rep", sha), "rep", sha)).toEqual([]);
    expect(readdirSync(dataDir).filter((n) => n.startsWith(".staging-"))).toEqual([]);
  });

  it("restores a missing blob", () => {
    rmSync(bpath("beta!"));
    expect(repairBlob(hashOf("beta!"), [src], { snapshotsDir: snaps }).status).toBe("restored");
    expect(verifySnapshot(join(snaps, "rep", sha), "rep", sha)).toEqual([]);
  });

  it("does not change the blob when the upstream bytes have another hash", () => {
    // Make the manifest list a hash that no upstream file has. The blob content must stay.
    const fake = hashOf("not upstream");
    const mp = join(snaps, "rep", sha, "manifest.json");
    const m = JSON.parse(readFileSync(mp, "utf8")) as { files: ManifestFile[] };
    m.files[0]!.sha256 = fake;
    writeFileSync(mp, JSON.stringify(m));
    mkdirSync(join(bpath("not upstream"), ".."), { recursive: true });
    writeFileSync(bpath("not upstream"), "garbage");
    expect(() => repairBlob(fake, [src], { snapshotsDir: snaps })).toThrow(/does not have hash/);
    expect(readFileSync(bpath("not upstream"), "utf8")).toBe("garbage");
  });

  it("refuses a bad hash and an unknown hash", () => {
    expect(() => repairBlob("xyz", [src], { snapshotsDir: snaps })).toThrow(/SHA-256/);
    expect(() => repairBlob("c".repeat(64), [src], { snapshotsDir: snaps })).toThrow(/No snapshot lists blob/);
  });
});
