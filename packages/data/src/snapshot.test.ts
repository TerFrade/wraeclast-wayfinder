import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "./cli.js";
import { loadSnapshotSet, readSnapshotFile } from "./set.js";
import {
  buildManifest,
  hashFiles,
  manifestToJson,
  pullSource,
  sha256Bytes,
  STAGING_PREFIX,
  verifySnapshot,
  verifySources,
} from "./snapshot.js";
import type { SourceConfig } from "./sources.js";
import { blobPath, blobsDir } from "./store.js";

let tmp: string;
let repo: string;
let snaps: string;
let sha: string;

const git = (args: string[], cwd: string) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-test-"));
  repo = join(tmp, "repo");
  snaps = join(tmp, "data", "snapshots");
  mkdirSync(join(tmp, "data"), { recursive: true });
  mkdirSync(join(repo, "sub", "deep"), { recursive: true });
  git(["init", "--quiet"], repo);
  git(["config", "user.email", "t@example.invalid"], repo);
  git(["config", "user.name", "t"], repo);
  git(["config", "core.autocrlf", "false"], repo);
  git(["config", "uploadpack.allowFilter", "true"], repo);
  git(["config", "uploadpack.allowAnySHA1InWant", "true"], repo);
  writeFileSync(join(repo, "a.txt"), "alpha\r\nline2\r\n");
  writeFileSync(join(repo, "sub", "b.json"), '{"b":1}');
  writeFileSync(join(repo, "sub", "deep", "c.txt"), "gamma");
  git(["add", "-A"], repo);
  git(["commit", "--quiet", "-m", "init"], repo);
  sha = git(["rev-parse", "HEAD"], repo);
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const source = (includePath: string | null): SourceConfig => ({
  id: "test-src",
  name: "Test source",
  repoUrl: pathToFileURL(repo).href,
  includePath,
});
const fixedNow = () => new Date("2026-01-02T03:04:05.000Z");
const pull = (inc: string | null = null) =>
  pullSource(source(inc), { commit: sha, snapshotsDir: snaps, now: fixedNow });
const pullAt = (commit: string, inc: string | null = null, extra: object = {}) =>
  pullSource(source(inc), { commit, snapshotsDir: snaps, now: fixedNow, ...extra });
const snapDir = () => join(snaps, "test-src", sha);
const blobs = () => blobsDir(snaps);
const blobFile = (content: string) => blobPath(blobs(), sha256Bytes(Buffer.from(content)));
const commitAll = (msg: string): string => {
  git(["add", "-A"], repo);
  git(["commit", "--quiet", "-m", msg], repo);
  return git(["rev-parse", "HEAD"], repo);
};
const countBlobs = (): number => {
  if (!existsSync(blobs())) return 0;
  return readdirSync(blobs()).reduce((n, d) => n + readdirSync(join(blobs(), d)).length, 0);
};
const snapshotCount = (): number => {
  const d = join(snaps, "test-src");
  return existsSync(d) ? readdirSync(d).length : 0;
};
/** Make a version 1 snapshot (a files/ folder) by hand. */
function makeV1(id: string, commit: string, files: Record<string, string>): string {
  const dir = join(snaps, id, commit);
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(dir, "files", ...rel.split("/"));
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, text);
  }
  const m = buildManifest(
    { ...source(null), id },
    commit,
    "2026-01-01T00:00:00Z",
    "2026-01-02T00:00:00Z",
    hashFiles(join(dir, "files"), Object.keys(files)),
  );
  writeFileSync(join(dir, "manifest.json"), manifestToJson(m));
  return dir;
}

