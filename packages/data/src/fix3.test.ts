// Tests for fix round 3: prune recheck, bad records, branded sets, linked snapshot folders,
// records and seen folders, the patch rule, patch warnings and the blob subfolder block.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkSources } from "./check.js";
import { main as cliMain } from "./cli.js";
import * as api from "./index.js";
import { migrateSources } from "./migrate.js";
import { applyPrune, planPrune } from "./prune.js";
import { newRecord, readRecord, recordPath, writeRecord } from "./records.js";
import { addSeen, readSeen } from "./seen.js";
import {
  inspectSnapshotSet,
  loadSnapshotSet,
  parseSnapshotSetConfig,
  patchMatchesLabel,
  readSnapshotFile,
  readSnapshotJson,
  SnapshotSetError,
  type SnapshotSetConfig,
} from "./set.js";
import { buildManifest, hashFiles, manifestToJson, sha256Bytes, verifySources } from "./snapshot.js";
import { SOURCES } from "./sources.js";
import { blobPath, blobsDir } from "./store.js";

let tmp: string;
let data: string;
let snaps: string;
const c40 = (i: number): string => i.toString(16).padStart(40, "0");
const day = (i: number): string => `2026-0${i}-01T00:00:00Z`;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-fix3-"));
  data = join(tmp, "data");
  snaps = join(data, "snapshots");
  mkdirSync(snaps, { recursive: true });
  mkdirSync(join(data, "blobs"), { recursive: true });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function link(target: string, at: string): void {
  symlinkSync(target, at, "junction");
}
/** Move a folder out of the store and put a junction in its place. */
function swapToLink(path: string, outside: string): void {
  renameSync(path, outside);
  link(outside, path);
}

// ---------- helpers for prune (version 2 snapshots) ----------

function writeBlob(content: string): { path: string; bytes: number; sha256: string } {
  const h = sha256Bytes(Buffer.from(content));
  mkdirSync(join(blobsDir(snaps), h.slice(0, 2)), { recursive: true });
  writeFileSync(join(blobsDir(snaps), h.slice(0, 2), h), content);
  return { path: `f${h.slice(0, 4)}`, bytes: Buffer.byteLength(content), sha256: h };
}

