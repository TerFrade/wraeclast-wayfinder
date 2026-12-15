import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "./cli.js";
import { LEGACY_MANIFEST, migrateSources } from "./migrate.js";
import {
  buildManifest,
  hashFiles,
  manifestToJson,
  readStoredFile,
  sha256Bytes,
  STAGING_PREFIX,
  verifySnapshot,
  type Manifest,
} from "./snapshot.js";
import { blobPath, blobsDir } from "./store.js";

let tmp: string;
let snaps: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-migrate-"));
  snaps = join(tmp, "data", "snapshots");
  mkdirSync(snaps, { recursive: true });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const sha40 = (c: string): string => c.repeat(40);

/** Make a version 1 snapshot folder with files/ and a manifest. */
function makeV1(id: string, sha: string, files: Record<string, string>): string {
  const dir = join(snaps, id, sha);
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(dir, "files", ...rel.split("/"));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  const entries = hashFiles(join(dir, "files"), Object.keys(files).sort());
  const m = buildManifest(
    { id, name: "Test", repoUrl: "https://example.invalid/x", includePath: null },
    sha,
    "2026-01-01T00:00:00.000Z",
    "2026-01-02T00:00:00.000Z",
    entries,
  );
  writeFileSync(join(dir, "manifest.json"), manifestToJson(m));
  return dir;
}

const run = (ids: string[], extra: object = {}) =>
  migrateSources(ids, { snapshotsDir: snaps, freeBytes: () => 1e12, ...extra });
const blobCount = (): number => {
  const b = blobsDir(snaps);
  return existsSync(b) ? readdirSync(b).reduce((n, d) => n + readdirSync(join(b, d)).length, 0) : 0;
};
const readM = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
const treeList = (dir: string): string[] => {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(p.slice(tmp.length));
    }
  };
  walk(dir);
  return out.sort();
};