describe("hashing", () => {
  it("matches the known SHA-256 of 'abc'", () => {
    expect(sha256Bytes(Buffer.from("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  it("hashFiles gives size and hash", () => {
    const [f] = hashFiles(repo, ["sub/b.json"]);
    expect(f).toEqual({ path: "sub/b.json", bytes: 7, sha256: sha256Bytes(Buffer.from('{"b":1}')) });
  });
});

describe("manifest", () => {
  it("is deterministic and sorted", () => {
    const files = [
      { path: "z", bytes: 1, sha256: "1" },
      { path: "a", bytes: 2, sha256: "2" },
    ];
    const a = manifestToJson(buildManifest(source(null), sha, "d", "r", files, "blobs"));
    const b = manifestToJson(buildManifest(source(null), sha, "d", "r", [...files].reverse(), "blobs"));
    expect(a).toBe(b);
    expect(JSON.parse(a).files.map((f: { path: string }) => f.path)).toEqual(["a", "z"]);
  });
  it("pull makes a version 2 snapshot: only manifest.json and blobs, bytes unchanged (CRLF)", () => {
    const r = pull();
    expect(r.status).toBe("created");
    expect(r.files).toBe(3);
    expect(r.newBlobs).toBe(3);
    expect(readdirSync(snapDir())).toEqual(["manifest.json"]);
    const m = JSON.parse(readFileSync(join(snapDir(), "manifest.json"), "utf8"));
    expect(m).toMatchObject({
      manifestVersion: 2,
      storage: "blobs",
      sourceId: "test-src",
      commitSha: sha,
      retrievedAt: "2026-01-02T03:04:05.000Z",
      includedPath: null,
      license: "not stated upstream",
      patch: null,
      knownGaps: [],
    });
    expect(m.commitDate).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(readFileSync(blobFile("alpha\r\nline2\r\n"), "utf8")).toBe("alpha\r\nline2\r\n");
    const gammaHash = sha256Bytes(Buffer.from("gamma"));
    expect(blobFile("gamma")).toBe(join(blobs(), gammaHash.slice(0, 2), gammaHash));
    expect(countBlobs()).toBe(3);
    expect(readdirSync(join(tmp, "data")).filter((n) => n.startsWith(STAGING_PREFIX))).toEqual([]);
  });
  it("sparse path keeps only that folder", () => {
    const r = pull("sub/");
    expect(r.files).toBe(2);
    const m = JSON.parse(readFileSync(join(snapDir(), "manifest.json"), "utf8"));
    expect(m.files.map((f: { path: string }) => f.path)).toEqual(["sub/b.json", "sub/deep/c.txt"]);
  });
});

describe("shared store: pull rules", () => {
  it("a second pull of the same commit content makes nothing new", () => {
    pull();
    const r = pull();
    expect(r.status).toBe("exists");
    expect(snapshotCount()).toBe(1);
    expect(countBlobs()).toBe(3);
  });
  it("a new commit with the same included content makes no snapshot (source 3 style)", () => {
    const first = pull("sub/");
    expect(first.status).toBe("created");
    writeFileSync(join(repo, "other.txt"), "outside the included path");
    const sha2 = commitAll("outside change");
    const blobsBefore = countBlobs();
    const logs: string[] = [];
    const r = pullAt(sha2, "sub/", { log: (m: string) => logs.push(m) });
    expect(r.status).toBe("same");
    expect(r.sameAs).toBe(sha);
    expect(logs.join("\n")).toContain(`same content as snapshot ${sha}`);
    expect(existsSync(join(snaps, "test-src", sha2))).toBe(false);
    expect(snapshotCount()).toBe(1);
    expect(countBlobs()).toBe(blobsBefore);
  });
  it("a new commit that changes one file adds exactly one blob and one manifest", () => {
    pull();
    expect(countBlobs()).toBe(3);
    writeFileSync(join(repo, "sub", "b.json"), '{"b":2}');
    const sha2 = commitAll("change b");
    const r = pullAt(sha2);
    expect(r.status).toBe("created");
    expect(r.newBlobs).toBe(1);
    expect(countBlobs()).toBe(4);
    expect(readdirSync(join(snaps, "test-src", sha2))).toEqual(["manifest.json"]);
    expect(snapshotCount()).toBe(2);
    expect(verifySources(["test-src"], snaps).every((x) => x.problems.length === 0)).toBe(true);
  });
  it("a commit that adds a file makes a snapshot, a rename too", () => {
    pull();
    writeFileSync(join(repo, "new.txt"), "gamma"); // same bytes as c.txt: no new blob
    const sha2 = commitAll("add");
    const r2 = pullAt(sha2);
    expect(r2.status).toBe("created");
    expect(r2.files).toBe(4);
    expect(r2.newBlobs).toBe(0);
    git(["mv", "new.txt", "renamed.txt"], repo);
    const sha3 = commitAll("rename");
    const r3 = pullAt(sha3);
    expect(r3.status).toBe("created");
    expect(r3.newBlobs).toBe(0);
    expect(snapshotCount()).toBe(3);
  });
  it("compares with a version 1 snapshot as the newest", () => {
    makeV1("test-src", "f".repeat(40), { "a.txt": "alpha\r\nline2\r\n", "sub/b.json": '{"b":1}', "sub/deep/c.txt": "gamma" });
    const r = pull();
    expect(r.status).toBe("same");
    expect(r.sameAs).toBe("f".repeat(40));
    expect(countBlobs()).toBe(0);
    expect(existsSync(snapDir())).toBe(false);
  });
  it("never overwrites a blob, and refuses to reuse a corrupt blob of the right size", () => {
    pull();
    const f = blobFile("gamma");
    writeFileSync(f, "TAMPE"); // same size (5 bytes), different content
    writeFileSync(join(repo, "d.txt"), "gamma");
    const sha2 = commitAll("add d");
    const hash = sha256Bytes(Buffer.from("gamma"));
    expect(() => pullAt(sha2)).toThrow(new RegExp(`Blob ${hash} in the store is corrupt.*repair-blob ${hash}`));
    expect(readFileSync(f, "utf8")).toBe("TAMPE");
    expect(existsSync(join(snaps, "test-src", sha2))).toBe(false);
    expect(readdirSync(join(tmp, "data")).filter((n) => n.startsWith(STAGING_PREFIX))).toEqual([]);
  });
  it("refuses a blob that exists with a wrong size, and makes no snapshot", () => {
    pull();
    const f = blobFile("gamma");
    writeFileSync(f, "x");
    writeFileSync(join(repo, "e.txt"), "eps");
    const sha2 = commitAll("add e");
    expect(() => pullAt(sha2)).toThrow(/exists with 1 bytes.*repair-blob/);
    expect(existsSync(join(snaps, "test-src", sha2))).toBe(false);
    expect(readFileSync(f, "utf8")).toBe("x");
  });
});

describe("verify", () => {
  const run = () => verifySources(["test-src"], snaps)[0]!.problems;
  it("passes on a fresh snapshot", () => {
    pull();
    expect(run()).toEqual([]);
  });
  it("catches one changed byte in a blob", () => {
    pull();
    writeFileSync(blobFile('{"b":1}'), '{"b":2}');
    const p = run();
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: "changed", file: "sub/b.json" });
  });
  it("catches a missing blob", () => {
    pull();
    rmSync(blobFile("alpha\r\nline2\r\n"));
    expect(run()).toMatchObject([{ kind: "missing", file: "a.txt" }]);
  });
  it("does not report an unreferenced blob", () => {
    pull();
    const dir = join(blobs(), "00");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "0".repeat(64)), "orphan");
    expect(run()).toEqual([]);
  });
  it("reports an unsupported manifest version", () => {
    pull();
    const mp = join(snapDir(), "manifest.json");
    const m = JSON.parse(readFileSync(mp, "utf8"));
    writeFileSync(mp, JSON.stringify({ ...m, manifestVersion: 3 }));
    expect(run()).toMatchObject([{ kind: "manifest", detail: expect.stringMatching(/unsupported manifestVersion 3/) }]);
  });
});

