// Excluded paths of a source: the tool does not download, store or repair these files.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { refreshSource } from "./refresh.js";
import { addSeen, readSeen } from "./seen.js";
import {
  listSnapshots,
  normaliseExcluded,
  pullSource,
  repairBlob,
  sha256Bytes,
  verifySources,
  type Manifest,
} from "./snapshot.js";
import { findSource, type SourceConfig } from "./sources.js";
import { blobPath, blobsDir } from "./store.js";

const git = (args: string[], cwd: string): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const now = (): Date => new Date("2026-05-06T07:08:09.000Z");
const FILES: Record<string, string> = {
  "version.txt": "1.0.1.2.2",
  "data/skills.json": "english",
  "data/French/skills.json": "french",
  "data/Traditional Chinese/skills.json": "chinese",
  "data/Traditional Chinese/deep/mods.json": "chinese mods",
  // Names that only start like an excluded name, or have it at another level.
  "data/French.json": "a file, not the folder",
  "data/Traditional/skills.json": "other folder",
  "other/data/French/skills.json": "deeper folder",
};
const EXCLUDED = ["data/French", "data/Traditional Chinese"];
const KEPT = ["data/French.json", "data/Traditional/skills.json", "data/skills.json", "other/data/French/skills.json", "version.txt"];

let tmp: string;
let repo: string;
let snaps: string;
let sha: string;

const commit = (msg: string, files: Record<string, string>): string => {
  for (const [k, v] of Object.entries(files)) {
    mkdirSync(join(repo, k, ".."), { recursive: true });
    writeFileSync(join(repo, k), v);
  }
  git(["add", "-A"], repo);
  git(["commit", "--quiet", "-m", msg], repo);
  return git(["rev-parse", "HEAD"], repo);
};
const src = (excludedPaths?: string[], includePath: string | null = null): SourceConfig => ({
  id: "ex",
  name: "T",
  repoUrl: pathToFileURL(repo).href,
  includePath,
  ...(excludedPaths === undefined ? {} : { excludedPaths }),
});
const pull = (s: SourceConfig, c = sha) => pullSource(s, { commit: c, snapshotsDir: snaps, now });
const manifest = (c = sha): Manifest => JSON.parse(readFileSync(join(snaps, "ex", c, "manifest.json"), "utf8")) as Manifest;
const paths = (c = sha): string[] => manifest(c).files.map((f) => f.path);
const blobOf = (text: string): string => blobPath(blobsDir(snaps), sha256Bytes(Buffer.from(text)));
/** Remove the content of one file from the upstream repository. A download that asks for it then fails. */
const removeUpstreamContent = (path: string): void => {
  const id = git(["rev-parse", `HEAD:${path}`], repo);
  const obj = join(repo, ".git", "objects", id.slice(0, 2), id.slice(2));
  chmodSync(obj, 0o666);
  rmSync(obj);
};

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "wayfinder-excluded-"));
  repo = join(tmp, "repo");
  snaps = join(tmp, "data", "snapshots");
  mkdirSync(repo);
  mkdirSync(join(tmp, "data"));
  git(["init", "--quiet"], repo);
  git(["config", "user.email", "t@example.invalid"], repo);
  git(["config", "user.name", "t"], repo);
  git(["config", "core.autocrlf", "false"], repo);
  git(["config", "gc.auto", "0"], repo);
  git(["config", "uploadpack.allowFilter", "true"], repo);
  git(["config", "uploadpack.allowAnySHA1InWant", "true"], repo);
  sha = commit("one", FILES);
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

describe("pull with excluded paths", () => {
  it("without the list, stores each file and writes no excludedPaths field", () => {
    expect(pull(src()).files).toBe(Object.keys(FILES).length);
    expect(manifest()).not.toHaveProperty("excludedPaths");
  });

  it("with the list, stores only the other files and records the list", () => {
    expect(pull(src(["data/Traditional Chinese/", "data/French"])).status).toBe("created");
    expect(paths()).toEqual(KEPT);
    expect(manifest().excludedPaths).toEqual(EXCLUDED);
    expect(existsSync(blobOf("french"))).toBe(false);
    expect(existsSync(blobOf("chinese"))).toBe(false);
    expect(verifySources(["ex"], snaps).map((r) => r.problems)).toEqual([[]]);
    expect(listSnapshots(snaps, "ex")[0]!.excludedPaths).toEqual(EXCLUDED);
  });

  it("does not download the excluded files", () => {
    removeUpstreamContent("data/French/skills.json");
    removeUpstreamContent("data/Traditional Chinese/skills.json");
    removeUpstreamContent("data/Traditional Chinese/deep/mods.json");
    // The control: a pull that needs these files fails.
    expect(() => pull(src())).toThrow();
    expect(() => pull(src(["data/French"]))).toThrow();
    expect(pull(src(EXCLUDED)).status).toBe("created");
    expect(paths()).toEqual(KEPT);
  });

  it("works together with an included path", () => {
    pull(src(EXCLUDED, "data/"));
    expect(paths()).toEqual(["data/French.json", "data/Traditional/skills.json", "data/skills.json"]);
  });

  it("warns about an excluded path that matches no file of the commit, and continues", () => {
    const logs: string[] = [];
    const run = (s: SourceConfig) => pullSource(s, { commit: sha, snapshotsDir: snaps, now, log: (m) => logs.push(m) });
    // A name in other letter case is a different path. A path outside the included path is still in the commit.
    expect(run(src(["data/French", "data/french", "data/Klingon", "other"], "data")).status).toBe("created");
    const warnings = logs.filter((m) => m.includes("WARNING"));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('"data/Klingon" matches no file');
    expect(warnings[1]).toContain('"data/french" matches no file');
    expect(paths()).not.toContain("data/French/skills.json");
    expect(manifest().excludedPaths).toEqual(["data/French", "data/Klingon", "data/french", "other"]);
  });

  it("stops and stores nothing when no file is left", () => {
    const all = ["data", "other", "version.txt"];
    for (const s of [src(all), src(["data"], "data"), src(["data/French"], "data/French"), src(["other/data"], "other")]) {
      expect(() => pull(s), JSON.stringify([s.includePath, s.excludedPaths])).toThrow(/the excluded paths leave no file of commit .* Nothing was stored/);
    }
    expect(existsSync(snaps)).toBe(false);
    expect(existsSync(blobsDir(snaps))).toBe(false);
    // An included path that is not in the commit keeps its own message.
    expect(() => pull(src(["data/French"], "missing"))).toThrow(/Included path "missing" does not exist/);
  });

  it("refuses a path that is empty, unsafe or a pattern", () => {
    for (const p of ["", "/", "a/../b", "a//b", "data/*", "data/[a]", "data/a?", " a", "a\nb"]) {
      expect(() => normaliseExcluded([p]), JSON.stringify(p)).toThrow(/not allowed/);
    }
    expect(normaliseExcluded(undefined)).toEqual([]);
    expect(normaliseExcluded(["b", "/a/", "b"])).toEqual(["a", "b"]);
  });
});

