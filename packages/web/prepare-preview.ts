import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { preparePreviewData } from "../data/src/preview/prepare.js";
import { loadToolData } from "../data/src/rank/load-tool-data.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../data/src/set.js";
import { loadEffects } from "../data/src/tree/load-effects.js";
import { loadTree, readTreeArt } from "../data/src/tree/load.js";

const folder = new URL("./public/build/", import.meta.url);

/** Writes all files before it replaces the first one, so that a failed write changes no file. An error leaves no temporary file. */
function writeAll(files: readonly (readonly [name: string, content: string | Buffer])[]): void {
  const writes = files.map(([name, content]) => {
    const destination = fileURLToPath(new URL(name, folder));
    return { destination, temporary: `${destination}.${process.pid}.tmp`, content };
  });
  try {
    for (const { temporary, content } of writes) writeFileSync(temporary, content);
    for (const { temporary, destination } of writes) renameSync(temporary, destination);
  } finally {
    for (const { temporary } of writes) rmSync(temporary, { force: true });
  }
}

const args = process.argv.slice(2).filter((arg) => arg !== "--");
if (args.some((arg) => arg !== "--allow-unverified")) {
  console.error("Usage: pnpm build:data [--allow-unverified]");
  process.exitCode = 1;
} else {
  try {
    const options = { allowUnverified: args.includes("--allow-unverified") };
    const data = preparePreviewData(options);
    const set = loadSnapshotSet(readSnapshotSetFile(), options);
    const tree = loadTree(set, data.objects);
    const effects = loadEffects(set, loadToolData(options), tree.data);
    // Read each picture before the first write, so that a missing picture changes no file.
    const art = tree.artFiles.map((file) => [file, readTreeArt(set, file)] as const);
    mkdirSync(new URL("tree/", folder), { recursive: true });
    // The tree data is first, because a preview server on Windows can hold this file open. Then no file changes.
    writeAll([
      ["tree-data.json", JSON.stringify(tree.data)],
      ["tree-effects.json", JSON.stringify(effects)],
      ...art.map(([file, content]) => [`tree/${file}`, content] as const),
      ["preview-data.json", JSON.stringify(data)],
    ]);
    console.log("Prepared local preview data at packages/web/public/build/preview-data.json.");
    console.log(`Prepared the passive tree at packages/web/public/build/tree-data.json, with ${art.length} pictures in tree/.`);
    console.log("Prepared the effects of the passive tree at packages/web/public/build/tree-effects.json.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