describe("version 1 snapshots", () => {
  const c1 = "a".repeat(40);
  const dirV1 = () => join(snaps, "test-src", c1);
  it("still verify, and catch changed, missing and extra files", () => {
    makeV1("test-src", c1, { "a.txt": "A", "sub/b.json": "{}" });
    const run = () => verifySources(["test-src"], snaps)[0]!.problems;
    expect(run()).toEqual([]);
    writeFileSync(join(dirV1(), "files", "extra.txt"), "x");
    expect(run()).toMatchObject([{ kind: "extra", file: "extra.txt" }]);
    rmSync(join(dirV1(), "files", "extra.txt"));
    writeFileSync(join(dirV1(), "files", "a.txt"), "B");
    expect(run()).toMatchObject([{ kind: "changed", file: "a.txt" }]);
    rmSync(join(dirV1(), "files", "a.txt"));
    expect(run()).toMatchObject([{ kind: "missing", file: "a.txt" }]);
  });
  it("reports a symbolic link instead of throwing", (ctx) => {
    makeV1("test-src", c1, { "a.txt": "A" });
    try {
      symlinkSync(join(dirV1(), "files", "a.txt"), join(dirV1(), "files", "link.txt"));
    } catch {
      ctx.skip(); // the system does not allow links
      return;
    }
    expect(verifySources(["test-src"], snaps)[0]!.problems).toMatchObject([
      { kind: "manifest", detail: expect.stringMatching(/Symbolic link/) },
    ]);
  });
});

