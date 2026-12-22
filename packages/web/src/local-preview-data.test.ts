import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkPreviewCommits, loadLocalPreviewData, pinnedCommits } from "./local-preview-data.js";

describe("local preview data for the tests", () => {
  const pinned = [
    { sourceId: "one", commit: "a".repeat(40) },
    { sourceId: "two", commit: "b".repeat(40) },
  ];
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "wayfinder-preview-"));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  it("fails for a missing file and names the file and the commands", () => {
    const load = () => loadLocalPreviewData(join(folder, "preview-data.json"), pinned);
    expect(load).toThrow("packages/web/public/build/preview-data.json is missing.");
    expect(load).toThrow("pnpm build:data --allow-unverified");
    expect(load).toThrow(`pnpm data:pull two --commit ${"b".repeat(40)}`);
  });

  it("fails for a file from another commit and names the file, the source and the commands", () => {
    const file = join(folder, "preview-data.json");
    writeFileSync(
      file,
      JSON.stringify({ objects: { sources: [pinned[0], { sourceId: "two", commit: "c".repeat(40) }] } }),
    );
    const load = () => loadLocalPreviewData(file, pinned);
    expect(load).toThrow("packages/web/public/build/preview-data.json is not from the pinned snapshots.");
    expect(load).toThrow(`two: the file has ${"c".repeat(40)}, data/snapshot-set.json has ${"b".repeat(40)}`);
    expect(load).toThrow("pnpm build:data --allow-unverified");
  });

  it("fails for a missing or an extra source and accepts another order", () => {
    expect(() => checkPreviewCommits([pinned[0]!], pinned)).toThrow("two: the file has no commit");
    expect(() => checkPreviewCommits([...pinned, { sourceId: "three", commit: "c".repeat(40) }], pinned)).toThrow(
      "three: the file has",
    );
    expect(() => checkPreviewCommits([...pinned].reverse(), pinned)).not.toThrow();
  });

  it("reads the pinned commits of each source", () => {
    expect(
      pinnedCommits()
        .map((source) => source.sourceId)
        .sort(),
    ).toEqual(["ggg-skilltree", "pob-data-poe2", "repoe-poe2"]);
    for (const source of pinnedCommits()) expect(source.commit).toMatch(/^[0-9a-f]{40}$/);
  });
});