describe("migrate", () => {
  it("migrates a v1 snapshot: blobs match, manifest v2, old manifest kept, files/ kept", () => {
    const sha = sha40("a");
    const dir = makeV1("src", sha, { "a.txt": "alpha", "sub/b.json": '{"b":1}' });
    const v1Bytes = readFileSync(join(dir, "manifest.json"));
    const [r] = run(["src"]);
    expect(r!.status).toBe("migrated");
    expect(r!.newBlobs).toBe(2);
    const m = readM(dir);
    expect(m.manifestVersion).toBe(2);
    expect(m.storage).toBe("blobs");
    expect(m.files.map((f) => f.path)).toEqual(["a.txt", "sub/b.json"]);
    for (const f of m.files) {
      const blob = readFileSync(blobPath(blobsDir(snaps), f.sha256));
      expect(sha256Bytes(blob)).toBe(f.sha256);
      expect(blob.length).toBe(f.bytes);
    }
    expect(readFileSync(join(dir, LEGACY_MANIFEST)).equals(v1Bytes)).toBe(true);
    expect(existsSync(join(dir, "files", "a.txt"))).toBe(true);
    expect(verifySnapshot(dir, "src", sha)).toEqual([]);
    // No staging folder is left.
    expect(readdirSync(join(tmp, "data")).filter((n) => n.startsWith(STAGING_PREFIX))).toEqual([]);
  });

  it("verify reads blobs, not files/: removing or changing files/ does not matter", () => {
    const sha = sha40("a");
    const dir = makeV1("src", sha, { "a.txt": "alpha" });
    run(["src"]);
    writeFileSync(join(dir, "files", "a.txt"), "changed"); // leftover copy differs
    writeFileSync(join(dir, "files", "extra.txt"), "x"); // leftover extra file
    expect(verifySnapshot(dir, "src", sha)).toEqual([]);
    const m = readM(dir);
    expect(readStoredFile(dir, m, m.files[0]!).toString()).toBe("alpha");
    rmSync(join(dir, "files"), { recursive: true });
    expect(verifySnapshot(dir, "src", sha)).toEqual([]);
  });

  it("verify fails when a blob is missing or changed (it reads blobs)", () => {
    const sha = sha40("a");
    const dir = makeV1("src", sha, { "a.txt": "alpha" });
    run(["src"]);
    const f = readM(dir).files[0]!;
    const p = blobPath(blobsDir(snaps), f.sha256);
    writeFileSync(p, "ALPHA");
    expect(verifySnapshot(dir, "src", sha)[0]!.kind).toBe("changed");
    rmSync(p);
    expect(verifySnapshot(dir, "src", sha)[0]!.kind).toBe("missing");
  });

  it("deduplicates identical files across two snapshots", () => {
    makeV1("src", sha40("a"), { "a.txt": "same", "b.txt": "only-a" });
    makeV1("src", sha40("b"), { "a.txt": "same", "c.txt": "only-b" });
    const rs = run(["src"]);
    expect(rs.map((r) => r.status)).toEqual(["migrated", "migrated"]);
    expect(rs[0]!.newBlobs).toBe(2);
    expect(rs[1]!.newBlobs).toBe(1);
    expect(rs[1]!.reusedBlobs).toBe(1);
    expect(blobCount()).toBe(3);
  });

  it("is idempotent: a v2 snapshot is skipped and nothing changes", () => {
    const dir = makeV1("src", sha40("a"), { "a.txt": "alpha" });
    run(["src"]);
    const before = treeList(tmp);
    const manifestBytes = readFileSync(join(dir, "manifest.json"));
    const [r] = run(["src"]);
    expect(r!.status).toBe("skipped");
    expect(r!.message).toMatch(/already version 2/);
    expect(treeList(tmp)).toEqual(before);
    expect(readFileSync(join(dir, "manifest.json")).equals(manifestBytes)).toBe(true);
  });

  it("finishes after a failure halfway: v1 manifest stays, a re-run reuses blobs", () => {
    const sha = sha40("a");
    const dir = makeV1("src", sha, { "a.txt": "alpha", "b.txt": "beta", "c.txt": "gamma" });
    const v1Bytes = readFileSync(join(dir, "manifest.json"));
    let calls = 0;
    const [bad] = run(["src"], {
      writeFileHook: (p: string, d: Uint8Array) => {
        if (++calls === 3) throw new Error("injected failure");
        writeFileSync(p, d);
      },
    });
    expect(bad!.status).toBe("failed");
    expect(bad!.message).toMatch(/injected failure/);
    expect(readFileSync(join(dir, "manifest.json")).equals(v1Bytes)).toBe(true); // still v1
    expect(existsSync(join(dir, LEGACY_MANIFEST))).toBe(false);
    expect(blobCount()).toBe(2);
    expect(readdirSync(join(tmp, "data")).filter((n) => n.startsWith(STAGING_PREFIX))).toEqual([]);
    const [ok] = run(["src"]);
    expect(ok!.status).toBe("migrated");
    expect(ok!.newBlobs).toBe(1);
    expect(ok!.reusedBlobs).toBe(2);
    expect(verifySnapshot(dir, "src", sha)).toEqual([]);
  });

  it("re-run works when manifest.v1.json exists and manifest.json is still v1", () => {
    const sha = sha40("a");
    const dir = makeV1("src", sha, { "a.txt": "alpha" });
    writeFileSync(join(dir, LEGACY_MANIFEST), readFileSync(join(dir, "manifest.json")));
    expect(run(["src"])[0]!.status).toBe("migrated");
  });

  it("refuses when manifest.v1.json exists with other content (never overwrites)", () => {
    const dir = makeV1("src", sha40("a"), { "a.txt": "alpha" });
    writeFileSync(join(dir, LEGACY_MANIFEST), "other");
    const [r] = run(["src"]);
    expect(r!.status).toBe("failed");
    expect(readFileSync(join(dir, LEGACY_MANIFEST), "utf8")).toBe("other");
    expect(readM(dir).manifestVersion).toBeUndefined();
  });

  it("dry run prints counts and changes nothing", () => {
    makeV1("src", sha40("a"), { "a.txt": "same", "b.txt": "only-a" });
    makeV1("src", sha40("b"), { "a.txt": "same", "c.txt": "only-b" });
    const before = treeList(tmp);
    const rs = run(["src"], { dryRun: true });
    expect(rs.map((r) => r.status)).toEqual(["dry-run", "dry-run"]);
    expect(rs[0]!.newBlobs).toBe(2);
    expect(rs[0]!.newBlobBytes).toBe("same".length + "only-a".length);
    expect(rs[1]!.newBlobs).toBe(1);
    expect(rs[1]!.reusedBlobs).toBe(1);
    expect(treeList(tmp)).toEqual(before);
    expect(existsSync(blobsDir(snaps))).toBe(false);
  });

  it("refuses when free space is less than needed plus 10 percent", () => {
    const dir = makeV1("src", sha40("a"), { "a.txt": "x".repeat(1000) });
    const before = treeList(tmp);
    const [r] = run(["src"], { freeBytes: () => 1050 });
    expect(r!.status).toBe("failed");
    expect(r!.message).toMatch(/free disk space/);
    expect(treeList(tmp)).toEqual(before);
    expect(readM(dir).manifestVersion).toBeUndefined();
    expect(run(["src"], { freeBytes: () => 1100 })[0]!.status).toBe("migrated");
  });

  it("a corrupted v1 file stops the migration and changes nothing", () => {
    const dir = makeV1("src", sha40("a"), { "a.txt": "alpha", "b.txt": "beta" });
    writeFileSync(join(dir, "files", "b.txt"), "BETA");
    const before = treeList(tmp);
    const [r] = run(["src"]);
    expect(r!.status).toBe("failed");
    expect(r!.message).toMatch(/does not verify/);
    expect(treeList(tmp)).toEqual(before);
    expect(readM(dir).manifestVersion).toBeUndefined();
  });

  it("a corrupted snapshot does not stop the next snapshot", () => {
    const bad = makeV1("src", sha40("a"), { "a.txt": "alpha" });
    makeV1("src", sha40("b"), { "z.txt": "zeta" });
    writeFileSync(join(bad, "files", "a.txt"), "ALPHA");
    expect(run(["src"]).map((r) => r.status)).toEqual(["failed", "migrated"]);
  });
});

