import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "./cli.js";
import { main as checkMain } from "./check-cli.js";
import { backfillRecords } from "./recordops.js";
import { readRecord, recordPath, recordSchema, writeRecord, newRecord } from "./records.js";
import { refreshSource } from "./refresh.js";
import { findSeen, readSeen } from "./seen.js";
import { loadSnapshotSet } from "./set.js";
import { buildManifest, manifestToJson, pullSource, sha256Bytes, verifySnapshot, type ManifestFile } from "./snapshot.js";
import type { SourceConfig } from "./sources.js";
import { applyPrune, planPrune } from "./prune.js";
import { blobPath, blobsDir } from "./store.js";

let tmp: string;
let snaps: string;
let dataDir: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-prune-"));
  dataDir = join(tmp, "data");
  snaps = join(dataDir, "snapshots");
  mkdirSync(snaps, { recursive: true });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const sha40 = (n: number): string => n.toString(16).padStart(40, "0");

/** Make a version 2 snapshot: blob files and a manifest. */
function makeV2(id: string, commit: string, files: Record<string, string>, commitDate: string, retrievedAt = "2026-02-01T00:00:00.000Z"): void {
  const entries: ManifestFile[] = [];
  for (const [path, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const sha = sha256Bytes(data);
    const bp = blobPath(blobsDir(snaps), sha);
    mkdirSync(join(bp, ".."), { recursive: true });
    writeFileSync(bp, data);
    entries.push({ path, bytes: data.length, sha256: sha });
  }
  const m = buildManifest({ id, name: "T", repoUrl: "https://example.invalid/x", includePath: null }, commit, commitDate, retrievedAt, entries, "blobs");
  const dir = join(snaps, id, commit);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "manifest.json"), manifestToJson(m));
}
const day = (n: number): string => `2026-01-${String(n).padStart(2, "0")}T00:00:00.000Z`;
const blobFiles = (): string[] => {
  const b = blobsDir(snaps);
  if (!existsSync(b)) return [];
  return readdirSync(b).flatMap((d) => readdirSync(join(b, d)));
};
const opts = (keep?: number) => ({ snapshotsDir: snaps, keep, allSourceIds: ["s1", "s2"] });

