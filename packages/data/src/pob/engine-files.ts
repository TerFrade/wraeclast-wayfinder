// The files of Path of Building (PoB) for the calculation trial: one pinned commit, a fixed file list and a hash check.
// PoB is a program for a trial. It is not a data source of the product (D-129).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { listFiles, repoRoot, sha256Bytes } from "../snapshot.js";

const REPOSITORY = "PathOfBuildingCommunity/PathOfBuilding-PoE2";
export const POB_COMMIT = "cce19dded62c037ef570ebbcb7080dc18adb83cb";
export const DOWNLOAD_COMMAND = "pnpm pob download";

/** The SHA-256 of the file list below, with the Git hash of each file at the pinned commit. A new commit or a new file needs a new value. */
const FILE_LIST_SHA256 = "55eab70de61a956f66494908ad39bf9e085a7bb55cd8aeb02a1a08b199340c53";

/** The list of the downloaded files, in the engine folder. It is not a PoB file. */
const LIST_NAME = "wayfinder-files.json";
const PARALLEL_DOWNLOADS = 8;
const DOWNLOAD_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 60_000;

const engineFileSchema = z.strictObject({ path: z.string(), blobSha: z.string().regex(/^[0-9a-f]{40}$/) });
export type EngineFile = z.infer<typeof engineFileSchema>;

const treeSchema = z.object({
  truncated: z.literal(false),
  tree: z.array(z.object({ path: z.string(), type: z.string(), sha: z.string() })),
});

export function engineRoot(): string {
  return join(repoRoot(), "data", "pob-engine");
}

export function engineDir(): string {
  return join(engineRoot(), POB_COMMIT);
}

/**
 * true for a file that PoB needs to calculate without a window.
 * manifest.xml gives PoB its version number. PoB also turns off its updater when it finds this file.
 */
export function isEngineFile(path: string): boolean {
  if (path.startsWith("src/TreeData/")) return path === "src/TreeData/1_0/tree.lua" || path === "src/TreeData/1_0/tree.json";
  if (path.startsWith("src/Assets/") || path.startsWith("src/Export/")) return false;
  return path.startsWith("src/") || path.startsWith("runtime/lua/") || ["runtime/lua51.dll", "runtime/lua-utf8.dll", "manifest.xml"].includes(path);
}

/** The Git hash of a file: SHA-1 of the header "blob <bytes>", a zero byte and the content. */
export function gitBlobSha(content: Uint8Array): string {
  return createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
}

export function listDigest(files: readonly EngineFile[]): string {
  return sha256Bytes(Buffer.from(files.map((file) => `${file.blobSha} ${file.path}\n`).join("")));
}

function assertPinnedList(files: readonly EngineFile[], expectedDigest: string): void {
  const digest = listDigest(files);
  if (digest !== expectedDigest) throw new Error(`The PoB file list is not the pinned list: SHA-256 ${digest}, expected ${expectedDigest}.`);
}

/**
 * Compare each file in the folder with its Git hash. A changed, missing or extra file is an error.
 * The check runs before each PoB start, because this code runs on the PC.
 */
export function verifyEngine(dir = engineDir(), expectedDigest = FILE_LIST_SHA256): void {
  if (!existsSync(dir)) throw new Error(`The PoB files are not there: ${dir}\nRun this command first: ${DOWNLOAD_COMMAND}`);
  const files = z.array(engineFileSchema).parse(JSON.parse(readFileSync(join(dir, LIST_NAME), "utf8")));
  assertPinnedList(files, expectedDigest);
  const present = new Set(listFiles(dir, false));
  present.delete(LIST_NAME);
  const problems: string[] = [];
  for (const { path, blobSha } of files) {
    if (!present.delete(path)) problems.push(`missing: ${path}`);
    else if (gitBlobSha(readFileSync(join(dir, path))) !== blobSha) problems.push(`wrong Git hash: ${path}`);
  }
  for (const path of present) problems.push(`extra: ${path}`);
  if (problems.length > 0) throw new Error(`The PoB files are not the files of commit ${POB_COMMIT}:\n${problems.join("\n")}`);
}

async function download(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt >= DOWNLOAD_ATTEMPTS) throw new Error(`Cannot download ${url}: ${String(error)}`);
    }
  }
}

/**
 * Download the files into a staging folder, check each one, and rename the folder at the end.
 * A stopped download leaves only the staging folder, and the next run removes it.
 */
export async function downloadEngine(log: (line: string) => void, root = engineRoot(), expectedDigest = FILE_LIST_SHA256): Promise<void> {
  const target = join(root, POB_COMMIT);
  if (existsSync(target)) {
    verifyEngine(target, expectedDigest);
    log(`The PoB files are already there and correct: ${target}`);
    return;
  }
  const tree = treeSchema.parse(JSON.parse((await download(`https://api.github.com/repos/${REPOSITORY}/git/trees/${POB_COMMIT}?recursive=1`)).toString("utf8")));
  const files = tree.tree
    .filter((entry) => entry.type === "blob" && isEngineFile(entry.path))
    .map((entry) => ({ path: entry.path, blobSha: entry.sha }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  assertPinnedList(files, expectedDigest);

  const staging = join(root, `.staging-${POB_COMMIT}`);
  rmSync(staging, { recursive: true, force: true });
  let bytes = 0;
  let next = 0;
  let stopped = false;
  const worker = async (): Promise<void> => {
    for (let file = files[next++]; file !== undefined && !stopped; file = files[next++]) {
      const content = await download(`https://raw.githubusercontent.com/${REPOSITORY}/${POB_COMMIT}/${file.path.split("/").map(encodeURIComponent).join("/")}`);
      if (gitBlobSha(content) !== file.blobSha) throw new Error(`Wrong Git hash: ${file.path}`);
      const path = join(staging, file.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
      bytes += content.length;
    }
  };
  const workers = Array.from({ length: PARALLEL_DOWNLOADS }, () =>
    worker().catch((error: unknown) => {
      stopped = true;
      throw error;
    }),
  );
  const failed = (await Promise.allSettled(workers)).find((result) => result.status === "rejected");
  if (failed !== undefined) {
    rmSync(staging, { recursive: true, force: true });
    throw failed.reason;
  }
  writeFileSync(join(staging, LIST_NAME), JSON.stringify(files, null, 1) + "\n");
  verifyEngine(staging, expectedDigest);
  renameSync(staging, target);
  log(`Downloaded ${files.length} files, ${bytes} bytes: ${target}`);
}
