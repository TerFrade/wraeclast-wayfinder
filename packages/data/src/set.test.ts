import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main as cliMain } from "./cli.js";
import { newRecord, writeRecord } from "./records.js";
import {
  inspectSnapshotSet,
  judgePatches,
  loadSnapshotSet,
  parseSnapshotSetConfig,
  patchMatchesLabel,
  readSnapshotSetFile,
  SnapshotSetError,
  type SnapshotSetConfig,
} from "./set.js";
import { buildManifest, hashFiles, manifestToJson } from "./snapshot.js";
import { SOURCES } from "./sources.js";

let tmp: string;
/** The snapshots folder: <tmp>/data/snapshots. Records go to <tmp>/data/records. */
let snaps: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-set-"));
  snaps = join(tmp, "data", "snapshots");
  mkdirSync(snaps, { recursive: true });
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const SHAS: Record<string, string> = {
  "ggg-skilltree": "1".repeat(40),
  "repoe-poe2": "2".repeat(40),
  "pob-data-poe2": "3".repeat(40),
};

function makeSnapshot(id: string, patch: string | null): void {
  const src = SOURCES.find((s) => s.id === id)!;
  const sha = SHAS[id]!;
  const snap = join(snaps, id, sha);
  const abs = join(snap, "files", "a.json");
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, "{}");
  const m = buildManifest(src, sha, "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", hashFiles(join(snap, "files"), ["a.json"]));
  m.patch = patch;
  writeFileSync(join(snap, "manifest.json"), manifestToJson(m));
}

function config(patch = "1.0.0", verified = false): SnapshotSetConfig {
  const sources: SnapshotSetConfig["sources"] = {};
  for (const id of Object.keys(SHAS)) sources[id] = { commit: SHAS[id]!, patchVerified: verified };
  return { patch, sources };
}

function makeRecord(id: string, patch: string | null): void {
  writeRecord(snaps, newRecord(id, SHAS[id]!, { patch, patchSource: patch === null ? null : { path: "version.txt", text: patch } }));
}

function makeAll(patch: string | null = null): void {
  for (const id of Object.keys(SHAS)) makeSnapshot(id, patch);
}