describe("repair-blob uses the excluded paths of the manifest", () => {
  it("restores a language file of an old manifest without the field", () => {
    pull(src());
    rmSync(blobOf("french"));
    expect(repairBlob(sha256Bytes(Buffer.from("french")), [src(EXCLUDED)], { snapshotsDir: snaps }).status).toBe("restored");
    expect(verifySources(["ex"], snaps)[0]!.problems).toEqual([]);
  });
  it("does not download the excluded files of a new manifest", () => {
    pull(src(EXCLUDED));
    removeUpstreamContent("data/French/skills.json");
    rmSync(blobOf("english"));
    expect(repairBlob(sha256Bytes(Buffer.from("english")), [src()], { snapshotsDir: snaps }).status).toBe("restored");
  });
});

describe("refresh with excluded paths", () => {
  const dry = (s: SourceConfig, latest: string) => {
    const logs: string[] = [];
    const r = refreshSource(s, { snapshotsDir: snaps, dryRun: true, resolveLatest: () => latest, log: (m) => logs.push(m) });
    return { status: r.status, seenCommit: r.seenCommit, logs: logs.join("\n") };
  };

  it("a seen note counts only with the same excluded paths", () => {
    pull(src(EXCLUDED));
    const c2 = commit("two, only an excluded file changes", { "data/French/skills.json": "french 2" });
    expect(pull(src(EXCLUDED), c2).status).toBe("same");
    expect(readSeen(snaps, "ex").entries[0]).toMatchObject({ commit: c2, includedPath: null, excludedPaths: EXCLUDED });
    expect(dry(src([...EXCLUDED].reverse()), c2)).toMatchObject({ status: "no-change", seenCommit: true });
    for (const other of [undefined, [], ["data/French"], [...EXCLUDED, "other"]]) {
      const r = dry(src(other), c2);
      expect(r.status, JSON.stringify(other)).toBe("would-refresh");
      expect(r.logs).toContain("excluded paths differ");
    }
  });

  it("a seen note without the field means that nothing was excluded", () => {
    pull(src());
    const c2 = "b".repeat(40);
    const e = { commit: c2, matchedSnapshot: sha, date: "2026-01-01T00:00:00.000Z", includedPath: null };
    addSeen(snaps, "ex", e);
    expect(dry(src(), c2)).toMatchObject({ status: "no-change", seenCommit: true });
    expect(dry(src(EXCLUDED), c2).status).toBe("would-refresh");
    // The same commit with another list replaces the entry.
    addSeen(snaps, "ex", { ...e, excludedPaths: EXCLUDED });
    expect(readSeen(snaps, "ex").entries).toEqual([{ ...e, excludedPaths: EXCLUDED }]);
  });

  it("compares with an old manifest without the field, and names the list in the report", () => {
    pull(src());
    const c2 = commit("two", { "data/skills.json": "english 2" });
    const r = refreshSource(src(EXCLUDED), { snapshotsDir: snaps, reportsDir: join(tmp, "reports"), now, resolveLatest: () => c2 });
    expect(r.status).toBe("refreshed");
    expect(r.diff!.changed.map((f) => f.path)).toEqual(["data/skills.json"]);
    expect(JSON.parse(readFileSync(r.reportJson!, "utf8")).excludedPaths).toEqual(EXCLUDED);
    expect(readFileSync(r.reportMd!, "utf8")).toContain("- Excluded paths: data/French, data/Traditional Chinese");
    expect(verifySources(["ex"], snaps).every((x) => x.problems.length === 0)).toBe(true);
  });
});

it("the RePoE source excludes the nine language folders, and no other source excludes a path", () => {
  expect(findSource("repoe-poe2")!.excludedPaths).toEqual(
    ["French", "German", "Japanese", "Korean", "Portuguese", "Russian", "Spanish", "Thai", "Traditional Chinese"].map((l) => `data/${l}`),
  );
  expect(findSource("ggg-skilltree")!.excludedPaths).toBeUndefined();
  expect(findSource("pob-data-poe2")!.excludedPaths).toBeUndefined();
});