function writeSnapshot(src: string, commit: string, date: string, files: object[], patch: string | null = null): string {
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
      commitDate: date,
      retrievedAt: date,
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

const popts = (keep = 3) => ({ snapshotsDir: snaps, keep, allSourceIds: ["s1"] });

/** Five snapshots of s1. Each has a shared blob and one blob of its own. */
function five(): { shared: { sha256: string }; own: { sha256: string; path: string; bytes: number }[] } {
  const shared = writeBlob("shared");
  const own: { sha256: string; path: string; bytes: number }[] = [];
  for (let i = 1; i <= 5; i++) {
    const o = writeBlob(`own-${i}`);
    own.push(o);
    writeSnapshot("s1", c40(i), day(i), [shared, o]);
  }
  return { shared, own };
}

describe("1. prune checks the store again before each removal", () => {
  it("stops when the source folder becomes a link after the first removal", () => {
    five();
    const outside = join(tmp, "VICTIM-s1");
    // The trap holds a folder with the name of the second planned removal (snapshot 1).
    const trap = join(tmp, "trap");
    mkdirSync(join(trap, c40(1)), { recursive: true });
    writeFileSync(join(trap, c40(1), "precious.txt"), "precious");
    let swapped = false;
    expect(() =>
      applyPrune(["s1"], popts(), () => {
        if (swapped) return;
        swapped = true;
        renameSync(join(snaps, "s1"), outside);
        link(trap, join(snaps, "s1"));
      }),
    ).toThrow(/source folder.*junction[\s\S]*Already removed: 1 snapshot\(s\) \(s1\/0{39}2\)/);
    expect(existsSync(join(trap, c40(1), "precious.txt"))).toBe(true);
    expect(existsSync(join(data, ".prune.lock"))).toBe(false);
  });

  it("stops when the blobs folder becomes a link", () => {
    const { own } = five();
    const outside = join(tmp, "VICTIM-blobs");
    let swapped = false;
    expect(() =>
      applyPrune(["s1"], popts(), () => {
        if (swapped) return;
        swapped = true;
        swapToLink(blobsDir(snaps), outside);
      }),
    ).toThrow(/blobs folder.*junction/);
    // The own blob of the first snapshot is in the moved folder. No blob was removed.
    expect(existsSync(blobPath(outside, own[0]!.sha256))).toBe(true);
    expect(existsSync(join(data, ".prune.lock"))).toBe(false);
  });

  it("stops when a blob subfolder becomes a link", () => {
    const { own } = five();
    const victim = join(tmp, "VICTIM-sub");
    mkdirSync(victim);
    writeFileSync(join(victim, own[0]!.sha256), "precious");
    let swapped = false;
    expect(() =>
      applyPrune(["s1"], popts(), (m) => {
        // Swap after the last snapshot removal, before the blob batches.
        if (swapped || !m.includes(c40(1))) return;
        swapped = true;
        const sub = join(blobsDir(snaps), own[0]!.sha256.slice(0, 2));
        // Move the real subfolder away. Keep other blobs of the prefix in the moved folder.
        renameSync(sub, `${sub}.orig`);
        link(victim, sub);
      }),
    ).toThrow(/blob subfolder.*junction[\s\S]*Already removed: 2 snapshot\(s\)/);
    expect(readFileSync(join(victim, own[0]!.sha256), "utf8")).toBe("precious");
    expect(existsSync(join(data, ".prune.lock"))).toBe(false);
  });

  it("stops when the next snapshot folder becomes a link", () => {
    five();
    const victim = join(tmp, "VICTIM-snap");
    mkdirSync(victim);
    writeFileSync(join(victim, "precious.txt"), "precious");
    let swapped = false;
    expect(() =>
      applyPrune(["s1"], popts(), () => {
        if (swapped) return;
        swapped = true;
        // The first removal is snapshot 2 (the code removes the newer one first). Swap snapshot 1, the next one.
        rmSync(join(snaps, "s1", c40(1)), { recursive: true });
        link(victim, join(snaps, "s1", c40(1)));
      }),
    ).toThrow(/snapshot folder.*(junction|link)/);
    expect(readFileSync(join(victim, "precious.txt"), "utf8")).toBe("precious");
    expect(existsSync(join(data, ".prune.lock"))).toBe(false);
  });

  it("stops when a planned blob becomes a folder", () => {
    const { own } = five();
    let swapped = false;
    const keepInside = join(tmp, "keep.txt");
    writeFileSync(keepInside, "x");
    expect(() =>
      applyPrune(["s1"], popts(), (m) => {
        if (swapped || !m.includes(c40(1))) return;
        swapped = true;
        const bp = blobPath(blobsDir(snaps), own[0]!.sha256);
        rmSync(bp);
        mkdirSync(bp);
        writeFileSync(join(bp, "precious.txt"), "precious");
      }),
    ).toThrow(/not a regular file[\s\S]*Already removed: 2 snapshot/);
    expect(existsSync(join(blobPath(blobsDir(snaps), own[0]!.sha256), "precious.txt"))).toBe(true);
  });

  it("a normal run still removes snapshots and blobs", () => {
    five();
    const r = applyPrune(["s1"], popts());
    expect(r.removedSnapshots).toHaveLength(2);
    expect(r.removedBlobs).toBe(2);
  });
});

describe("8. a linked blob subfolder that holds a kept blob blocks the plan", () => {
  it("lists a blocker and apply removes nothing", () => {
    const { shared } = five();
    const sub = join(blobsDir(snaps), shared.sha256.slice(0, 2));
    swapToLink(sub, join(tmp, "outside-sub"));
    const plan = planPrune(["s1"], popts());
    expect(plan.blockers.join(" ")).toMatch(/blob subfolder.*junction/);
    expect(() => applyPrune(["s1"], popts())).toThrow(/junction/);
    expect(readdirSync(join(snaps, "s1"))).toHaveLength(5);
  });
});

// ---------- helpers for the loader (real source ids) ----------

const SHAS: Record<string, string> = {
  "ggg-skilltree": "1".repeat(40),
  "repoe-poe2": "2".repeat(40),
  "pob-data-poe2": "3".repeat(40),
};

function makeLoaderSnapshot(id: string, patch: unknown): void {
  const src = SOURCES.find((s) => s.id === id)!;
  const sha = SHAS[id]!;
  const snap = join(snaps, id, sha);
  const abs = join(snap, "files", "a.json");
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, '{"ok":true}');
  const m = buildManifest(src, sha, "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", hashFiles(join(snap, "files"), ["a.json"]));
  (m as unknown as { patch: unknown }).patch = patch;
  writeFileSync(join(snap, "manifest.json"), manifestToJson(m));
}
function makeAll(patch: unknown = null): void {
  for (const id of Object.keys(SHAS)) makeLoaderSnapshot(id, patch);
}
function config(patch = "1.0.0", verified = true): SnapshotSetConfig {
  const sources: SnapshotSetConfig["sources"] = {};
  for (const id of Object.keys(SHAS)) sources[id] = { commit: SHAS[id]!, patchVerified: verified };
  return { patch, sources };
}
function makeRecord(id: string, patch: string | null): void {
  writeRecord(snaps, newRecord(id, SHAS[id]!, { patch, patchSource: patch === null ? null : { path: "version.txt", text: patch } }));
}
const load = (c: SnapshotSetConfig = config(), allow = false) => loadSnapshotSet(c, { snapshotsDir: snaps, allowUnverified: allow });