describe("loadSnapshotSet", () => {
  it("loads a set with null patches that are marked unverified, and returns the flag", () => {
    makeAll(null);
    const set = loadSnapshotSet(config(), { snapshotsDir: snaps, allowUnverified: true });
    expect(set.patch).toBe("1.0.0");
    expect(set.sources).toHaveLength(3);
    expect(set.hasUnverifiedPatch).toBe(true);
    expect(set.sources.every((s) => !s.patchVerified && s.manifestPatch === null)).toBe(true);
  });

  it("loads a set when all known patches equal the declared label", () => {
    makeAll("1.0.0");
    const set = loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps });
    expect(set.hasUnverifiedPatch).toBe(false);
  });

  it("refuses when two manifests have different known patches", () => {
    makeSnapshot("ggg-skilltree", "1.0.0");
    makeSnapshot("repoe-poe2", "0.4.0");
    makeSnapshot("pob-data-poe2", "1.0.0");
    expect(() => loadSnapshotSet(config(), { snapshotsDir: snaps })).toThrow(/Patch mixing refused/);
  });

  it("refuses when a known patch differs from the declared label", () => {
    makeAll("0.4.0");
    expect(() => loadSnapshotSet(config("1.0.0"), { snapshotsDir: snaps })).toThrow(/does not match the declared patch "1.0.0"/);
  });

  it("refuses a null patch that the set file marks as verified, unless allowed", () => {
    makeAll(null);
    expect(() => loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps })).toThrow(/patchVerified true, but the source has no known patch/);
    const set = loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps, allowUnverified: true });
    expect(set.hasUnverifiedPatch).toBe(true);
    expect(set.sources.every((s) => !s.patchVerified && s.configVerified)).toBe(true);
  });

  it("refuses an unverified set by default and names each source and the way to allow it", () => {
    makeAll(null);
    let msg = "";
    try {
      loadSnapshotSet(config(), { snapshotsDir: snaps });
    } catch (e) {
      msg = (e as Error).message;
    }
    for (const id of Object.keys(SHAS)) expect(msg).toContain(`"${id}"`);
    expect(msg).toContain("allowUnverified");
    expect(msg).toContain("--allow-unverified");
    const set = loadSnapshotSet(config(), { snapshotsDir: snaps, allowUnverified: true });
    expect(set.hasUnverifiedPatch).toBe(true);
  });

  it("names only the unverified source", () => {
    makeAll("1.0.0");
    const cfg = config("1.0.0", true);
    cfg.sources["repoe-poe2"]!.patchVerified = false;
    expect(() => loadSnapshotSet(cfg, { snapshotsDir: snaps })).toThrow(/"repoe-poe2"/);
    try {
      loadSnapshotSet(cfg, { snapshotsDir: snaps });
    } catch (e) {
      expect((e as Error).message).not.toContain('"ggg-skilltree"');
    }
  });

  it("loads a verified source with a matching record patch and no manifest patch", () => {
    makeAll(null);
    for (const id of Object.keys(SHAS)) makeRecord(id, "1.0.0.4");
    const set = loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps });
    expect(set.hasUnverifiedPatch).toBe(false);
    expect(set.sources.every((s) => s.patchVerified && s.recordPatch === "1.0.0.4")).toBe(true);
  });

  it("always refuses a known record patch that does not match, also with allowUnverified", () => {
    makeAll(null);
    makeRecord("repoe-poe2", "1.0.1");
    expect(() => loadSnapshotSet(config(), { snapshotsDir: snaps })).toThrow(/Patch mixing refused/);
    expect(() => loadSnapshotSet(config(), { snapshotsDir: snaps, allowUnverified: true })).toThrow(/record patch "1.0.1"/);
  });

  it("always refuses a known manifest patch that does not match, also with allowUnverified", () => {
    makeAll("1.0.0");
    makeSnapshot("ggg-skilltree", "1.0.00");
    expect(() => loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps, allowUnverified: true })).toThrow(/manifest patch "1.0.00"/);
  });

  it("refuses when the record patch and the manifest patch of one source differ from the label", () => {
    makeAll("1.0.0");
    makeRecord("ggg-skilltree", "1.0.0.x");
    expect(() => loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps, allowUnverified: true })).toThrow(/record patch "1.0.0.x"/);
  });

  it("refuses two sources whose known patches differ, also with allowUnverified", () => {
    makeAll(null);
    makeRecord("ggg-skilltree", "1.0.0");
    makeRecord("repoe-poe2", "1.0.1");
    expect(() => loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps, allowUnverified: true })).toThrow(/Patch mixing refused/);
    // The same two patches under a label that fits only one of them.
    expect(() => loadSnapshotSet(config("1.0.1", true), { snapshotsDir: snaps, allowUnverified: true })).toThrow(/Patch mixing refused/);
  });

  it("accepts a hotfix patch of the same label on different sources", () => {
    makeAll(null);
    makeRecord("ggg-skilltree", "1.0.0");
    makeRecord("repoe-poe2", "1.0.0.4");
    makeRecord("pob-data-poe2", "1.0.0.5");
    const set = loadSnapshotSet(config("1.0.0", true), { snapshotsDir: snaps });
    expect(set.hasUnverifiedPatch).toBe(false);
  });

  it("inspectSnapshotSet and judgePatches report each source without refusing", () => {
    makeAll(null);
    makeRecord("repoe-poe2", "1.0.1");
    const ins = inspectSnapshotSet(config(), { snapshotsDir: snaps });
    const v = judgePatches(ins.patch, ins.sources);
    expect(v.find((x) => x.sourceId === "repoe-poe2")!.mismatches).toHaveLength(1);
    expect(v.find((x) => x.sourceId === "ggg-skilltree")!.unverifiedReason).toMatch(/patchVerified false/);
  });

  it("refuses a linked source folder", () => {
    makeAll(null);
    const real = join(snaps, "ggg-skilltree");
    const moved = join(tmp, "outside");
    renameSync(real, moved);
    symlinkSync(moved, real, "junction");
    expect(() => loadSnapshotSet(config(), { snapshotsDir: snaps, allowUnverified: true })).toThrow(/junction/);
  });

  it("refuses when a snapshot is missing", () => {
    makeSnapshot("ggg-skilltree", null);
    makeSnapshot("repoe-poe2", null);
    expect(() => loadSnapshotSet(config(), { snapshotsDir: snaps })).toThrow(/Snapshot is missing: pob-data-poe2/);
  });

  it("refuses when a snapshot does not verify", () => {
    makeAll(null);
    writeFileSync(join(snaps, "repoe-poe2", SHAS["repoe-poe2"]!, "files", "a.json"), '{"changed":true}');
    expect(() => loadSnapshotSet(config(), { snapshotsDir: snaps })).toThrow(/does not verify/);
  });

  it("refuses when the set does not name a source, or names an unknown source", () => {
    makeAll(null);
    const missing = config();
    delete missing.sources["pob-data-poe2"];
    expect(() => loadSnapshotSet(missing, { snapshotsDir: snaps })).toThrow(/does not name source "pob-data-poe2"/);
    const extra = config();
    extra.sources["other"] = { commit: "4".repeat(40), patchVerified: false };
    expect(() => loadSnapshotSet(extra, { snapshotsDir: snaps })).toThrow(/unknown source "other"/);
  });

  it("refuses an invalid config", () => {
    expect(() => parseSnapshotSetConfig({ patch: "", sources: {} })).toThrow(SnapshotSetError);
    expect(() => parseSnapshotSetConfig({ patch: "1.0.0", sources: { a: { commit: "short", patchVerified: false } } })).toThrow(/40-character/);
    expect(() => parseSnapshotSetConfig({ patch: "1.0.0", sources: { a: { commit: "a".repeat(40) } } })).toThrow(SnapshotSetError);
  });
});