describe("migrate --remove-legacy", () => {
  it("removes only files/ and keeps manifests and blobs", () => {
    const sha = sha40("a");
    const dir = makeV1("src", sha, { "a.txt": "alpha", "sub/b.txt": "beta" });
    run(["src"]);
    const blobsBefore = blobCount();
    const [r] = run(["src"], { removeLegacy: true });
    expect(r!.status).toBe("removed");
    expect(existsSync(join(dir, "files"))).toBe(false);
    expect(existsSync(join(dir, LEGACY_MANIFEST))).toBe(true);
    expect(existsSync(join(dir, "manifest.json"))).toBe(true);
    expect(blobCount()).toBe(blobsBefore);
    expect(verifySnapshot(dir, "src", sha)).toEqual([]);
    // A second run has nothing to remove.
    expect(run(["src"], { removeLegacy: true })[0]!.status).toBe("skipped");
  });

  it("refuses when a blob is missing", () => {
    const sha = sha40("a");
    const dir = makeV1("src", sha, { "a.txt": "alpha", "b.txt": "beta" });
    run(["src"]);
    rmSync(blobPath(blobsDir(snaps), sha256Bytes(Buffer.from("beta"))));
    const [r] = run(["src"], { removeLegacy: true });
    expect(r!.status).toBe("failed");
    expect(existsSync(join(dir, "files", "b.txt"))).toBe(true);
  });

  it("refuses when a files/ file has no matching blob (extra file)", () => {
    const dir = makeV1("src", sha40("a"), { "a.txt": "alpha" });
    run(["src"]);
    writeFileSync(join(dir, "files", "extra.txt"), "no blob for this");
    const [r] = run(["src"], { removeLegacy: true });
    expect(r!.status).toBe("failed");
    expect(r!.message).toMatch(/extra\.txt/);
    expect(existsSync(join(dir, "files", "a.txt"))).toBe(true);
  });

  it("skips a v1 snapshot and does not remove its files/", () => {
    const dir = makeV1("src", sha40("a"), { "a.txt": "alpha" });
    const [r] = run(["src"], { removeLegacy: true });
    expect(r!.status).toBe("skipped");
    expect(existsSync(join(dir, "files", "a.txt"))).toBe(true);
  });

  it("dry run removes nothing", () => {
    const dir = makeV1("src", sha40("a"), { "a.txt": "alpha" });
    run(["src"]);
    const [r] = run(["src"], { removeLegacy: true, dryRun: true });
    expect(r!.status).toBe("dry-run");
    expect(existsSync(join(dir, "files", "a.txt"))).toBe(true);
  });
});

describe("migrate command line", () => {
  it("runs migrate with --dry-run and returns 0", () => {
    makeV1("repoe-poe2", sha40("a"), { "a.txt": "alpha" });
    const before = treeList(tmp);
    expect(main(["migrate", "repoe-poe2", "--dry-run"], snaps)).toBe(0);
    expect(treeList(tmp)).toEqual(before);
  });
  it("rejects an unknown option", () => {
    expect(() => main(["migrate", "--bad"], snaps)).toThrow(/Unknown option/);
  });
});