describe("prune plan", () => {
  it("removes nothing when there are fewer than keep+1 snapshots", () => {
    for (let i = 1; i <= 5; i++) makeV2("s1", sha40(i), { "a.txt": `a${i}` }, day(i));
    const p = planPrune(["s1"], opts(5));
    expect(p.remove).toEqual([]);
    expect(p.blobs).toEqual([]);
    expect(p.keptCount).toBe(5);
    const q = planPrune(["s1"], opts(10));
    expect(q.remove).toEqual([]);
  });

  it("lists all but the newest N, and only blobs that no kept manifest lists", () => {
    // Snapshots 1..7. The file "shared" is the same in 1 and 7. Snapshots 1 and 2 are the two oldest.
    for (let i = 1; i <= 7; i++) makeV2("s1", sha40(i), { "u.txt": `unique${i}`, "shared.txt": i === 1 || i === 7 ? "shared" : `s${i}` }, day(i));
    const before = blobFiles().length;
    const p = planPrune(["s1"], opts(5));
    expect(p.remove.map((s) => s.commit)).toEqual([sha40(2), sha40(1)]);
    // unique1, unique2, s2 are unreferenced. "shared" stays because snapshot 7 lists it.
    expect(p.blobs).toHaveLength(3);
    expect(p.blobBytes).toBe("unique1".length + "unique2".length + "s2".length);
    expect(blobFiles()).toHaveLength(before); // list only
    expect(existsSync(join(snaps, "s1", sha40(1)))).toBe(true);
  });

  it("orders by commit date, then retrieved date, then SHA", () => {
    makeV2("s1", sha40(1), { "a": "1" }, day(5), "2026-03-01T00:00:00.000Z");
    makeV2("s1", sha40(2), { "a": "2" }, day(5), "2026-03-02T00:00:00.000Z");
    makeV2("s1", sha40(3), { "a": "3" }, day(5), "2026-03-02T00:00:00.000Z");
    makeV2("s1", sha40(4), { "a": "4" }, day(1));
    makeV2("s1", sha40(5), { "a": "5" }, day(2));
    const p = planPrune(["s1"], opts(3));
    // Newest first: sha 3 (later SHA on the same dates), 2, 1, 5, 4. Removed: sha 5, then sha 4.
    expect(p.remove.map((s) => s.commit)).toEqual([sha40(5), sha40(4)]);
  });

  it("does not touch other sources and keeps their blobs", () => {
    for (let i = 1; i <= 5; i++) makeV2("s1", sha40(i), { "a": `x${i}` }, day(i));
    for (let i = 1; i <= 5; i++) makeV2("s2", sha40(10 + i), { "a": `y${i}` }, day(i));
    const p = planPrune(["s1"], opts(3));
    expect(p.remove.every((s) => s.sourceId === "s1")).toBe(true);
    expect(p.remove).toHaveLength(2);
    expect(p.blobs).toHaveLength(2);
  });

  it("never removes entries that are not blobs, and lists them", () => {
    makeV2("s1", sha40(1), { "a": "x" }, day(1));
    writeFileSync(join(blobsDir(snaps), "note.txt"), "keep me");
    const p = planPrune(["s1"], opts(5));
    expect(p.unknownBlobEntries).toEqual(["note.txt"]);
    expect(p.blobs).toEqual([]);
  });

  it("blocks a version 1 snapshot that is not migrated, and a staging folder", () => {
    makeV2("s1", sha40(1), { "a": "x" }, day(1));
    const v1dir = join(snaps, "s2", sha40(9));
    mkdirSync(join(v1dir, "files"), { recursive: true });
    writeFileSync(join(v1dir, "files", "a"), "old");
    const m1 = buildManifest({ id: "s2", name: "T", repoUrl: "x", includePath: null }, sha40(9), day(1), day(2), [
      { path: "a", bytes: 3, sha256: sha256Bytes(Buffer.from("old")) },
    ]);
    writeFileSync(join(v1dir, "manifest.json"), manifestToJson(m1));
    expect(planPrune(["s1"], opts()).blockers.join(" ")).toContain("version 1");
    rmSync(v1dir, { recursive: true });
    expect(planPrune(["s1"], opts()).blockers).toEqual([]);
    mkdirSync(join(dataDir, ".staging-abc"));
    expect(planPrune(["s1"], opts()).blockers.join(" ")).toContain("Staging folder");
  });
});

describe("prune apply", () => {
  it("removes old snapshot folders and unreferenced blobs, keeps the rest and never touches records", () => {
    for (let i = 1; i <= 7; i++) makeV2("s1", sha40(i), { "u.txt": `unique${i}`, "shared.txt": i === 1 || i === 7 ? "shared" : `s${i}` }, day(i));
    // An orphan blob (for example from a failed pull).
    const orphan = Buffer.from("orphan");
    const op = blobPath(blobsDir(snaps), sha256Bytes(orphan));
    mkdirSync(join(op, ".."), { recursive: true });
    writeFileSync(op, orphan);
    const rec = writeRecord(snaps, newRecord("s1", sha40(1), { patch: "1.0", patchSource: { path: "version.txt", text: "1.0" } }));
    const recBytes = readFileSync(rec);
    const logs: string[] = [];
    const r = applyPrune(["s1"], opts(5), (m) => logs.push(m));
    expect(r.removedSnapshots.map((s) => s.commit)).toEqual([sha40(2), sha40(1)]);
    expect(r.removedBlobs).toBe(4); // unique1, unique2, s2, orphan
    expect(logs).toHaveLength(2);
    expect(existsSync(join(snaps, "s1", sha40(1)))).toBe(false);
    expect(existsSync(op)).toBe(false);
    for (let i = 3; i <= 7; i++) expect(verifySnapshot(join(snaps, "s1", sha40(i)), "s1", sha40(i))).toEqual([]);
    expect(readFileSync(rec).equals(recBytes)).toBe(true); // the record of a removed snapshot stays
    // A second run has nothing to do.
    const again = planPrune(["s1"], opts(5));
    expect(again.remove).toEqual([]);
    expect(again.blobs).toEqual([]);
  });

  it("refuses to apply and removes nothing when a version 1 snapshot is not migrated", () => {
    for (let i = 1; i <= 5; i++) makeV2("s1", sha40(i), { "a": `x${i}` }, day(i));
    const v1dir = join(snaps, "s2", sha40(9));
    mkdirSync(join(v1dir, "files"), { recursive: true });
    writeFileSync(join(v1dir, "files", "a"), "old");
    writeFileSync(
      join(v1dir, "manifest.json"),
      manifestToJson(buildManifest({ id: "s2", name: "T", repoUrl: "x", includePath: null }, sha40(9), day(1), day(2), [{ path: "a", bytes: 3, sha256: sha256Bytes(Buffer.from("old")) }])),
    );
    const before = blobFiles().length;
    expect(() => applyPrune(["s1"], opts(3))).toThrow(/Prune refused/);
    expect(blobFiles()).toHaveLength(before);
    expect(existsSync(join(snaps, "s1", sha40(1)))).toBe(true);
  });
});

