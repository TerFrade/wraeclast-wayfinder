import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "./index.js";
import { buildManifest, hashFiles, manifestToJson } from "./snapshot.js";
import { SOURCES } from "./sources.js";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-read-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const SHAS: Record<string, string> = {
  "ggg-skilltree": "1".repeat(40),
  "repoe-poe2": "2".repeat(40),
  "pob-data-poe2": "3".repeat(40),
};
const POB_QUARANTINED = "pob-data/poe2/Crucible.json";

function makeSet(): api.LoadedSnapshotSet {
  for (const id of Object.keys(SHAS)) {
    const src = SOURCES.find((s) => s.id === id)!;
    const sha = SHAS[id]!;
    const snap = join(tmp, id, sha);
    const files: Record<string, string> = { "a.json": '{"ok":true}', "sub/b.txt": "hello" };
    if (id === "pob-data-poe2") files[POB_QUARANTINED] = "[]";
    for (const [rel, text] of Object.entries(files)) {
      const abs = join(snap, "files", ...rel.split("/"));
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, text);
    }
    const m = buildManifest(src, sha, "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", hashFiles(join(snap, "files"), Object.keys(files)));
    writeFileSync(join(snap, "manifest.json"), manifestToJson(m));
  }
  // A file outside the files folder, next to it. A traversal must not reach it.
  writeFileSync(join(tmp, "ggg-skilltree", SHAS["ggg-skilltree"]!, "secret.txt"), "outside");
  const sources: api.SnapshotSetConfig["sources"] = {};
  for (const id of Object.keys(SHAS)) sources[id] = { commit: SHAS[id]!, patchVerified: false };
  return api.loadSnapshotSet({ patch: "1.0.0", sources }, { snapshotsDir: tmp, allowUnverified: true });
}

describe("public API", () => {
  it("exports the real functions", () => {
    for (const name of ["loadSnapshotSet", "readSnapshotSetFile", "readSnapshotFile", "readSnapshotJson", "isQuarantined", "quarantineReason", "SnapshotSetError"]) {
      expect(typeof (api as Record<string, unknown>)[name]).toBe("function");
    }
    expect(Array.isArray(api.QUARANTINE)).toBe(true);
  });
});

describe("readSnapshotFile", () => {
  it("returns the bytes of a listed file", () => {
    const set = makeSet();
    expect(api.readSnapshotFile(set, "ggg-skilltree", "sub/b.txt").toString("utf8")).toBe("hello");
  });
  it("returns parsed JSON", () => {
    const set = makeSet();
    expect(api.readSnapshotJson(set, "repoe-poe2", "a.json")).toEqual({ ok: true });
  });
  it("throws for a quarantined path", () => {
    const set = makeSet();
    expect(() => api.readSnapshotFile(set, "pob-data-poe2", POB_QUARANTINED)).toThrow(/quarantined/);
    expect(() => api.readSnapshotJson(set, "pob-data-poe2", POB_QUARANTINED)).toThrow(/quarantined/);
  });
  it("throws for .. traversal and other paths outside the files folder", () => {
    const set = makeSet();
    for (const p of ["../secret.txt", "sub/../../secret.txt", "..\\secret.txt", "/etc/passwd", "C:/Windows/win.ini", "./a.json", "sub//b.txt", "", ".."]) {
      expect(() => api.readSnapshotFile(set, "ggg-skilltree", p), p).toThrow(/not allowed/);
    }
  });
  it("throws for a file the manifest does not list", () => {
    const set = makeSet();
    expect(() => api.readSnapshotFile(set, "ggg-skilltree", "nope.json")).toThrow(/not in the manifest/);
  });
  it("throws for an unknown source", () => {
    const set = makeSet();
    expect(() => api.readSnapshotFile(set, "other", "a.json")).toThrow(/not in the loaded set/);
  });
  it("throws when the bytes changed after load", () => {
    const set = makeSet();
    writeFileSync(join(tmp, "ggg-skilltree", SHAS["ggg-skilltree"]!, "files", "a.json"), '{"ok":false}');
    expect(() => api.readSnapshotFile(set, "ggg-skilltree", "a.json")).toThrow(/manifest hash/);
  });
});