describe("2. a bad record is always refused", () => {
  function recordSetup(): string {
    makeAll("1.0.0");
    makeRecord("repoe-poe2", "1.0.1"); // a mismatch that the bad record would hide
    return recordPath(snaps, "repoe-poe2", SHAS["repoe-poe2"]!);
  }
  it("a missing record file means no record", () => {
    makeAll("1.0.0");
    expect(load().sources.every((s) => s.recordPatch === null)).toBe(true);
  });
  it("refuses invalid JSON and names the file, also with allowUnverified", () => {
    const p = recordSetup();
    writeFileSync(p, "{ not json");
    expect(() => load(config(), true)).toThrow(SnapshotSetError);
    expect(() => load(config(), true)).toThrow(/repoe-poe2[\s\S]*\.json/);
    expect(() => load()).toThrow(/cannot be used/);
  });
  it("refuses a record with an extra key", () => {
    const p = recordSetup();
    const good = JSON.parse(readFileSync(p, "utf8")) as object;
    writeFileSync(p, JSON.stringify({ ...good, extra: 1 }));
    expect(() => load(config(), true)).toThrow(/Record is not valid/);
  });
  it("refuses a record path that is a folder", () => {
    const p = recordSetup();
    rmSync(p);
    mkdirSync(p);
    expect(() => load(config(), true)).toThrow(SnapshotSetError);
    expect(() => load(config(), true)).toThrow(/repoe-poe2/);
  });
  it("the set command also fails on a bad record", () => {
    const p = recordSetup();
    writeFileSync(p, "{ not json");
    const setFile = join(tmp, "set.json");
    writeFileSync(setFile, JSON.stringify(config()));
    expect(() => cliMain(["set", "--allow-unverified"], snaps, setFile)).toThrow(/cannot be used/);
  });
});

describe("3. readSnapshotFile needs a set from loadSnapshotSet", () => {
  it("accepts the loaded set", () => {
    makeAll("1.0.0");
    const set = load();
    expect(readSnapshotFile(set, "repoe-poe2", "a.json").toString()).toBe('{"ok":true}');
    expect(readSnapshotJson(set, "repoe-poe2", "a.json")).toEqual({ ok: true });
  });
  it("refuses a spread copy, a hand-made set and an inspect result (reviewer case B9)", () => {
    makeAll("1.0.1");
    const insp = inspectSnapshotSet(config("1.0.0", false), { snapshotsDir: snaps });
    const forged = { ...insp, hasUnverifiedPatch: false, warnings: [] };
    expect(() => readSnapshotFile(forged, "repoe-poe2", "a.json")).toThrow(/did not come from loadSnapshotSet/);
    expect(() => readSnapshotJson(forged, "repoe-poe2", "a.json")).toThrow(/did not come from loadSnapshotSet/);
    makeAll("1.0.0");
    const good = load();
    expect(() => readSnapshotFile({ ...good }, "repoe-poe2", "a.json")).toThrow(SnapshotSetError);
    expect(() => readSnapshotFile({ patch: "1.0.0", sources: [], hasUnverifiedPatch: false, warnings: [] }, "repoe-poe2", "a.json")).toThrow(SnapshotSetError);
    expect(() => readSnapshotFile(null as never, "repoe-poe2", "a.json")).toThrow(SnapshotSetError);
  });
  it("index.ts does not export inspectSnapshotSet or judgePatches", () => {
    expect("inspectSnapshotSet" in api).toBe(false);
    expect("judgePatches" in api).toBe(false);
  });
});