describe("prune command", () => {
  it("lists only by default, and applies with --apply (real source ids in a temp folder)", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      for (let i = 1; i <= 4; i++) makeV2("ggg-skilltree", sha40(i), { "a": `x${i}` }, day(i));
      expect(main(["prune", "ggg-skilltree", "--keep", "3"], snaps)).toBe(0);
      expect(existsSync(join(snaps, "ggg-skilltree", sha40(1)))).toBe(true);
      expect(log.mock.calls.flat().join("\n")).toContain("Add --apply");
      expect(main(["prune", "ggg-skilltree", "--keep", "3", "--apply"], snaps)).toBe(0);
      expect(existsSync(join(snaps, "ggg-skilltree", sha40(1)))).toBe(false);
      expect(existsSync(join(snaps, "ggg-skilltree", sha40(2)))).toBe(true);
      expect(() => main(["prune", "--keep", "0"], snaps)).toThrow(/--keep/);
      expect(() => main(["prune", "--keep", "2"], snaps)).toThrow(/3 or more/);
      expect(() => main(["prune", "--keep", "1", "--apply"], snaps)).toThrow(/3 or more/);
      expect(() => main(["prune", "--keep", "x"], snaps)).toThrow(/--keep/);
    } finally {
      log.mockRestore();
    }
  });

  it("prints nothing to remove and exits 0 for an empty store", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(main(["prune", "all"], snaps)).toBe(0);
      expect(log.mock.calls.flat().join("\n")).toContain("Nothing to remove.");
    } finally {
      log.mockRestore();
    }
  });

  it("returns 1 with --apply when blocked", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      makeV2("ggg-skilltree", sha40(1), { "a": "x" }, day(1));
      mkdirSync(join(dataDir, ".staging-run"));
      expect(main(["prune", "all", "--apply"], snaps)).toBe(1);
    } finally {
      log.mockRestore();
    }
  });
});