describe("load and read, version 1 and 2", () => {
  const cfg = (c: string) => ({ patch: "1.0.0", sources: { "test-src": { commit: c, patchVerified: false } } });
  const load = (c: string) => loadSnapshotSet(cfg(c), { snapshotsDir: snaps, requiredSources: ["test-src"], allowUnverified: true });
  it("loads and reads a version 2 snapshot", () => {
    pull();
    const set = load(sha);
    expect(readSnapshotFile(set, "test-src", "sub/b.json").toString()).toBe('{"b":1}');
  });
  it("loads and reads a version 1 snapshot", () => {
    const c = "a".repeat(40);
    makeV1("test-src", c, { "a.json": '{"ok":true}' });
    const set = load(c);
    expect(readSnapshotFile(set, "test-src", "a.json").toString()).toBe('{"ok":true}');
  });
  it("refuses a tampered blob", () => {
    pull();
    const set = load(sha);
    writeFileSync(blobFile('{"b":1}'), '{"b":9}');
    expect(() => readSnapshotFile(set, "test-src", "sub/b.json")).toThrow(/does not match its manifest hash/);
  });
  it("refuses a missing blob and a traversal path", () => {
    pull();
    const set = load(sha);
    rmSync(blobFile("gamma"));
    expect(() => readSnapshotFile(set, "test-src", "sub/deep/c.txt")).toThrow(/cannot be read/);
    expect(() => readSnapshotFile(set, "test-src", "../x")).toThrow(/not allowed/);
  });
  it("does not load a snapshot with a missing blob", () => {
    pull();
    rmSync(blobFile("gamma"));
    expect(() => load(sha)).toThrow(/does not verify/);
  });
});

describe("staging", () => {
  const stagingLeft = () => readdirSync(join(tmp, "data")).filter((n) => n.startsWith(STAGING_PREFIX));
  it("leaves no manifest and no staging folder when a write fails, and the next pull works", () => {
    let n = 0;
    const failing = (path: string, data: Uint8Array): void => {
      if (++n === 2) throw new Error("forced failure");
      writeFileSync(path, data);
    };
    expect(() => pullAt(sha, null, { writeFileHook: failing })).toThrow(/forced failure/);
    expect(existsSync(snapDir())).toBe(false);
    expect(stagingLeft()).toEqual([]);
    expect(countBlobs()).toBe(1); // one blob was complete. No manifest lists it. Prune handles it.
    const r = pull();
    expect(r.status).toBe("created");
    expect(r.newBlobs).toBe(2);
    expect(verifySources(["test-src"], snaps)[0]!.problems).toEqual([]);
  });
  it("ignores a leftover staging folder in verify", () => {
    pull();
    mkdirSync(join(tmp, "data", `${STAGING_PREFIX}abc`, "files"), { recursive: true });
    mkdirSync(join(snaps, `${STAGING_PREFIX}abc`), { recursive: true });
    const res = verifySources(["test-src"], snaps);
    expect(res).toHaveLength(1);
    expect(res[0]!.problems).toEqual([]);
  });
});

describe("verify edge cases", () => {
  const run = () => verifySources(["test-src"], snaps)[0]!.problems;
  it("reports a manifest with no files array", () => {
    pull();
    writeFileSync(join(snapDir(), "manifest.json"), JSON.stringify({ sourceId: "test-src", commitSha: sha }));
    expect(run()).toMatchObject([{ kind: "manifest", detail: expect.stringMatching(/no files array/) }]);
  });
  it("reports a snapshot folder with no manifest", () => {
    mkdirSync(snapDir(), { recursive: true });
    expect(verifySnapshot(snapDir(), "test-src", sha)).toMatchObject([{ kind: "manifest" }]);
  });
  it("cli verify exits 1 when there are no snapshots", () => {
    const empty = join(tmp, "empty");
    mkdirSync(empty);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(main(["verify", "all"], empty)).toBe(1);
      expect(log.mock.calls.flat().join("\n")).toMatch(/No snapshots found/);
    } finally {
      log.mockRestore();
    }
  });
  it("cli pull --commit without a value is an error", () => {
    expect(() => main(["pull", "pob-data-poe2", "--commit"])).toThrow(/--commit needs a value/);
    expect(() => main(["pull", "pob-data-poe2", "--commit", "--other"])).toThrow(/--commit needs a value/);
  });
});

describe("pull no-op", () => {
  it("does nothing when the snapshot exists and verifies", () => {
    pull();
    const before = readFileSync(join(snapDir(), "manifest.json"), "utf8");
    const r = pullSource(source(null), {
      commit: sha,
      snapshotsDir: snaps,
      now: () => new Date("2030-01-01T00:00:00Z"),
    });
    expect(r.status).toBe("exists");
    expect(readFileSync(join(snapDir(), "manifest.json"), "utf8")).toBe(before);
  });
  it("refuses and does not touch a snapshot that fails verification", () => {
    pull();
    const f = blobFile("gamma");
    writeFileSync(f, "tampered");
    expect(() => pull()).toThrow(/does not verify/);
    expect(readFileSync(f, "utf8")).toBe("tampered");
  });
  it("rejects a short commit", () => {
    expect(() => pullSource(source(null), { commit: "abc", snapshotsDir: snaps })).toThrow(/40/);
  });
});
