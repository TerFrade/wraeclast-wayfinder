// Command line: map a Build Intent file to 2A object IDs.
//   tsx src/intent/intent-cli.ts --file <intent.json> [--allow-unverified] [--report] [--json]
// A relative file path counts from the folder where the user started pnpm (INIT_CWD), else from the current folder.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadObjects } from "../objects/build.js";
import { loadModifiers } from "../objects/modifiers.js";
import { mapIntent, serializeMappedIntent } from "./map.js";
import { formatIntentErrors, formatIntentReport } from "./report.js";
import { parseBuildIntent } from "./schema.js";

export function main(rawArgv: string[]): number {
  // pnpm can pass a bare "--" to the script. Skip it.
  const argv = rawArgv.filter((a) => a !== "--");
  const fileAt = argv.indexOf("--file");
  if (fileAt < 0 || argv[fileAt + 1] === undefined || argv[fileAt + 1]!.startsWith("--")) {
    console.error("--file needs the path of a Build Intent JSON file.");
    return 1;
  }
  const path = resolve(process.env["INIT_CWD"] ?? process.cwd(), argv[fileAt + 1]!);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    console.error(`Cannot read the Build Intent file ${path}: ${(e as Error).message}`);
    return 1;
  }
  const parsed = parseBuildIntent(raw);
  if (!parsed.ok) {
    process.stderr.write(formatIntentErrors(parsed.errors));
    return 1;
  }
  const allowUnverified = argv.includes("--allow-unverified");
  const objects = loadObjects({ allowUnverified });
  // The modifier layer (phase 2C) resolves words such as "Attack speed". It reads the same snapshot set.
  const modifiers = loadModifiers({ allowUnverified });
  const mapped = mapIntent(parsed.intent, objects, undefined, modifiers);
  if (argv.includes("--json")) process.stdout.write(serializeMappedIntent(mapped));
  else if (argv.includes("--report")) process.stdout.write(formatIntentReport(mapped));
  else {
    console.log(`schemaVersion ${mapped.schemaVersion}, snapshot ${mapped.snapshot.snapshotId}${mapped.snapshot.hasUnverifiedPatch ? " (UNVERIFIED)" : ""}`);
    console.log("status counts:", JSON.stringify(mapped.summary.byStatus));
    console.log("rules used:", JSON.stringify(mapped.summary.byRule));
    console.log("blocking:", mapped.summary.blocking);
    console.log("hard requirements not checked yet:", mapped.summary.hardNotCheckedYet);
    console.log("hard weapon requirements not in the game:", mapped.summary.hardNotInGame);
    for (const n of mapped.notes) console.log("note:", n);
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
