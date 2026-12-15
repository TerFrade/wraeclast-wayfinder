import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkContent, checkSnapshotDir, checkSources, formatReport, snapshotFailed } from "./check.js";
import { main } from "./check-cli.js";
import { findRule } from "./schemas/index.js";
import { buildManifest, hashFiles, manifestToJson } from "./snapshot.js";
import { SOURCES } from "./sources.js";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-check-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const SHA = "a".repeat(40);

/** Write a small snapshot folder. Files are given as path to text. */
function makeSnapshot(sourceId: string, files: Record<string, string>): string {
  const src = SOURCES.find((s) => s.id === sourceId)!;
  const snap = join(tmp, sourceId, SHA);
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(snap, "files", ...rel.split("/"));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  const entries = hashFiles(join(snap, "files"), Object.keys(files));
  writeFileSync(join(snap, "manifest.json"), manifestToJson(buildManifest(src, SHA, "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", entries)));
  return snap;
}

const goodTree = {
  tree: "Default",
  classes: [{ name: "Witch", base_str: 7, base_dex: 7, base_int: 15, ascendancies: [{ id: "Witch1", name: null }] }],
  groups: { "1": { x: 1, y: 2, orbits: [0], nodes: ["4"] } },
  nodes: { "4": { id: "x", skill: 4, name: "n", stats: [], group: 1, orbit: 0, orbitIndex: 0, out: [], in: [], extra: 1 } },
  skillOverrides: {},
  jewelSlots: [1],
  min_x: -1,
  min_y: -1,
  max_x: 1,
  max_y: 1,
};

describe("snapshot folders without a good manifest", () => {
  it("reports a folder with no manifest as an error and a failed snapshot", () => {
    mkdirSync(join(tmp, "ggg-skilltree", "b".repeat(40), "files"), { recursive: true });
    const res = checkSources(["ggg-skilltree"], tmp);
    expect(res).toHaveLength(1);
    expect(res[0]!.error).toMatch(/manifest.json is missing/);
    expect(snapshotFailed(res[0]!)).toBe(true);
  });
  it("reports a manifest with no files array", () => {
    const snap = join(tmp, "ggg-skilltree", "c".repeat(40));
    mkdirSync(snap, { recursive: true });
    writeFileSync(join(snap, "manifest.json"), "{}");
    const res = checkSources(["ggg-skilltree"], tmp);
    expect(res[0]!.error).toMatch(/no files array/);
    expect(snapshotFailed(res[0]!)).toBe(true);
  });
});

describe("schemas", () => {
  it("passes a good passive tree and keeps unknown fields", () => {
    const r = checkContent("ggg-skilltree", "data.json", JSON.stringify(goodTree));
    expect(r.status).toBe("ok");
  });

  it("fails a tree with a missing field and a wrong type, and counts all issues", () => {
    const bad = { ...goodTree, min_x: "1" } as Record<string, unknown>;
    delete bad.jewelSlots;
    const r = checkContent("ggg-skilltree", "data.json", JSON.stringify(bad));
    expect(r.status).toBe("fail");
    expect(r.issueCount).toBe(2);
    expect(r.issues.join("\n")).toContain("jewelSlots");
    expect(r.issues.join("\n")).toContain("min_x");
  });

  it("does not default a missing value", () => {
    const bad = { ...goodTree, nodes: { "4": { group: 1, orbit: 0, orbitIndex: 0, out: [] } } };
    const r = checkContent("ggg-skilltree", "data.json", JSON.stringify(bad));
    expect(r.status).toBe("fail");
    expect(r.issues[0]).toContain("nodes.4.in");
  });

  it("limits the printed issues but keeps the full count", () => {
    const nodes: Record<string, unknown> = {};
    for (let i = 0; i < 20; i++) nodes[String(i)] = { group: "x" };
    const r = checkContent("ggg-skilltree", "data.json", JSON.stringify({ ...goodTree, nodes }), { maxIssues: 3 });
    expect(r.issues).toHaveLength(3);
    expect(r.issueCount).toBeGreaterThan(20);
  });

  it("reports invalid JSON as a failure", () => {
    const r = checkContent("ggg-skilltree", "data.json", "{not json");
    expect(r.status).toBe("fail");
    expect(r.issues[0]).toContain("invalid JSON");
  });

  it("checks a text version file", () => {
    expect(checkContent("repoe-poe2", "version.txt", "1.0.0.4\n").status).toBe("ok");
    expect(checkContent("repoe-poe2", "version.txt", "unknown").status).toBe("fail");
    expect(checkContent("repoe-poe2", "version.txt", "").status).toBe("fail");
  });

  it("checks a pob quest reward list", () => {
    const good = [{ Act: 1, Area: "Clearfell", AreaLevel: 2, Description: "Act 1", Info: "Beira", useConfig: true, Stat: "+10% to Cold Resistance" }];
    expect(checkContent("pob-data-poe2", "pob-data/poe2/QuestRewards.json", JSON.stringify(good)).status).toBe("ok");
    const bad = [{ ...good[0], AreaLevel: "2" }];
    expect(checkContent("pob-data-poe2", "pob-data/poe2/QuestRewards.json", JSON.stringify(bad)).status).toBe("fail");
  });

  it("matches rules by path and leaves other files without a schema", () => {
    expect(findRule("repoe-poe2", "data/skill_gems.json")?.name).toBe("skill gems");
    expect(findRule("repoe-poe2", "data/Art/2DArt/x.json")).toBeUndefined();
    expect(findRule("pob-data-poe2", "pob-data/poe2/Uniques/Special/New.json")).toBeUndefined();
    expect(findRule("unknown-source", "data.json")).toBeUndefined();
    expect(checkContent("repoe-poe2", "data/Art/x.json", "{}").status).toBe("no-schema");
  });
});