describe("sidecar records", () => {
  const git = (args: string[], cwd: string) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  let repo: string;
  let head: string;
  const src = (patchFile?: string): SourceConfig => ({
    id: "repoe-poe2",
    name: "T",
    repoUrl: pathToFileURL(repo).href,
    includePath: null,
    ...(patchFile === undefined ? {} : { patchFile }),
  });
  const now = () => new Date("2026-05-06T07:08:09.000Z");

  beforeEach(() => {
    repo = join(tmp, "repo");
    mkdirSync(repo);
    git(["init", "--quiet"], repo);
    git(["config", "user.email", "t@example.invalid"], repo);
    git(["config", "user.name", "t"], repo);
    git(["config", "core.autocrlf", "false"], repo);
    git(["config", "uploadpack.allowFilter", "true"], repo);
    git(["config", "uploadpack.allowAnySHA1InWant", "true"], repo);
    writeFileSync(join(repo, "version.txt"), "1.0.0.4\n");
    writeFileSync(join(repo, "other.bin"), "other");
    git(["add", "-A"], repo);
    git(["commit", "--quiet", "-m", "one"], repo);
    head = git(["rev-parse", "HEAD"], repo);
  });

  it("pull writes a record with the patch from the patch file, and the manifest has no patch", () => {
    const r = pullSource(src("version.txt"), { commit: head, snapshotsDir: snaps, now });
    expect(r.status).toBe("created");
    const rec = readRecord(snaps, "repoe-poe2", head)!;
    expect(rec.patch).toBe("1.0.0.4");
    expect(rec.patchSource).toEqual({ path: "version.txt", text: "1.0.0.4" });
    expect(rec.validation).toBeNull();
    expect(rec.reviewer).toBeNull();
    expect(rec.recordVersion).toBe(1);
    expect(recordSchema.safeParse(rec).success).toBe(true);
    expect(JSON.parse(readFileSync(join(snaps, "repoe-poe2", head, "manifest.json"), "utf8")).patch).toBeNull();
  });

  it("pull gives patch null for a source with no patch file, even when version.txt exists", () => {
    pullSource(src(), { commit: head, snapshotsDir: snaps, now });
    const rec = readRecord(snaps, "repoe-poe2", head)!;
    expect(rec.patch).toBeNull();
    expect(rec.patchSource).toBeNull();
  });

  it("gives patch null when the patch file is missing from the snapshot", () => {
    git(["rm", "--quiet", "version.txt"], repo);
    git(["commit", "--quiet", "-m", "two"], repo);
    const h2 = git(["rev-parse", "HEAD"], repo);
    pullSource(src("version.txt"), { commit: h2, snapshotsDir: snaps, now });
    expect(readRecord(snaps, "repoe-poe2", h2)!.patch).toBeNull();
  });

  it("backfill makes records offline for snapshots that have none and never changes an existing one", () => {
    pullSource(src("version.txt"), { commit: head, snapshotsDir: snaps, now });
    rmSync(recordPath(snaps, "repoe-poe2", head));
    const first = backfillRecords(["repoe-poe2", "ggg-skilltree"], snaps);
    expect(first).toEqual([{ sourceId: "repoe-poe2", commit: head, status: "created", patch: "1.0.0.4" }]);
    // The real source id repoe-poe2 has patchFile version.txt in sources.ts.
    const p = recordPath(snaps, "repoe-poe2", head);
    const changed = { ...JSON.parse(readFileSync(p, "utf8")), notes: "kept" };
    writeFileSync(p, JSON.stringify(changed));
    const second = backfillRecords(["repoe-poe2"], snaps);
    expect(second[0]!.status).toBe("exists");
    expect(readRecord(snaps, "repoe-poe2", head)!.notes).toBe("kept");
  });

  it("record command sets the reviewer and date, and rejects bad input", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      pullSource(src("version.txt"), { commit: head, snapshotsDir: snaps, now });
      expect(main(["record", "repoe-poe2", head, "--reviewer", "Alex"], snaps)).toBe(0);
      const rec = readRecord(snaps, "repoe-poe2", head)!;
      expect(rec.reviewer?.name).toBe("Alex");
      expect(Number.isNaN(Date.parse(rec.reviewer!.date))).toBe(false);
      expect(rec.patch).toBe("1.0.0.4"); // other fields stay
      expect(() => main(["record", "repoe-poe2", head, "--reviewer"], snaps)).toThrow(/--reviewer/);
      expect(() => main(["record", "repoe-poe2", "abc", "--reviewer", "x"], snaps)).toThrow(/commit/i);
      expect(() => main(["record", "repoe-poe2", sha40(5), "--reviewer", "x"], snaps)).toThrow(/No snapshot/);
      expect(() => main(["record", "all", head], snaps)).toThrow(/one source/);
      expect(main(["records", "backfill"], snaps)).toBe(0);
    } finally {
      log.mockRestore();
    }
  });

  it("check --record stores summary counts, and lists no per-file entry for no-schema files", () => {
    pullSource(src("version.txt"), { commit: head, snapshotsDir: snaps, now });
    const lines: string[] = [];
    // version.txt has a schema rule in repoe-poe2. other.bin has none.
    const code = checkMain(["repoe-poe2", "--record"], (l) => lines.push(l), snaps);
    expect(code).toBe(0);
    const rec = readRecord(snaps, "repoe-poe2", head)!;
    expect(rec.validation).not.toBeNull();
    const v = rec.validation!;
    expect(v.summary.noSchema).toBe(1);
    expect(v.summary.ok + v.summary.fail + v.summary.quarantined + v.summary.noSchema).toBe(2);
    expect(v.files.every((f) => f.path !== "other.bin")).toBe(true);
    expect(v.checkerVersion).toBe("1.0.0");
    expect(rec.patch).toBe("1.0.0.4");
    // Without --record the check writes nothing.
    rmSync(recordPath(snaps, "repoe-poe2", head));
    checkMain(["repoe-poe2"], () => {}, snaps);
    expect(existsSync(recordPath(snaps, "repoe-poe2", head))).toBe(false);
  });

  it("the loader returns the record patch and keeps its refusal rules", () => {
    pullSource(src("version.txt"), { commit: head, snapshotsDir: snaps, now });
    const set = loadSnapshotSet(
      { patch: "1.0.0", sources: { "repoe-poe2": { commit: head, patchVerified: false } } },
      { snapshotsDir: snaps, requiredSources: ["repoe-poe2"], allowUnverified: true },
    );
    expect(set.sources[0]!.recordPatch).toBe("1.0.0.4");
    expect(set.sources[0]!.recordPatchSource).toEqual({ path: "version.txt", text: "1.0.0.4" });
    expect(set.sources[0]!.manifestPatch).toBeNull();
    // D-035: the record patch counts as a known patch. patchVerified true with a matching record patch loads without the flag.
    const verified = loadSnapshotSet(
      { patch: "1.0.0", sources: { "repoe-poe2": { commit: head, patchVerified: true } } },
      { snapshotsDir: snaps, requiredSources: ["repoe-poe2"] },
    );
    expect(verified.hasUnverifiedPatch).toBe(false);
    // A record patch that does not match the label is always refused.
    expect(() =>
      loadSnapshotSet(
        { patch: "1.0.1", sources: { "repoe-poe2": { commit: head, patchVerified: true } } },
        { snapshotsDir: snaps, requiredSources: ["repoe-poe2"], allowUnverified: true },
      ),
    ).toThrow(/Patch mixing refused/);
    // No record gives null. A broken record always refuses (fix round 3).
    rmSync(recordPath(snaps, "repoe-poe2", head));
    const none = loadSnapshotSet(
      { patch: "1.0.0", sources: { "repoe-poe2": { commit: head, patchVerified: false } } },
      { snapshotsDir: snaps, requiredSources: ["repoe-poe2"], allowUnverified: true },
    );
    expect(none.sources[0]!.recordPatch).toBeNull();
    writeFileSync(recordPath(snaps, "repoe-poe2", head), "{ not json");
    expect(() =>
      loadSnapshotSet(
        { patch: "1.0.0", sources: { "repoe-poe2": { commit: head, patchVerified: false } } },
        { snapshotsDir: snaps, requiredSources: ["repoe-poe2"], allowUnverified: true },
      ),
    ).toThrow(/cannot be used/);
  });

  it("rejects a record with an unknown field or a bad commit", () => {
    expect(recordSchema.safeParse({ ...newRecord("a", sha40(1), { patch: null, patchSource: null }), extra: 1 }).success).toBe(false);
    expect(() => recordPath(snaps, "a", "short")).toThrow();
    expect(() => recordPath(snaps, "../a", sha40(1))).toThrow();
  });
});

