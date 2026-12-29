import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOWNLOAD_COMMAND, downloadEngine, gitBlobSha, isEngineFile, listDigest, POB_COMMIT, verifyEngine } from "./engine-files.js";

// The hashes come from "git hash-object" in a SHA-1 repository, not from this code. (This repository uses SHA-256.)
const FILES = [
  { path: "runtime/lua/xml.lua", content: "hello\n", blobSha: "ce013625030ba8dba906f756967f9e9ca394464a" },
  { path: "src/Data/Empty.lua", content: "", blobSha: "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391" },
];
const DIGEST = listDigest(FILES);
const silent = (): void => undefined;

/** A GitHub without a network. It gives the files above, a file that PoB does not need, and the changes of the test. */
function fakeGitHub(changed: Record<string, string> = {}): void {
  vi.stubGlobal("fetch", (url: string) => {
    if (url.startsWith("https://api.github.com/")) {
      const tree = [...FILES, { path: "src/Assets/icon.png", blobSha: "0".repeat(40) }].map(({ path, blobSha }) => ({ path, type: "blob", sha: blobSha }));
      return Promise.resolve(Response.json({ truncated: false, tree }));
    }
    const file = FILES.find(({ path }) => url.endsWith(`/${POB_COMMIT}/${path}`));
    return Promise.resolve(file === undefined ? new Response("", { status: 404 }) : new Response(changed[file.path] ?? file.content));
  });
}

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wayfinder-pob-files-"));
  dir = join(root, POB_COMMIT);
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

describe("Git hash", () => {
  it.each(FILES)("is the hash of Git for $path", ({ content, blobSha }) => {
    expect(gitBlobSha(Buffer.from(content))).toBe(blobSha);
  });
});

describe("file list", () => {
  it.each(["src/Launch.lua", "src/Data/ModCache.lua", "src/TreeData/1_0/tree.lua", "src/TreeData/1_0/tree.json", "runtime/lua/sha1/init.lua", "runtime/lua51.dll", "runtime/lua-utf8.dll", "manifest.xml"])("takes %s", (path) => {
    expect(isEngineFile(path)).toBe(true);
  });
  it.each(["src/Assets/a.png", "src/Export/Main.lua", "src/TreeData/0_1/tree.lua", "src/TreeData/1_0/a.dds.zst", "runtime/lcurl.dll", "runtime/SimpleGraphic.dll", "README.md"])("leaves out %s", (path) => {
    expect(isEngineFile(path)).toBe(false);
  });
});

describe("download", () => {
  it("gets only the listed files and checks them", async () => {
    fakeGitHub();
    await downloadEngine(silent, root, DIGEST);
    expect(readFileSync(join(dir, FILES[0]!.path), "utf8")).toBe(FILES[0]!.content);
    expect(existsSync(join(dir, "src/Assets"))).toBe(false);
    expect(() => verifyEngine(dir, DIGEST)).not.toThrow();
  });

  it("stops at a file with a wrong hash and leaves no folder", async () => {
    fakeGitHub({ "runtime/lua/xml.lua": "hellp\n" });
    await expect(downloadEngine(silent, root, DIGEST)).rejects.toThrow("Wrong Git hash: runtime/lua/xml.lua");
    expect(readdirSync(root)).toEqual([]);
  });

  it("stops when GitHub gives a different file list", async () => {
    fakeGitHub();
    await expect(downloadEngine(silent, root, "0".repeat(64))).rejects.toThrow("not the pinned list");
    expect(readdirSync(root)).toEqual([]);
  });
});

describe("check of the local files", () => {
  beforeEach(async () => {
    fakeGitHub();
    await downloadEngine(silent, root, DIGEST);
  });

  it("fails when one byte of a file changes", () => {
    writeFileSync(join(dir, "runtime/lua/xml.lua"), "hellp\n");
    expect(() => verifyEngine(dir, DIGEST)).toThrow("wrong Git hash: runtime/lua/xml.lua");
  });

  it("names a missing and an extra file", () => {
    rmSync(join(dir, "src/Data/Empty.lua"));
    writeFileSync(join(dir, "src/first.run"), "");
    expect(() => verifyEngine(dir, DIGEST)).toThrow(/missing: src\/Data\/Empty\.lua\nextra: src\/first\.run/);
  });

  it("fails when a file and its hash in the list change together", () => {
    const list = join(dir, "wayfinder-files.json");
    appendFileSync(join(dir, "runtime/lua/xml.lua"), "x");
    writeFileSync(list, readFileSync(list, "utf8").replace(FILES[0]!.blobSha, gitBlobSha(Buffer.from("hello\nx"))));
    expect(() => verifyEngine(dir, DIGEST)).toThrow("not the pinned list");
  });

  it("names the download command when there are no files", () => {
    expect(() => verifyEngine(join(root, "none"), DIGEST)).toThrow(DOWNLOAD_COMMAND);
  });
});