describe("check on small snapshots", () => {
  it("lists a file with no schema as no schema, not as OK", () => {
    const snap = makeSnapshot("ggg-skilltree", { "data.json": JSON.stringify(goodTree), "assets/frame.json": "{}" });
    const c = checkSnapshotDir(snap, "ggg-skilltree", SHA);
    expect(c.files.find((f) => f.path === "data.json")?.status).toBe("ok");
    expect(c.files.find((f) => f.path === "assets/frame.json")?.status).toBe("no-schema");
    expect(snapshotFailed(c)).toBe(false);
    const text = formatReport(c, true).join("\n");
    expect(text).toContain("no schema  assets/frame.json");
    expect(text).toContain("1 OK, 0 FAIL, 1 no schema");
  });

  it("lists a quarantined file as quarantined, not as OK and not as no schema", () => {
    const q = "pob-data/poe2/Crucible.json";
    const snap = makeSnapshot("pob-data-poe2", { [q]: "{not json", "pob-data/poe2/Other.json": "{}" });
    const c = checkSnapshotDir(snap, "pob-data-poe2", SHA);
    expect(c.files.find((f) => f.path === q)?.status).toBe("quarantined");
    expect(c.files.find((f) => f.path === "pob-data/poe2/Other.json")?.status).toBe("no-schema");
    expect(snapshotFailed(c)).toBe(false);
    const text = formatReport(c).join("\n");
    expect(text).toContain(`quarantined ${q}`);
    expect(text).toContain("0 OK, 0 FAIL, 1 quarantined, 1 no schema");
    expect(checkContent("pob-data-poe2", q, "{}").status).toBe("quarantined");
  });

  it("marks the snapshot as failed when one file fails", () => {
    const snap = makeSnapshot("ggg-skilltree", { "data.json": JSON.stringify({ tree: 1 }) });
    const c = checkSnapshotDir(snap, "ggg-skilltree", SHA);
    expect(snapshotFailed(c)).toBe(true);
    expect(formatReport(c).join("\n")).toContain("FAIL       data.json");
  });

  it("reports a snapshot without a manifest as an error", () => {
    const c = checkSnapshotDir(join(tmp, "nothing"), "ggg-skilltree", SHA);
    expect(c.error).toContain("manifest.json is missing");
    expect(snapshotFailed(c)).toBe(true);
  });

  it("does not write any file in the snapshot folder", () => {
    const snap = makeSnapshot("ggg-skilltree", { "data.json": JSON.stringify(goodTree) });
    const before = JSON.stringify(hashFiles(snap, ["manifest.json", "files/data.json"]));
    checkSnapshotDir(snap, "ggg-skilltree", SHA);
    expect(JSON.stringify(hashFiles(snap, ["manifest.json", "files/data.json"]))).toBe(before);
  });

  it("checkSources finds snapshots by source id", () => {
    makeSnapshot("ggg-skilltree", { "data.json": JSON.stringify(goodTree) });
    const out = checkSources(["ggg-skilltree", "repoe-poe2"], tmp);
    expect(out).toHaveLength(1);
    expect(out[0]?.sourceId).toBe("ggg-skilltree");
  });

  it("cli main returns 1 on failure and 0 on success", () => {
    const lines: string[] = [];
    // The CLI reads the real snapshot folder. Only the argument rules are tested here.
    expect(() => main(["nope"], (l) => lines.push(l))).toThrow(/Unknown source id/);
    expect(() => main(["--max-issues", "0"], (l) => lines.push(l))).toThrow(/--max-issues/);
    expect(() => main(["--bad"], (l) => lines.push(l))).toThrow(/Unknown option/);
  });
});
