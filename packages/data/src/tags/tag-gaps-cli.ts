// Command line: print the differences between mechanic tags and skill text.
//   tsx src/tags/tag-gaps-cli.ts [--allow-unverified] [--tag <id>]

import { pathToFileURL } from "node:url";
import { buildObjects } from "../objects/build.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { formatTagGaps, tagGapInput, tagGaps } from "./tag-gaps.js";

export function main(rawArgv: string[]): number {
  // pnpm can pass a bare "--" to the script. Skip it.
  const argv = rawArgv.filter((a) => a !== "--");
  const bad = argv.find((a, i) => a !== "--allow-unverified" && a !== "--tag" && argv[i - 1] !== "--tag");
  if (bad !== undefined) {
    console.error(`Unknown option: ${bad}. The options are --allow-unverified and --tag.`);
    return 1;
  }
  const tagAt = argv.indexOf("--tag");
  const tagId = tagAt < 0 ? null : argv[tagAt + 1];
  if (tagId === undefined || tagId?.startsWith("--")) {
    console.error("--tag needs a tag ID.");
    return 1;
  }
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: argv.includes("--allow-unverified") });
  const objects = buildObjects(set);
  const all = tagGaps(tagGapInput(set, objects));
  const gaps = tagId === null ? all : all.filter((g) => g.tagId === tagId);
  if (gaps.length === 0) {
    console.error(`"${tagId}" is not a mechanic tag.`);
    return 1;
  }
  process.stdout.write(formatTagGaps(gaps, objects));
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