describe("4. a linked snapshot folder is refused", () => {
  it("loader refuses it", () => {
    makeAll("1.0.0");
    const p = join(snaps, "repoe-poe2", SHAS["repoe-poe2"]!);
    swapToLink(p, join(tmp, "outside-snap"));
    expect(() => load()).toThrow(/snapshot folder is a symbolic link or a junction/);
  });
  it("check, verify and migrate refuse it, and migrate changes nothing first", () => {
    // A version 1 snapshot that migrate would change, and a linked snapshot after it in sort order.
    const src = SOURCES[0]!;
    const sha = c40(1);
    const abs = join(snaps, "s1", sha, "files", "a.json");
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, "{}");
    const m = buildManifest({ ...src, id: "s1" }, sha, day(1), day(1), hashFiles(join(snaps, "s1", sha, "files"), ["a.json"]));
    writeFileSync(join(snaps, "s1", sha, "manifest.json"), manifestToJson(m));
    const other = writeSnapshot("s1", c40(2), day(2), []);
    swapToLink(other, join(tmp, "outside-snap"));
    expect(() => checkSources(["s1"], snaps)).toThrow(/junction/);
    expect(() => verifySources(["s1"], snaps)).toThrow(/junction/);
    expect(() => migrateSources(["s1"], { snapshotsDir: snaps })).toThrow(/junction/);
    expect(existsSync(blobsDir(snaps)) && readdirSync(blobsDir(snaps)).length).toBe(0);
    expect(JSON.parse(readFileSync(join(snaps, "s1", sha, "manifest.json"), "utf8")).manifestVersion).toBeUndefined();
  });
});

describe("5. records and seen folders must be plain", () => {
  it("refuses a linked records folder for read and write", () => {
    const outside = join(tmp, "outside-records");
    mkdirSync(join(outside, "s1"), { recursive: true });
    link(outside, join(data, "records"));
    expect(() => readRecord(snaps, "s1", c40(1))).toThrow(/records folder.*junction/);
    expect(() => writeRecord(snaps, newRecord("s1", c40(1), { patch: null, patchSource: null }))).toThrow(/records folder.*junction/);
    expect(readdirSync(join(outside, "s1"))).toHaveLength(0);
  });
  it("refuses a linked records source folder", () => {
    const outside = join(tmp, "outside-rs");
    mkdirSync(outside);
    mkdirSync(join(data, "records"));
    link(outside, join(data, "records", "s1"));
    expect(() => readRecord(snaps, "s1", c40(1))).toThrow(/junction/);
    expect(() => writeRecord(snaps, newRecord("s1", c40(1), { patch: null, patchSource: null }))).toThrow(/junction/);
    expect(readdirSync(outside)).toHaveLength(0);
  });
  it("refuses a linked seen folder for read and write", () => {
    const outside = join(tmp, "outside-seen");
    mkdirSync(outside);
    link(outside, join(data, "seen"));
    expect(() => readSeen(snaps, "s1")).toThrow(/seen folder.*junction/);
    expect(() => addSeen(snaps, "s1", { commit: c40(9), matchedSnapshot: c40(1), date: "2026-01-01", includedPath: null })).toThrow(/junction/);
    expect(readdirSync(outside)).toHaveLength(0);
  });
  it("a normal records and seen folder still work", () => {
    writeRecord(snaps, newRecord("s1", c40(1), { patch: "1.0.0", patchSource: { path: "v", text: "1.0.0" } }));
    expect(readRecord(snaps, "s1", c40(1))?.patch).toBe("1.0.0");
    addSeen(snaps, "s1", { commit: c40(9), matchedSnapshot: c40(1), date: "2026-01-01", includedPath: null });
    expect(readSeen(snaps, "s1").entries).toHaveLength(1);
  });
});