describe("seen-commits note", () => {
  const git = (args: string[], cwd: string) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  let repo: string;
  let sha1: string;
  let source: SourceConfig;
  const now = () => new Date("2026-05-06T07:08:09.000Z");
  const commit = (msg: string, files?: Record<string, string>): string => {
    for (const [k, v] of Object.entries(files ?? {})) writeFileSync(join(repo, k), v);
    git(["add", "-A"], repo);
    git(["commit", "--quiet", "--allow-empty", "-m", msg], repo);
    return git(["rev-parse", "HEAD"], repo);
  };

  beforeEach(() => {
    repo = join(tmp, "repo");
    mkdirSync(repo);
    git(["init", "--quiet"], repo);
    git(["config", "user.email", "t@example.invalid"], repo);
    git(["config", "user.name", "t"], repo);
    git(["config", "core.autocrlf", "false"], repo);
    git(["config", "uploadpack.allowFilter", "true"], repo);
    git(["config", "uploadpack.allowAnySHA1InWant", "true"], repo);
    sha1 = commit("one", { "a.txt": "alpha" });
    source = { id: "seen-src", name: "T", repoUrl: pathToFileURL(repo).href, includePath: null };
    pullSource(source, { commit: sha1, snapshotsDir: snaps, now });
  });

  it("pull writes the note when the content is the same, once for each commit", () => {
    const sha2 = commit("two, same files");
    const r = pullSource(source, { commit: sha2, snapshotsDir: snaps, now });
    expect(r.status).toBe("same");
    expect(readSeen(snaps, "seen-src").entries).toEqual([{ commit: sha2, matchedSnapshot: sha1, date: "2026-05-06T07:08:09.000Z", includedPath: null }]);
    pullSource(source, { commit: sha2, snapshotsDir: snaps, now });
    expect(readSeen(snaps, "seen-src").entries).toHaveLength(1);
    expect(existsSync(join(snaps, "seen-src", sha2))).toBe(false); // no duplicate snapshot
  });

  it("pull writes no note for a created snapshot or an existing one", () => {
    pullSource(source, { commit: sha1, snapshotsDir: snaps, now }); // exists
    const sha2 = commit("two", { "a.txt": "changed" });
    expect(pullSource(source, { commit: sha2, snapshotsDir: snaps, now }).status).toBe("created");
    expect(readSeen(snaps, "seen-src").entries).toEqual([]);
  });

  it("refresh does not fetch a seen commit", () => {
    const sha2 = commit("two, same files");
    const logs: string[] = [];
    const first = refreshSource(source, { snapshotsDir: snaps, reportsDir: join(tmp, "reports"), now });
    expect(first.status).toBe("no-change");
    expect(findSeen(snaps, "seen-src", sha2)).toBeDefined();
    // Break the repository URL. A fetch would now fail. A seen commit must not fetch.
    const broken: SourceConfig = { ...source, repoUrl: pathToFileURL(join(tmp, "missing")).href };
    const second = refreshSource(broken, {
      snapshotsDir: snaps,
      reportsDir: join(tmp, "reports"),
      now,
      resolveLatest: () => sha2,
      log: (m) => logs.push(m),
    });
    expect(second.status).toBe("no-change");
    expect(second.seenCommit).toBe(true);
    expect(logs.join("\n")).toContain("no change (seen commit)");
    // A dry run also reports it.
    const dry = refreshSource(broken, { snapshotsDir: snaps, dryRun: true, resolveLatest: () => sha2 });
    expect(dry.status).toBe("no-change");
    expect(existsSync(join(tmp, "reports"))).toBe(false);
  });

  it("refresh trusts the note only when the matched snapshot is still the newest", () => {
    const sha2 = commit("two, same files");
    pullSource(source, { commit: sha2, snapshotsDir: snaps, now });
    const sha3 = commit("three, changed", { "a.txt": "changed" });
    pullSource(source, { commit: sha3, snapshotsDir: snaps, now: () => new Date("2026-06-01T00:00:00.000Z") });
    // sha2 is in the note, and it matched sha1, which is no longer the newest snapshot.
    const r = refreshSource(source, { snapshotsDir: snaps, dryRun: true, resolveLatest: () => sha2 });
    expect(r.status).toBe("would-refresh");
    expect(r.seenCommit).toBeUndefined();
  });

  it("refresh ignores a broken note", () => {
    const sha2 = commit("two, same files");
    mkdirSync(join(dataDir, "seen"), { recursive: true });
    writeFileSync(join(dataDir, "seen", "seen-src.json"), "{ not json");
    const r = refreshSource(source, { snapshotsDir: snaps, dryRun: true, resolveLatest: () => sha2 });
    expect(r.status).toBe("would-refresh");
  });
});