describe("patchMatchesLabel", () => {
  it("matches the label and its numeric extensions", () => {
    expect(patchMatchesLabel("1.0.0", "1.0.0")).toBe(true);
    expect(patchMatchesLabel("1.0.0", "1.0.0.4")).toBe(true);
    expect(patchMatchesLabel("1.0.0", "1.0.0.0")).toBe(true);
    expect(patchMatchesLabel("1.0.0", "1.0.0.120")).toBe(true);
    expect(patchMatchesLabel("1.0", "1.0.0")).toBe(true);
  });
  it("accepts one or two numbers after the label (D-122)", () => {
    for (const p of ["1.0.1", "1.0.1.2", "1.0.1.2.2", "1.0.1.0.0", "1.0.1.10.20"]) expect(patchMatchesLabel("1.0.1", p), p).toBe(true);
    for (const p of ["", "1.0.0", "1.0.2", "1.0.10", "1.0.1.02", "1.0.1.2.02", "1.0.1.2.2.1", "1.0.1.2.", "1.0.1..2", "1.0.1.2.x", "1.0.1.2.2 ", "1.0.1.2.2\n"]) {
      expect(patchMatchesLabel("1.0.1", p), JSON.stringify(p)).toBe(false);
    }
  });
  it("does not match other text", () => {
    for (const p of ["1.0.1", "1.0.00", "1.0.0a", "1.0.0.x", "1.0.0.", "1.0.0..4", "1.0.0.4a", "1.0.0.-1", "1.0.0 ", "", "0.1.0.0", "11.0.0", "1.0.0.4.5.6", "1.0.0.4.012", "1.0.0.04", "1.0.0.00", "1.0.0.4\n", "1.0.0.\u0664"]) {
      expect(patchMatchesLabel("1.0.0", p), p).toBe(false);
    }
    expect(patchMatchesLabel("1.0", "1.0x")).toBe(false);
    expect(patchMatchesLabel("", "1.0.0")).toBe(false);
  });
});

describe("snapshot set file", () => {
  it("the real file is valid and names every source", () => {
    const cfg = readSnapshotSetFile();
    expect(cfg.patch).toBe("1.0.1");
    for (const s of SOURCES) expect(cfg.sources[s.id]?.patchVerified).toBe(false);
  });

  it("the real file is refused by default and loads with allowUnverified (all three sources are unverified)", () => {
    makeAll(null);
    const real = readSnapshotSetFile();
    // Use the real file shape with temp snapshots: the same names, label and flags, with test commits.
    const cfg: SnapshotSetConfig = { patch: real.patch, sources: {} };
    for (const id of Object.keys(real.sources)) cfg.sources[id] = { commit: SHAS[id]!, patchVerified: real.sources[id]!.patchVerified };
    let msg = "";
    try {
      loadSnapshotSet(cfg, { snapshotsDir: snaps });
    } catch (e) {
      msg = (e as Error).message;
    }
    for (const s of SOURCES) expect(msg).toContain(`"${s.id}"`);
    expect(loadSnapshotSet(cfg, { snapshotsDir: snaps, allowUnverified: true }).hasUnverifiedPatch).toBe(true);
  });

  it("the set command prints each source and the result, and refuses without the flag", () => {
    makeAll(null);
    makeRecord("repoe-poe2", "1.0.0.4");
    const setFile = join(tmp, "set.json");
    writeFileSync(setFile, JSON.stringify(config()));
    const lines: string[] = [];
    const log = console.log;
    console.log = (m: string) => lines.push(m);
    let code1: number, code2: number;
    try {
      code1 = cliMain(["set"], snaps, setFile);
      const first = lines.splice(0);
      code2 = cliMain(["set", "--allow-unverified"], snaps, setFile);
      const second = lines.splice(0);
      expect(first.join("\n")).toMatch(/repoe-poe2 .*recordPatch=1\.0\.0\.4 .*manifestPatch=null .*patchVerified=false .*result=refused/);
      expect(first.join("\n")).toContain("Set: refused.");
      expect(second.join("\n")).toMatch(/result=loaded \(unverified allowed\)/);
      expect(second.join("\n")).toContain("Set: loaded.");
    } finally {
      console.log = log;
    }
    expect(code1).toBe(1);
    expect(code2).toBe(0);
  });

  it("a missing file gives a clear error", () => {
    expect(() => readSnapshotSetFile(join(tmp, "none.json"))).toThrow(/missing/);
  });
});