describe("6. the patch rule (D-035)", () => {
  it("matches the label and one or two numeric tail segments only", () => {
    for (const p of ["1.0.0", "1.0.0.4", "1.0.0.0", "1.0.0.10", "1.0.0.4.5"]) expect(patchMatchesLabel("1.0.0", p), p).toBe(true);
    for (const p of ["1.0.0.4.5.6", "1.0.0.04", "1.0.0.00", "1.0.0.", "1.0.0.x", "1.0.1", "1.0.00", "1.0.0.4 ", "1.0.0.4\n", "1.0.0.４"]) {
      expect(patchMatchesLabel("1.0.0", p), JSON.stringify(p)).toBe(false);
    }
  });
  it("refuses a record or manifest patch with more than two tail segments", () => {
    makeAll(null);
    makeRecord("repoe-poe2", "1.0.0.4.5.6");
    expect(() => load(config(), true)).toThrow(/record patch "1.0.0.4.5.6"/);
  });
  it("the set file label has digits and single dots only", () => {
    for (const bad of ["", "1.0.", ".1", "1..0", "v1.0.0", "1.0.0 ", "1.0.x", "1.0.0\n"]) {
      expect(() => parseSnapshotSetConfig({ patch: bad, sources: {} }), JSON.stringify(bad)).toThrow(SnapshotSetError);
    }
    expect(parseSnapshotSetConfig({ patch: "1.0.0", sources: {} }).patch).toBe("1.0.0");
  });
  it("a manifest patch that is not text or null gives a clear error, not a TypeError", () => {
    for (const bad of [1, ["1.0.0"], { a: 1 }, true]) {
      rmSync(snaps, { recursive: true, force: true });
      mkdirSync(snaps);
      makeAll(bad);
      let err: unknown;
      try {
        load();
      } catch (e) {
        err = e;
      }
      expect(err, JSON.stringify(bad)).toBeInstanceOf(SnapshotSetError);
      expect((err as Error).message).toMatch(/manifest patch .* is not text or null/);
    }
  });
});

describe("7. a warning when sources show different known patches", () => {
  it("the loader result has the warning and the load works", () => {
    makeAll(null);
    makeRecord("repoe-poe2", "1.0.0.4");
    makeRecord("ggg-skilltree", "1.0.0.5");
    makeRecord("pob-data-poe2", "1.0.0.4");
    const set = load();
    expect(set.warnings).toHaveLength(1);
    expect(set.warnings[0]).toMatch(/1\.0\.0\.4 \(.*repoe-poe2 record.*\)/);
    expect(set.warnings[0]).toMatch(/1\.0\.0\.5 \(ggg-skilltree record\)/);
  });
  it("no warning when all known patches are the same", () => {
    makeAll("1.0.0.4");
    expect(load().warnings).toEqual([]);
    rmSync(snaps, { recursive: true, force: true });
    mkdirSync(snaps);
    makeAll(null);
    expect(load(config(), true).warnings).toEqual([]);
  });
  it("the set command prints WARNING and still exits 0", () => {
    makeAll(null);
    makeRecord("repoe-poe2", "1.0.0.4");
    makeRecord("ggg-skilltree", "1.0.0.5");
    makeRecord("pob-data-poe2", "1.0.0.4");
    const setFile = join(tmp, "set.json");
    writeFileSync(setFile, JSON.stringify(config()));
    const lines: string[] = [];
    const orig = console.log;
    console.log = (m: string) => lines.push(m);
    let code: number;
    try {
      code = cliMain(["set"], snaps, setFile);
    } finally {
      console.log = orig;
    }
    expect(code).toBe(0);
    expect(lines.join("\n")).toMatch(/WARNING: The sources show different known patches/);
    expect(lines.join("\n")).toContain("Set: loaded.");
  });
});
